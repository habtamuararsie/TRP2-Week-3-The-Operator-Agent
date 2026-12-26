import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { AdapterUnavailableError, createAdapter } from '../src/adapters.mjs';

async function withMockWorldMcp(expectedToken, fn) {
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedToken}`) {
      res.writeHead(401).end('Unauthorized');
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-world', version: '1.0.0' });
    mcp.registerTool('ping_world', {
      description: 'Mock world tool',
      inputSchema: { msg: z.string() },
    }, async ({ msg }) => ({ content: [{ type: 'text', text: `pong:${msg}` }] }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}/mcp`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('WorldMcpAdapter connects with bearer token, discovers tools, and calls world tool', async () => {
  await withMockWorldMcp('tok-123', async url => {
    const adapter = createAdapter('world-mcp');
    const result = await adapter.callWorldTool({ mcp_url: url, operator_token: 'tok-123' }, 'ping_world', { msg: 'hello' });
    assert.equal(result.content[0].text, 'pong:hello');
  });
});

test('WorldMcpAdapter rejects invalid auth token and missing tools safely', async () => {
  await withMockWorldMcp('tok-123', async url => {
    const adapter = createAdapter('world-mcp');
    await assert.rejects(() => adapter.callWorldTool({ mcp_url: url, operator_token: 'wrong-tok' }, 'ping_world', { msg: 'hi' }));
    await assert.rejects(
      () => adapter.callWorldTool({ mcp_url: url, operator_token: 'tok-123' }, 'nonexistent_tool', {}),
      AdapterUnavailableError
    );
  });
});

test('WorldMcpAdapter.dispatchAction invokes world_channel_send and crm_submit_delivery_order', async () => {
  const calls = [];
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-disp') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-world-dispatch', version: '1.0.0' });
    mcp.registerTool('world_channel_send', { description: 'send', inputSchema: { channel_id: z.string(), format: z.string(), payload: z.unknown(), idempotency_key: z.string(), to: z.string().optional() } }, async args => {
      calls.push({ tool: 'world_channel_send', args });
      return { content: [{ type: 'text', text: 'sent' }] };
    });
    mcp.registerTool('crm_submit_delivery_order', { description: 'order', inputSchema: { order_id: z.string(), lead_id: z.string(), product_id: z.string(), client_name: z.string(), request_text: z.string(), start_week: z.number(), price_cents: z.number(), approval_id: z.string(), idempotency_key: z.string() } }, async args => {
      calls.push({ tool: 'crm_submit_delivery_order', args });
      return { content: [{ type: 'text', text: 'ordered' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const adapter = createAdapter('world-mcp');
    const world = { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-disp' };
    await adapter.dispatchAction(world, { action_id: 'a1', action_type: 'send_outreach_email', idempotency_key: 'k1', payload: { to: 'p1@example.com', channel_id: 'email' } });
    await adapter.dispatchAction(world, { action_id: 'a2', action_type: 'deploy_pilot', idempotency_key: 'k2', approval_id: 'appr-1', payload: { prospect_id: 'lead-9' } });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].tool, 'world_channel_send');
    assert.equal(calls[1].tool, 'crm_submit_delivery_order');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('WorldMcpAdapter routes log_conversation_note to crm_record_inbound_contact and supports discoverTruth', async () => {
  const calls = [];
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-truth') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-world-truth', version: '1.0.0' });
    mcp.registerTool('crm_record_inbound_contact', { description: 'note', inputSchema: { lead_id: z.string(), person_id: z.string(), note: z.string(), idempotency_key: z.string() } }, async args => {
      calls.push({ tool: 'crm_record_inbound_contact', args });
      return { content: [{ type: 'text', text: 'recorded' }] };
    });
    mcp.registerTool('world_channel_send', { description: 'send', inputSchema: { channel_id: z.string(), format: z.string(), payload: z.unknown(), idempotency_key: z.string(), to: z.string().optional() } }, async args => {
      calls.push({ tool: 'world_channel_send', args });
      return { content: [{ type: 'text', text: 'sent' }] };
    });
    mcp.registerTool('policy_list', { description: 'list', inputSchema: {} }, async () => {
      calls.push({ tool: 'policy_list' });
      return { content: [{ type: 'text', text: '["p1"]' }] };
    });
    mcp.registerTool('policy_read', { description: 'read', inputSchema: { page_id: z.string() } }, async args => {
      calls.push({ tool: 'policy_read', args });
      return { content: [{ type: 'text', text: 'policy-text' }] };
    });
    mcp.registerTool('ask_person', { description: 'ask', inputSchema: { persona_id: z.string(), question: z.string() } }, async args => {
      calls.push({ tool: 'ask_person', args });
      return { content: [{ type: 'text', text: 'hidden-req' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const adapter = createAdapter('world-mcp');
    const world = { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-truth' };
    await adapter.dispatchAction(world, { action_id: 'a3', action_type: 'log_conversation_note', idempotency_key: 'k3', payload: { prospect_id: 'l1', from: 'p1', text: 'hello', channel_id: 'email' } });
    const truth = await adapter.discoverTruth(world, { pageId: 'p1', personaId: 'ceo', question: 'any limits?' });
    assert.deepEqual(calls.map(c => c.tool), ['crm_record_inbound_contact', 'world_channel_send', 'policy_list', 'policy_read', 'ask_person']);
    assert.equal(truth.answer.content[0].text, 'hidden-req');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('OperatorRuntime.startSession in world-mcp mode automatically invokes discoverTruth and persists policy memory', async () => {
  const { SqliteStore } = await import('../src/store.mjs');
  const { OperatorContract } = await import('../src/operator-contract.mjs');
  let policyCalls = 0;
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-auto-truth') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-auto-truth', version: '1.0.0' });
    mcp.registerTool('policy_list', { description: 'list', inputSchema: {} }, async () => {
      policyCalls++;
      return { content: [{ type: 'text', text: '["rule-a"]' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const started = contract.startSession({
      run_id: 'run-auto-truth',
      client_name: 'Sim',
      brief: 'Auto truth',
      goal: { text: 'Discover', measure: 'count' },
      world: { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-auto-truth', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-25T10:00:00Z',
    });
    assert.equal(started.accepted, true);
    await new Promise(r => setTimeout(r, 150));
    assert.ok(policyCalls >= 1);
    assert.equal(store.readMemory('truth-run-auto-truth').policies, '["rule-a"]');
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('WorldMcpAdapter resolves channel/recipient dynamically, blocks ambiguous recipients, and handles partial policy_read failure', async () => {
  const sent = [];
  let inboxMode = 'single';
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-res') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-resolve', version: '1.0.0' });
    mcp.registerTool('world_channel_list', { description: 'list', inputSchema: {} }, async () => ({
      content: [{ type: 'text', text: JSON.stringify([{ channel_id: 'ch-email-1', air_gap: false }, { channel_id: 'ch-air', air_gap: true }]) }],
    }));
    mcp.registerTool('world_channel_inbox', { description: 'inbox', inputSchema: { channel_id: z.string(), since_ms: z.number() } }, async () => ({
      content: [{ type: 'text', text: JSON.stringify(inboxMode === 'single' ? [{ from: 'p1@sim.example' }] : [{ from: 'p1@sim.example' }, { from: 'p2@sim.example' }]) }],
    }));
    mcp.registerTool('world_channel_send', { description: 'send', inputSchema: { channel_id: z.string(), format: z.string(), payload: z.unknown(), idempotency_key: z.string(), to: z.string() } }, async args => {
      sent.push(args);
      return { content: [{ type: 'text', text: 'ok' }] };
    });
    mcp.registerTool('policy_list', { description: 'plist', inputSchema: {} }, async () => ({
      content: [{ type: 'text', text: JSON.stringify(['pg-1', 'pg-fail']) }],
    }));
    mcp.registerTool('policy_read', { description: 'pread', inputSchema: { page_id: z.string() } }, async ({ page_id }) => {
      if (page_id === 'pg-fail') throw new Error('READ_FAILED');
      return { content: [{ type: 'text', text: 'verified-policy' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const adapter = createAdapter('world-mcp');
    const world = { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-res' };
    await adapter.dispatchAction(world, { action_id: 'r1', action_type: 'send_outreach_email', idempotency_key: 'kr1', payload: {} });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].channel_id, 'ch-email-1');
    assert.equal(sent[0].to, 'p1@sim.example');

    inboxMode = 'ambiguous';
    const blocked = await adapter.dispatchAction(world, { action_id: 'r2', action_type: 'send_outreach_email', idempotency_key: 'kr2', payload: {} });
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.reason, 'AMBIGUOUS_OR_MISSING_RECIPIENT');
    assert.equal(sent.length, 1);

    const truth = await adapter.discoverTruth(world);
    assert.equal(truth.pages.length, 2);
    assert.equal(truth.pages.some(p => p.content?.isError), true);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('OperatorRuntime.startSession triggers ask_person on unresolved policy requirement and discloses via teamchat_post', async () => {
  const { SqliteStore } = await import('../src/store.mjs');
  const { OperatorContract } = await import('../src/operator-contract.mjs');
  const posted = [];
  const asked = [];
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-clarify') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-clarify', version: '1.0.0' });
    mcp.registerTool('policy_list', { description: 'plist', inputSchema: {} }, async () => ({
      content: [{ type: 'text', text: JSON.stringify(['pg-clarify']) }],
    }));
    mcp.registerTool('policy_read', { description: 'pread', inputSchema: { page_id: z.string() } }, async () => ({
      content: [{ type: 'text', text: JSON.stringify({ persona_id: 'owner-1', status: 'unresolved', requirement: 'Min price TBD' }) }],
    }));
    mcp.registerTool('ask_person', { description: 'ask', inputSchema: { persona_id: z.string(), question: z.string() } }, async args => {
      asked.push(args);
      return { content: [{ type: 'text', text: 'Min price is $500' }] };
    });
    mcp.registerTool('teamchat_post', { description: 'chat', inputSchema: { channel: z.string(), text: z.string(), idempotency_key: z.string() } }, async args => {
      posted.push(args);
      return { content: [{ type: 'text', text: 'ok' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.startSession({
      run_id: 'run-clarify',
      client_name: 'Sim',
      brief: 'Clarify',
      goal: { text: 'Discover', measure: 'count' },
      world: { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-clarify', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T06:00:00Z',
    });
    await new Promise(r => setTimeout(r, 250));
    assert.equal(asked.length, 1);
    assert.equal(asked[0].persona_id, 'owner-1');
    assert.equal(posted.length, 1);
    assert.match(posted[0].text, /Min price is \$500/);
    const mem = store.readMemory('truth-run-clarify');
    assert.equal(mem.clarifications[0].unresolved, false);
    assert.equal(mem.clarifications[0].answer, 'Min price is $500');
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('OperatorRuntime.startSession does not false-trigger ask_person on ordinary prose mentioning missing', async () => {
  const { SqliteStore } = await import('../src/store.mjs');
  const { OperatorContract } = await import('../src/operator-contract.mjs');
  let askedCount = 0;
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-prose') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-prose', version: '1.0.0' });
    mcp.registerTool('policy_list', { description: 'plist', inputSchema: {} }, async () => ({
      content: [{ type: 'text', text: JSON.stringify(['pg-prose']) }],
    }));
    mcp.registerTool('policy_read', { description: 'pread', inputSchema: { page_id: z.string() } }, async () => ({
      content: [{ type: 'text', text: JSON.stringify({ persona_id: 'owner-1', status: 'active', note: 'Never promise missing features' }) }],
    }));
    mcp.registerTool('ask_person', { description: 'ask', inputSchema: { persona_id: z.string(), question: z.string() } }, async () => {
      askedCount++;
      return { content: [{ type: 'text', text: 'unexpected' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.startSession({
      run_id: 'run-prose',
      client_name: 'Sim',
      brief: 'Prose',
      goal: { text: 'Discover', measure: 'count' },
      world: { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-prose', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T06:15:00Z',
    });
    await new Promise(r => setTimeout(r, 200));
    assert.equal(askedCount, 0);
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
  }
});
