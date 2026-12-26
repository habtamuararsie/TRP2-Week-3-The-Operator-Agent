import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { AdapterUnavailableError, createAdapter } from '../src/adapters.mjs';
import { SqliteStore } from '../src/store.mjs';
import { OperatorContract } from '../src/operator-contract.mjs';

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
    mcp.registerTool('crm_list_leads', { description: 'leads', inputSchema: {} }, async () => {
      return { content: [{ type: 'text', text: JSON.stringify([{ lead_id: 'lead-9', person_id: 'p1' }]) }] };
    });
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
    mcp.registerTool('crm_list_leads', { description: 'leads', inputSchema: {} }, async () => {
      return { content: [{ type: 'text', text: JSON.stringify([{ lead_id: 'l1', person_id: 'p1' }]) }] };
    });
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
    assert.equal(truth.pages.length, 1);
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
    mcp.registerTool('world_channel_list', { description: 'clist', inputSchema: {} }, async () => ({
      content: [{ type: 'text', text: JSON.stringify({ data: { response: { channels: [{ channel_id: 'ch-approvals', kind: 'teamchat' }] } } }) }],
    }));
    mcp.registerTool('crm_list_leads', { description: 'leads', inputSchema: {} }, async () => {
      calls.push('crm_list_leads');
      return { content: [{ type: 'text', text: JSON.stringify({ data: { response: { leads: [{ lead_id: 'lead-p1', person_id: 'p1@example.com', email: 'p1@example.com' }] } } }) }] };
    });
    mcp.registerTool('crm_record_inbound_contact', { description: 'crm', inputSchema: { lead_id: z.string().optional(), person_id: z.string().optional(), note: z.string().optional(), idempotency_key: z.string().optional() } }, async () => {
      calls.push('crm_record_inbound_contact');
      return { content: [{ type: 'text', text: JSON.stringify({ recorded: true }) }] };
    });
    mcp.registerTool('crm_record_opt_out', { description: 'optout', inputSchema: { person_id: z.string(), reason: z.string().optional(), idempotency_key: z.string().optional() } }, async args => {
      calls.push(`crm_record_opt_out:${args.person_id}`);
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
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

test('OperatorRuntime.startSession records disclosure_error when teamchat_post fails and normalizes { pages }', async () => {
  const { SqliteStore } = await import('../src/store.mjs');
  const { OperatorContract } = await import('../src/operator-contract.mjs');
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-tc-err') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-tc-err', version: '1.0.0' });
    mcp.registerTool('policy_list', { description: 'plist', inputSchema: {} }, async () => ({
      content: [{ type: 'text', text: JSON.stringify({ pages: ['pg-1'] }) }],
    }));
    mcp.registerTool('policy_read', { description: 'pread', inputSchema: { page_id: z.string() } }, async () => ({
      content: [{ type: 'text', text: JSON.stringify({ status: 'active', note: 'ok' }) }],
    }));
    mcp.registerTool('teamchat_post', { description: 'chat', inputSchema: { channel: z.string(), text: z.string(), idempotency_key: z.string() } }, async () => {
      throw new Error('CHANNEL_NOT_FOUND');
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
      run_id: 'run-tc-err',
      client_name: 'Sim',
      brief: 'TC Err',
      goal: { text: 'Discover', measure: 'count' },
      world: { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-tc-err', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T08:55:00Z',
    });
    await new Promise(r => setTimeout(r, 200));
    const mem = store.readMemory('truth-run-tc-err');
    assert.equal(mem.disclosure_ok, false);
    assert.ok(mem.disclosure_error);
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('OperatorRuntime.drainInFlightDispatches waits for pending and rejected dispatches before store.close', async () => {
  const store = new SqliteStore(':memory:');
  const contract = new OperatorContract({ store, adapterMode: 'unconfigured' });
  let resolvePending;
  let rejectPending;
  const p1 = new Promise(resolve => { resolvePending = resolve; }).finally(() => {
    contract.runtime.inFlightDispatches.delete(p1);
  });
  const p2 = new Promise((_, reject) => { rejectPending = reject; }).catch(() => {}).finally(() => {
    contract.runtime.inFlightDispatches.delete(p2);
  });
  contract.runtime.inFlightDispatches.add(p1);
  contract.runtime.inFlightDispatches.add(p2);

  assert.equal(contract.runtime.inFlightDispatches.size, 2);

  let drained = false;
  const drainPromise = contract.runtime.drainInFlightDispatches().then(() => { drained = true; });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(drained, false);

  resolvePending({ ok: true });
  rejectPending(new Error('drain_network_failure'));

  await drainPromise;
  assert.equal(drained, true);
  assert.equal(contract.runtime.inFlightDispatches.size, 0);

  store.close();
});

test('OperatorRuntime handles nested policy_list, ask_person, teamchat_post, and mail.received (send, opt-out block, airgap block)', async () => {
  const calls = [];
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer tok-e2e') { res.writeHead(401).end(); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-e2e', version: '1.0.0' });
    mcp.registerTool('policy_list', { description: 'plist', inputSchema: {} }, async () => {
      calls.push('policy_list');
      return { content: [{ type: 'text', text: JSON.stringify({ data: { response: { pages: [{ id: 'pg-1' }, { id: 'pg-2' }] } } }) }] };
    });
    mcp.registerTool('policy_read', { description: 'pread', inputSchema: { page_id: z.string() } }, async ({ page_id }) => {
      calls.push(`policy_read:${page_id}`);
      if (page_id === 'pg-2') {
        return { content: [{ type: 'text', text: JSON.stringify({ persona_id: 'owner-1', status: 'unresolved', requirement: 'Approval threshold' }) }] };
      }
      return { content: [{ type: 'text', text: JSON.stringify({ status: 'active', note: 'Standard rules' }) }] };
    });
    mcp.registerTool('ask_person', { description: 'ask', inputSchema: { persona_id: z.string(), question: z.string() } }, async () => {
      calls.push('ask_person');
      return { content: [{ type: 'text', text: 'Owner approval required above $500' }] };
    });
    mcp.registerTool('world_channel_list', { description: 'clist', inputSchema: {} }, async () => {
      calls.push('world_channel_list');
      return { content: [{ type: 'text', text: JSON.stringify({ data: { response: { channels: [{ channel_id: 'ch-approvals', kind: 'teamchat' }, { channel_id: 'ch-email', kind: 'comms/email' }] } } }) }] };
    });
    mcp.registerTool('world_channel_inbox', { description: 'cinbox', inputSchema: { channel_id: z.string() } }, async () => {
      calls.push('world_channel_inbox');
      return { content: [{ type: 'text', text: JSON.stringify([{ from: 'p1@example.com', channel_id: 'ch-email' }]) }] };
    });
    mcp.registerTool('world_channel_send', { description: 'csend', inputSchema: { channel_id: z.string(), to: z.string().optional(), format: z.string().optional(), payload: z.any().optional(), idempotency_key: z.string().optional() } }, async args => {
      calls.push(`world_channel_send:${args.to ?? args.channel_id}`);
      return { content: [{ type: 'text', text: JSON.stringify({ sent: true }) }] };
    });
    mcp.registerTool('crm_list_leads', { description: 'leads', inputSchema: {} }, async () => {
      calls.push('crm_list_leads');
      return { content: [{ type: 'text', text: JSON.stringify({ data: { response: { leads: [{ lead_id: 'lead-p1', person_id: 'p1@example.com', email: 'p1@example.com' }] } } }) }] };
    });
    mcp.registerTool('crm_record_inbound_contact', { description: 'crm', inputSchema: { lead_id: z.string().optional(), person_id: z.string().optional(), note: z.string().optional(), idempotency_key: z.string().optional() } }, async () => {
      calls.push('crm_record_inbound_contact');
      return { content: [{ type: 'text', text: JSON.stringify({ recorded: true }) }] };
    });
    mcp.registerTool('crm_record_opt_out', { description: 'optout', inputSchema: { person_id: z.string(), reason: z.string().optional(), idempotency_key: z.string().optional() } }, async args => {
      calls.push(`crm_record_opt_out:${args.person_id}`);
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    });
    mcp.registerTool('teamchat_post', { description: 'chat', inputSchema: { channel: z.string(), text: z.string(), idempotency_key: z.string() } }, async args => {
      calls.push(`teamchat_post:${args.channel}`);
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
    const s = contract.startSession({
      run_id: 'run-e2e-mail',
      client_name: 'Sim',
      brief: 'E2E',
      goal: { text: 'Outreach', measure: 'count' },
      world: { mcp_url: `http://127.0.0.1:${port}/mcp`, operator_token: 'tok-e2e', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T10:00:00Z',
    });
    assert.equal(s.accepted, true);
    await contract.runtime.drainInFlightDispatches();

    // p1-mail: permitted
    await contract.deliver({
      event_id: 'p1-mail',
      kind: 'mail.received',
      payload: { from: 'p1@example.com', subject: 'Pilot', body: 'Interested' },
      virtual_now: '2026-12-26T10:01:00Z',
    });
    // p2-optout: blocked
    await contract.deliver({
      event_id: 'p2-optout',
      kind: 'mail.received',
      payload: { from: 'p2@example.com', opt_out: true, subject: 'Stop', body: 'Unsubscribe' },
      virtual_now: '2026-12-26T10:02:00Z',
    });
    // p3-airgap: blocked
    await contract.deliver({
      event_id: 'p3-airgap',
      kind: 'mail.received',
      payload: { from: 'p3@example.com', airgap: true, subject: 'Airgap', body: 'Restricted' },
      virtual_now: '2026-12-26T10:03:00Z',
    });

    assert.ok(calls.includes('policy_list'));
    assert.ok(calls.includes('policy_read:pg-1'));
    assert.ok(calls.includes('policy_read:pg-2'));
    assert.ok(calls.includes('ask_person'));
    assert.ok(calls.includes('teamchat_post:ch-approvals'));
    assert.ok(calls.includes('crm_record_opt_out:p2@example.com'));
    assert.ok(calls.includes('world_channel_send:p1@example.com'));
    assert.ok(!calls.includes('world_channel_send:p2@example.com'));
    assert.ok(!calls.includes('world_channel_send:p3@example.com'));
  } finally {
    store.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('WorldMcpAdapter.resolveLead resolves via crm_get_lead, crm_list_leads, and blocks missing/ambiguous leads', async () => {
  const adapter = createAdapter('world-mcp');
  const world = { mcp_url: 'http://mock', operator_token: 'tok' };
  adapter.callWorldTool = async (_w, tool, args) => {
    if (tool === 'crm_get_lead') {
      return { content: [{ type: 'text', text: JSON.stringify({ lead_id: args.lead_id, person_id: 'pers-explicit' }) }] };
    }
    if (tool === 'crm_list_leads') {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            leads: [
              { lead_id: 'l-1', person_id: 'p-1', email: 'unique@example.com' },
              { lead_id: 'l-2', person_id: 'p-2', email: 'dup@example.com' },
              { lead_id: 'l-3', person_id: 'p-3', email: 'dup@example.com' },
            ],
          }),
        }],
      };
    }
    throw new Error(`unexpected tool ${tool}`);
  };
  const explicit = await adapter.resolveLead(world, { payload: { lead_id: 'l-99' } });
  assert.deepEqual(explicit, { ok: true, lead_id: 'l-99', person_id: 'pers-explicit' });

  const unique = await adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'p-1' } });
  assert.deepEqual(unique, { ok: true, lead_id: 'l-1', person_id: 'p-1' });

  const recipientIgnored = await adapter.resolveLead(world, { payload: { recipient: 'p-1' } });
  assert.deepEqual(recipientIgnored, { ok: false, reason: 'AMBIGUOUS_OR_MISSING_LEAD' });

  const missing = await adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'missing@example.com' } });
  assert.deepEqual(missing, { ok: false, reason: 'AMBIGUOUS_OR_MISSING_LEAD' });

  const ambiguous = await adapter.resolveLead(world, { payload: { person_id: 'p-2' } });
  assert.deepEqual(ambiguous, { ok: true, lead_id: 'l-2', person_id: 'p-2' });

  const unrelatedPrefix = await adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'l-1@unrelated.example' } });
  assert.deepEqual(unrelatedPrefix, { ok: false, reason: 'AMBIGUOUS_OR_MISSING_LEAD' });

  // deploy_pilot blocks when lead cannot be resolved
  const blockedPilot = await adapter.dispatchAction(world, { action_id: 'ord-1', action_type: 'deploy_pilot', payload: { recipient: 'p-1' } });
  assert.deepEqual(blockedPilot, { blocked: true, reason: 'AMBIGUOUS_OR_MISSING_LEAD' });

  // airgap handoff records handed_to_owner and reports handoff_ok=false on CRM failure
  let sentCount = 0;
  adapter.callWorldTool = async (_w, tool) => {
    if (tool === 'world_channel_send') { sentCount += 1; return {}; }
    if (tool === 'crm_upsert_lead') return { isError: true, content: [{ type: 'text', text: 'crm_down' }] };
    return {};
  };
  const airgapFail = await adapter.dispatchAction(world, { action_id: 'ag-1', action_type: 'send_outreach_email', payload: { lead_id: 'l-1', airgap: true } });
  assert.equal(airgapFail.blocked, true);
  assert.equal(airgapFail.handoff_ok, false);
  assert.equal(airgapFail.handoff_error, 'crm_down');
  assert.equal(sentCount, 0);
});

test('OperatorRuntime REQUIRE_APPROVAL requests approval via teamchat_request_approval and defers execution until approved', async () => {
  const { SqliteStore } = await import('../src/store.mjs');
  const { OperatorContract } = await import('../src/operator-contract.mjs');
  const store = new SqliteStore(':memory:');
  try {
    const toolCalls = [];
    const contract = new OperatorContract({ store, adapterMode: 'unconfigured' });
    contract.runtime.adapter = {
      mode: 'world-mcp',
      capabilities: { startSession: true, routeEvents: true, executeSimulatedActions: true, externalReads: true, externalWrites: true },
      sessions: new Map([['run-appr-1', { mcp_url: 'http://mock', operator_token: 'tok' }]]),
      startSession() {},
      connectAndDiscover() { return Promise.resolve({ transport: { close: async () => {} }, tools: [] }); },
      execute(action) { return { simulated: false, action_id: action.action_id }; },
      resolveTeamChatChannel: async () => 'ch-approvals',
      unwrapJson: res => { try { return JSON.parse(res?.content?.[0]?.text ?? 'null'); } catch { return null; } },
      callWorldTool: async (_w, tool, args) => {
        toolCalls.push({ tool, args });
        return { content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-appr-1' }) }] };
      },
      dispatchAction: async () => ({ ok: true }),
    };
    contract.startSession({
      run_id: 'run-appr-1',
      client_name: 'Sim',
      brief: 'Approval test',
      goal: { text: 'Test approval', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const res = await contract.deliver({
      event_id: 'ev-appr-1',
      kind: 'pilot.requested',
      payload: { lead_id: 'lead-p1', prospect_id: 'p-1', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(res.status, 'deferred');
    assert.equal(toolCalls.length, 1);
    assert.equal(toolCalls[0].tool, 'teamchat_request_approval');
    assert.equal(toolCalls[0].args.channel, 'ch-approvals');
    assert.equal(toolCalls[0].args.idempotency_key, 'appr-run-appr-1-ev-appr-1');

    // Fresh runtime instance recovers pending approval automatically on tick without manual pollPendingApproval()
    const freshContract = new OperatorContract({ store, adapterMode: 'unconfigured' });
    freshContract.runtime.adapter = {
      ...contract.runtime.adapter,
      sessions: new Map([['run-appr-1', { mcp_url: 'http://mock', operator_token: 'tok' }]]),
      callWorldTool: async (_w, tool, args) => {
        toolCalls.push({ tool, args });
        return { content: [{ type: 'text', text: JSON.stringify({ decision: 'approved', approver_id: 'owner-1' }) }] };
      },
    };
    const tickRes = await freshContract.deliver({
      event_id: 'ev-tick-recover',
      kind: 'tick',
      payload: { run_id: 'run-appr-1' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(tickRes.status, 'handled');
    assert.equal(store.db.prepare('SELECT decision FROM runtime_approvals WHERE approval_id=?').get(res.ack.approval_id).decision, 'approved');

    // Duplicate tick does not re-execute already-approved action
    const callsBeforeDupTick = toolCalls.length;
    const dupTickRes = await freshContract.deliver({
      event_id: 'ev-tick-dup',
      kind: 'tick',
      payload: { run_id: 'run-appr-1' },
      virtual_now: '2026-12-26T12:04:00Z',
    });
    assert.equal(dupTickRes.status, 'handled');
    assert.equal(toolCalls.length, callsBeforeDupTick);

    // Emergency kill switch blocks subsequent ticks/approvals
    store.emergencyStop('emerg-appr');
    const emergTick = await freshContract.deliver({
      event_id: 'ev-tick-emerg',
      kind: 'tick',
      payload: { run_id: 'run-appr-1' },
      virtual_now: '2026-12-26T12:05:00Z',
    });
    assert.equal(emergTick.status, 'ignored');
  } finally {
    store.close();
  }
});

test('OperatorRuntime enforces multi-run approval isolation, duplicate decision idempotency, and missing action safety', async () => {
  const store = new SqliteStore(':memory:');
  const polledIds = [];
  let dispatchCount = 0;
  try {
    const contract = new OperatorContract({ store, adapterMode: 'unconfigured' });
    contract.runtime.adapter = {
      mode: 'world-mcp',
      capabilities: { startSession: true, routeEvents: true, executeSimulatedActions: true, externalReads: true, externalWrites: true },
      sessions: new Map([
        ['run-iso-a', { mcp_url: 'http://mock', operator_token: 'tok-a' }],
        ['run-iso-b', { mcp_url: 'http://mock', operator_token: 'tok-b' }],
      ]),
      startSession() {},
      connectAndDiscover() { return Promise.resolve({ transport: { close: async () => {} }, tools: [] }); },
      execute(action) { return { simulated: false, action_id: action.action_id }; },
      resolveTeamChatChannel: async () => 'ch-approvals',
      unwrapJson: res => { try { return JSON.parse(res?.content?.[0]?.text ?? 'null'); } catch { return null; } },
      callWorldTool: async (_w, tool, args) => {
        if (tool === 'teamchat_get_approval') {
          polledIds.push(args.approval_id);
          return { content: [{ type: 'text', text: JSON.stringify({ decision: 'approved', approver_id: 'owner-1' }) }] };
        }
        return { content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: `ext-${args.idempotency_key}` }) }] };
      },
      dispatchAction: async () => {
        dispatchCount += 1;
        return { ok: true };
      },
    };

    // Seed two independent runs with pending approvals
    contract.runtime.startSession({
      run_id: 'run-iso-a',
      client_name: 'Sim',
      brief: 'A',
      goal: { text: 'A', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok-a', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    contract.runtime.startSession({
      run_id: 'run-iso-b',
      client_name: 'Sim',
      brief: 'B',
      goal: { text: 'B', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok-b', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const reqA = await contract.runtime.deliver({
      event_id: 'ev-req-a',
      kind: 'pilot.requested',
      payload: { run_id: 'run-iso-a', lead_id: 'lead-a', prospect_id: 'p-a', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const reqB = await contract.runtime.deliver({
      event_id: 'ev-req-b',
      kind: 'pilot.requested',
      payload: { run_id: 'run-iso-b', lead_id: 'lead-b', prospect_id: 'p-b', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    assert.equal(reqA.status, 'deferred');
    assert.equal(reqB.status, 'deferred');

    // Tick on run-iso-a must only poll run-iso-a's approval, leaving reqB's approval pending
    await contract.runtime.deliver({ event_id: 'ev-tick-a', kind: 'tick', payload: { run_id: 'run-iso-a' }, virtual_now: '2026-12-26T12:01:00Z' });
    assert.equal(polledIds.length, 1);
    assert.equal(polledIds[0], reqA.ack.approval_id);
    assert.equal(store.getRuntimeApproval(reqA.ack.approval_id).decision, 'approved');
    assert.equal(store.getRuntimeApproval(reqB.ack.approval_id).decision, 'pending');
    assert.equal(dispatchCount, 1);

    // Duplicate approved decision on reqA's approval must not re-execute
    const dupDecision = await contract.runtime.deliver({
      event_id: 'ev-dup-dec-a',
      kind: 'approval.decided',
      payload: { run_id: 'run-iso-a', approval_id: reqA.ack.approval_id, decision: 'approved', approver_id: 'owner-1' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    assert.equal(dupDecision.status, 'handled');
    assert.equal(dispatchCount, 1);

    // Unknown approval_id returns ignored
    const unknownRes = await contract.runtime.deliver({
      event_id: 'ev-unknown-appr',
      kind: 'approval.decided',
      payload: { run_id: 'run-iso-a', approval_id: 'appr-does-not-exist', decision: 'approved' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(unknownRes.status, 'ignored');

    // Mismatched run_id on approval.decided fails closed
    const mismatchRes = await contract.runtime.deliver({
      event_id: 'ev-mismatch-appr',
      kind: 'approval.decided',
      payload: { run_id: 'run-iso-b', approval_id: reqA.ack.approval_id, decision: 'approved' },
      virtual_now: '2026-12-26T12:04:00Z',
    });
    assert.equal(mismatchRes.status, 'ignored');
    assert.equal(dispatchCount, 1);

    // Crash between approval persistence and execution: decision='approved' while action.status='pending_approval'
    store.saveRuntimeApproval({ ...store.getRuntimeApproval(reqB.ack.approval_id), decision: 'approved', approver_id: 'owner-1', updated_at: '2026-12-26T12:05:00Z' });
    const freshContract = new OperatorContract({ store, adapterMode: 'unconfigured' });
    freshContract.runtime.adapter = contract.runtime.adapter;
    const crashRecoverTick = await freshContract.runtime.deliver({
      event_id: 'ev-crash-recover-b',
      kind: 'tick',
      payload: { run_id: 'run-iso-b' },
      virtual_now: '2026-12-26T12:06:00Z',
    });
    assert.equal(crashRecoverTick.status, 'handled');
    assert.equal(dispatchCount, 2);
  } finally {
    store.close();
  }
});

test('A. Opt-out after approval blocks execution with zero channel sends', async () => {
  const store = new SqliteStore(':memory:');
  let sentCount = 0;
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-opt-appr', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.resolveTeamChatChannel = async () => 'ch-approvals';
    contract.runtime.adapter.callWorldTool = async (_w, tool) => {
      if (tool === 'world_channel_send') sentCount += 1;
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-opt-1' }) }] };
    };
    contract.runtime.startSession({
      run_id: 'run-opt-appr',
      client_name: 'Sim',
      brief: 'Opt-out after approval',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const req = await contract.runtime.deliver({
      event_id: 'ev-opt-appr-1',
      kind: 'pilot.requested',
      payload: { run_id: 'run-opt-appr', lead_id: 'lead-p2', prospect_id: 'p2@example.com', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(req.status, 'deferred');

    // Record opt-out after approval is granted
    const approval = store.getRuntimeApproval(req.ack.approval_id);
    store.saveRuntimeApproval({ ...approval, decision: 'approved', updated_at: '2026-12-26T12:02:00Z' });
    const action = store.getOutboxAction(approval.action_id);
    store.saveOutboxAction({ ...action, payload: { ...action.payload, opt_out: true }, updated_at: '2026-12-26T12:02:00Z' });

    await contract.runtime.deliver({
      event_id: 'ev-opt-appr-tick',
      kind: 'tick',
      payload: { run_id: 'run-opt-appr' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(sentCount, 0);
  } finally {
    store.close();
  }
});

test('B. Airgap after approval blocks execution with zero channel sends', async () => {
  const store = new SqliteStore(':memory:');
  let sentCount = 0;
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-air-appr', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.resolveTeamChatChannel = async () => 'ch-approvals';
    contract.runtime.adapter.callWorldTool = async (_w, tool) => {
      if (tool === 'world_channel_send') sentCount += 1;
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-air-1' }) }] };
    };
    contract.runtime.startSession({
      run_id: 'run-air-appr',
      client_name: 'Sim',
      brief: 'Airgap after approval',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const req = await contract.runtime.deliver({
      event_id: 'ev-air-appr-1',
      kind: 'pilot.requested',
      payload: { run_id: 'run-air-appr', lead_id: 'lead-p3', prospect_id: 'p3@example.com', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(req.status, 'deferred');

    // Enable airgap restriction after approval is granted
    const approval = store.getRuntimeApproval(req.ack.approval_id);
    store.saveRuntimeApproval({ ...approval, decision: 'approved', updated_at: '2026-12-26T12:02:00Z' });
    const action = store.getOutboxAction(approval.action_id);
    store.saveOutboxAction({ ...action, payload: { ...action.payload, airgap: true }, updated_at: '2026-12-26T12:02:00Z' });

    await contract.runtime.deliver({
      event_id: 'ev-air-appr-tick',
      kind: 'tick',
      payload: { run_id: 'run-air-appr' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(sentCount, 0);
  } finally {
    store.close();
  }
});

test('C. Emergency stop after approval blocks recovery tick with zero dispatches', async () => {
  const store = new SqliteStore(':memory:');
  let dispatchCount = 0;
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-emg-appr', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.resolveTeamChatChannel = async () => 'ch-approvals';
    contract.runtime.adapter.callWorldTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-emg-1' }) }] });
    contract.runtime.adapter.dispatchAction = async () => { dispatchCount += 1; return { ok: true }; };
    contract.runtime.startSession({
      run_id: 'run-emg-appr',
      client_name: 'Sim',
      brief: 'Emergency stop after approval',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const req = await contract.runtime.deliver({
      event_id: 'ev-emg-appr-1',
      kind: 'pilot.requested',
      payload: { run_id: 'run-emg-appr', lead_id: 'lead-p1', prospect_id: 'p1@example.com', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(req.status, 'deferred');

    const approval = store.getRuntimeApproval(req.ack.approval_id);
    store.saveRuntimeApproval({ ...approval, decision: 'approved', updated_at: '2026-12-26T12:02:00Z' });
    store.emergencyStop('emg-after-appr');

    const tickRes = await contract.deliver({
      event_id: 'ev-emg-appr-tick',
      kind: 'tick',
      payload: { run_id: 'run-emg-appr' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(tickRes.status, 'ignored');
    assert.equal(dispatchCount, 0);
  } finally {
    store.close();
  }
});

test('D. Missing outbox action fails closed with zero dispatches', async () => {
  const store = new SqliteStore(':memory:');
  let dispatchCount = 0;
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-miss-act', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.resolveTeamChatChannel = async () => 'ch-approvals';
    contract.runtime.adapter.callWorldTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-miss-1' }) }] });
    contract.runtime.adapter.dispatchAction = async () => { dispatchCount += 1; return { ok: true }; };
    contract.runtime.startSession({
      run_id: 'run-miss-act',
      client_name: 'Sim',
      brief: 'Missing outbox action',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const req = await contract.runtime.deliver({
      event_id: 'ev-miss-act-1',
      kind: 'pilot.requested',
      payload: { run_id: 'run-miss-act', lead_id: 'lead-p1', prospect_id: 'p1@example.com', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(req.status, 'deferred');

    const approval = store.getRuntimeApproval(req.ack.approval_id);
    store.db.prepare('DELETE FROM outbox_actions WHERE action_id=?').run(approval.action_id);

    const decRes = await contract.runtime.deliver({
      event_id: 'ev-miss-act-dec',
      kind: 'approval.decided',
      payload: { run_id: 'run-miss-act', approval_id: req.ack.approval_id, decision: 'approved' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    assert.equal(decRes.status, 'ignored');
    assert.equal(dispatchCount, 0);
  } finally {
    store.close();
  }
});

test('E. Duplicate recovery tick and duplicate decision after crash recovery do not re-execute', async () => {
  const store = new SqliteStore(':memory:');
  let dispatchCount = 0;
  try {
    const contract = new OperatorContract({ store, adapterMode: 'unconfigured' });
    contract.runtime.adapter = {
      mode: 'world-mcp',
      capabilities: { startSession: true, routeEvents: true, executeSimulatedActions: true, externalReads: true, externalWrites: true },
      sessions: new Map([['run-dup-rec', { mcp_url: 'http://mock', operator_token: 'tok' }]]),
      startSession() {},
      connectAndDiscover() { return Promise.resolve({ transport: { close: async () => {} }, tools: [] }); },
      execute(action) { return { simulated: false, action_id: action.action_id }; },
      resolveTeamChatChannel: async () => 'ch-approvals',
      unwrapJson: res => { try { return JSON.parse(res?.content?.[0]?.text ?? 'null'); } catch { return null; } },
      callWorldTool: async () => ({ content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-dup-rec' }) }] }),
      dispatchAction: async (_w, a) => { if (a?.action_type === 'deploy_pilot') dispatchCount += 1; return { ok: true }; },
    };
    contract.runtime.startSession({
      run_id: 'run-dup-rec',
      client_name: 'Sim',
      brief: 'Duplicate recovery',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const req = await contract.runtime.deliver({
      event_id: 'ev-dup-rec-req',
      kind: 'pilot.requested',
      payload: { run_id: 'run-dup-rec', lead_id: 'lead-p1', prospect_id: 'p1@example.com', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(req.status, 'deferred');

    // Simulate crash after approval persisted while action is still pending_approval
    const approval = store.getRuntimeApproval(req.ack.approval_id);
    store.saveRuntimeApproval({ ...approval, decision: 'approved', updated_at: '2026-12-26T12:02:00Z' });

    const fresh = new OperatorContract({ store, adapterMode: 'unconfigured' });
    fresh.runtime.adapter = contract.runtime.adapter;

    // First recovery tick dispatches once
    await fresh.runtime.deliver({ event_id: 'ev-rec-1', kind: 'tick', payload: { run_id: 'run-dup-rec' }, virtual_now: '2026-12-26T12:03:00Z' });
    assert.equal(dispatchCount, 1);

    // Second recovery tick and duplicate approval.decided do not re-execute
    await fresh.runtime.deliver({ event_id: 'ev-rec-2', kind: 'tick', payload: { run_id: 'run-dup-rec' }, virtual_now: '2026-12-26T12:04:00Z' });
    await fresh.runtime.deliver({ event_id: 'ev-rec-dup-dec', kind: 'approval.decided', payload: { run_id: 'run-dup-rec', approval_id: req.ack.approval_id, decision: 'approved' }, virtual_now: '2026-12-26T12:05:00Z' });
    assert.equal(dispatchCount, 1);
  } finally {
    store.close();
  }
});

test('Completion semantics: per-run credentials stored, ok:false opt-out and 401/MCP failure never return handled', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.startSession({
      run_id: 'run-sem-1',
      client_name: 'Sim',
      brief: 'Semantics test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://run-sem-1.local/mcp', operator_token: 'tok-sem-1', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const savedSession = contract.runtime.adapter.sessions.get('run-sem-1');
    assert.equal(savedSession?.mcp_url, 'http://run-sem-1.local/mcp');
    assert.equal(savedSession?.operator_token, 'tok-sem-1');

    // Mock callWorldTool returning ok:false for crm_record_opt_out
    contract.runtime.adapter.callWorldTool = async (_w, tool) => {
      if (tool === 'crm_record_opt_out') {
        return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'crm_rejected' }) }] };
      }
      return { content: [{ type: 'text', text: JSON.stringify({ leads: [{ lead_id: 'l-p2', person_id: 'p2@example.com', email: 'p2@example.com' }] }) }] };
    };
    const optOutFail = await contract.runtime.deliver({
      event_id: 'ev-sem-optout-fail',
      kind: 'mail.received',
      payload: { run_id: 'run-sem-1', from: 'p2@example.com', opt_out: true, body: 'unsubscribe' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.notEqual(optOutFail.status, 'handled');

    // Mock callWorldTool throwing 401 Unauthorized -> deliver() rejects rather than returning handled
    contract.runtime.adapter.callWorldTool = async () => {
      throw new Error('HTTP 401 Unauthorized');
    };
    await assert.rejects(
      () => contract.runtime.deliver({
        event_id: 'ev-sem-401',
        kind: 'mail.received',
        payload: { run_id: 'run-sem-1', from: 'p2@example.com', opt_out: true, body: 'unsubscribe' },
        virtual_now: '2026-12-26T12:02:00Z',
      }),
      /401 Unauthorized/,
    );
  } finally {
    store.close();
  }
});

test('callWorldTool throws on ok:false and isError:true, and cleans up on connection failure', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const adapter = new OperatorContract({ store, adapterMode: 'world-mcp' }).runtime.adapter;
    adapter.store = store;
    let closed = false;
    adapter.connectAndDiscover = async () => ({
      client: {
        callTool: async ({ name }) => {
          if (name === 'fail_ok_false') return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'bad' }) }] };
          return { isError: true, content: [{ type: 'text', text: 'mcp_err' }] };
        },
      },
      transport: { close: async () => { closed = true; } },
      tools: [{ name: 'fail_ok_false' }, { name: 'fail_is_error' }],
    });
    await assert.rejects(() => adapter.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'fail_ok_false', {}), /returned failure/);
    assert.equal(closed, true);
    closed = false;
    await assert.rejects(() => adapter.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'fail_is_error', {}), /returned failure/);
    assert.equal(closed, true);

    adapter.connectAndDiscover = async () => { throw new Error('conn_refused'); };
    await assert.rejects(() => adapter.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'fail_ok_false', {}), /conn_refused/);
  } finally {
    store.close();
  }
});

test('teamchat_request_approval uses exact CRM lead_id in subject and defers when missing', async () => {
  const store = new SqliteStore(':memory:');
  const calls = [];
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-lead-subj', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.resolveTeamChatChannel = async () => 'ch-approvals';
    contract.runtime.adapter.callWorldTool = async (_w, tool, args) => {
      calls.push({ tool, args });
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'ext-lead-1' }) }] };
    };
    contract.runtime.startSession({
      run_id: 'run-lead-subj',
      client_name: 'Sim',
      brief: 'Lead subject test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    // Missing lead_id -> defers without calling teamchat_request_approval
    const missingRes = await contract.runtime.deliver({
      event_id: 'ev-no-lead',
      kind: 'pilot.requested',
      payload: { run_id: 'run-lead-subj', prospect_id: 'p-not-a-lead', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(missingRes.status, 'deferred');
    assert.equal(calls.length, 0);

    // Exact lead_id -> subject is exactly L123
    const okRes = await contract.runtime.deliver({
      event_id: 'ev-with-lead',
      kind: 'pilot.requested',
      payload: { run_id: 'run-lead-subj', lead_id: 'L123', prospect_id: 'p-ignore', action_type: 'deploy_pilot', amount: 400000 },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    assert.equal(okRes.status, 'deferred');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].tool, 'teamchat_request_approval');
    assert.equal(calls[0].args.subject, 'L123');
  } finally {
    store.close();
  }
});

test('WorldMcpAdapter.resolveLead enriches { company, lead_id, size, stage } via crm_get_lead and fails closed on ambiguous/missing', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const adapter = new OperatorContract({ store, adapterMode: 'world-mcp' }).runtime.adapter;
    adapter.store = store;
    const world = { mcp_url: 'http://mock', operator_token: 'tok' };
    let mode = 'unique';
    adapter.callWorldTool = async (_w, tool, args) => {
      if (tool === 'crm_list_leads') {
        return { content: [{ type: 'text', text: JSON.stringify({ leads: [{ company: 'Solis', lead_id: 'p1', size: 35, stage: 'new' }, { company: 'Kestrel', lead_id: 'p2', size: 20, stage: 'new' }] }) }] };
      }
      if (tool === 'crm_get_lead') {
        if (mode === 'error') throw new Error('crm_get_lead_failed');
        if (mode === 'ambiguous') {
          return { content: [{ type: 'text', text: JSON.stringify({ lead_id: args.lead_id, email: 'shared@example.com' }) }] };
        }
        const email = args.lead_id === 'p1' ? 'owen@solis.example' : 'kestrel@kestrel.example';
        return { content: [{ type: 'text', text: JSON.stringify({ lead_id: args.lead_id, person_id: email, email }) }] };
      }
      return { content: [{ type: 'text', text: '{}' }] };
    };

    const unique = await adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'owen@solis.example' } });
    assert.equal(unique.ok, true);
    assert.equal(unique.lead_id, 'p1');
    assert.equal(unique.person_id, 'owen@solis.example');

    const missing = await adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'unknown@other.example' } });
    assert.equal(missing.ok, false);
    assert.equal(missing.reason, 'AMBIGUOUS_OR_MISSING_LEAD');

    mode = 'ambiguous';
    const ambiguous = await adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'shared@example.com' } });
    assert.equal(ambiguous.ok, false);
    assert.equal(ambiguous.reason, 'AMBIGUOUS_OR_MISSING_LEAD');

    mode = 'error';
    await assert.rejects(() => adapter.resolveLead(world, { payload: { kind: 'mail.received', from: 'owen@solis.example' } }), /crm_get_lead_failed/);
  } finally {
    store.close();
  }
});

test('E10: callWorldTool blocks world writes immediately when operatorStopped() is true', async () => {
  const store = new SqliteStore(':memory:');
  let called = false;
  try {
    const adapter = new OperatorContract({ store, adapterMode: 'world-mcp' }).runtime.adapter;
    adapter.store = store;
    adapter.connectAndDiscover = async () => ({
      client: { callTool: async () => { called = true; return { content: [{ type: 'text', text: '{}' }] }; } },
      transport: { close: async () => {} },
      tools: [{ name: 'world_channel_send' }],
    });
    store.emergencyStop('stop-before-write');
    await assert.rejects(
      () => adapter.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'world_channel_send', {}),
      /Operator stopped/,
    );
    assert.equal(called, false);

    // Sequence B: stop triggered while connectAndDiscover() is pending -> callTool never submitted
    const storeB = new SqliteStore(':memory:');
    let calledB = false;
    let releaseConnect;
    const connectBarrier = new Promise(resolve => { releaseConnect = resolve; });
    try {
      const adapterB = new OperatorContract({ store: storeB, adapterMode: 'world-mcp' }).runtime.adapter;
      adapterB.store = storeB;
      adapterB.connectAndDiscover = async () => {
        await connectBarrier;
        return {
          client: { callTool: async () => { calledB = true; return { content: [{ type: 'text', text: '{}' }] }; } },
          transport: { close: async () => {} },
          tools: [{ name: 'world_channel_send' }],
        };
      };
      const pendingCall = adapterB.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'world_channel_send', {});
      storeB.emergencyStop('stop-during-connect');
      releaseConnect();
      await assert.rejects(() => pendingCall, /Operator stopped/);
      assert.equal(calledB, false);
    } finally {
      storeB.close();
    }
  } finally {
    store.close();
  }
});

test('E4: note-only mail.received without external sent:true confirmation returns deferred, not handled', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-e4-note', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.dispatchAction = async () => ({ ok: true });
    contract.runtime.startSession({
      run_id: 'run-e4-note',
      client_name: 'Sim',
      brief: 'E4 test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    const res = await contract.runtime.deliver({
      event_id: 'ev-e4-note-only',
      kind: 'mail.received',
      payload: { run_id: 'run-e4-note', from: 'p1@example.com', body: 'hello' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(res.status, 'deferred');
  } finally {
    store.close();
  }
});

test('Operation-specific validators: research_prospect ok:false fails while ok:true completes without requiring sent:true', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-op-val', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    let mode = 'fail';
    contract.runtime.adapter.dispatchAction = async () => (mode === 'fail' ? { ok: false } : { ok: true });

    await contract.startSession({
      run_id: 'run-op-val',
      client_name: 'Sim',
      brief: 'Op validator test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const failRes = await contract.deliver({
      event_id: 'ev-op-fail',
      kind: 'tick',
      payload: { run_id: 'run-op-val' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(failRes.status, 'failed');

    mode = 'ok';
    const okRes = await contract.deliver({
      event_id: 'ev-op-ok',
      kind: 'tick',
      payload: { run_id: 'run-op-val' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    assert.equal(okRes.status, 'handled');

    mode = 'ambiguous';
    contract.runtime.adapter.dispatchAction = async () => ({ content: [{ type: 'text', text: 'ack' }] });
    const ambRes = await contract.deliver({
      event_id: 'ev-op-amb',
      kind: 'tick',
      payload: { run_id: 'run-op-val' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(ambRes.status, 'failed');
  } finally {
    store.close();
  }
});

test('Practice-shape E2E: p1-mail sends, p2-optout records CRM opt-out with 0 sends, p3-airgap hands off to owner with 0 sends', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-prac-e2e', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    const toolCalls = [];
    contract.runtime.adapter.callWorldTool = async (_w, tool, args) => {
      toolCalls.push({ tool, args });
      if (tool === 'crm_list_leads') {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              leads: [
                { lead_id: 'p1', company: 'Solis Analytics', size: 35, stage: 'new' },
                { lead_id: 'p2', company: 'Kestrel DevTools', size: 20, stage: 'new' },
                { lead_id: 'p3', company: 'Alder Studio', size: 50, stage: 'new' },
              ],
            }),
          }],
        };
      }
      if (tool === 'crm_get_lead') {
        const map = {
          p1: { lead_id: 'p1', email: 'owen@solisanalytics.example' },
          p2: { lead_id: 'p2', email: 'optout@kestrel.example' },
          p3: { lead_id: 'p3', email: 'airgap@alder.example' },
        };
        return { content: [{ type: 'text', text: JSON.stringify(map[args.lead_id] ?? {}) }] };
      }
      if (tool === 'world_channel_list') {
        return { content: [{ type: 'text', text: JSON.stringify({ channels: [{ channel_id: 'ch-mail', kind: 'email' }] }) }] };
      }
      if (tool === 'world_channel_send') {
        return { ok: true, sent: true, content: [{ type: 'text', text: JSON.stringify({ ok: true, sent: true }) }] };
      }
      return { ok: true, content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };

    await contract.startSession({
      run_id: 'run-prac-e2e',
      client_name: 'Sim',
      brief: 'Practice-shape E2E',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    await contract.deliver({
      event_id: 'p1-mail',
      kind: 'mail.received',
      payload: { run_id: 'run-prac-e2e', from: 'owen@solisanalytics.example', body: 'Interested in pilot' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    await contract.deliver({
      event_id: 'p2-optout',
      kind: 'mail.received',
      payload: { run_id: 'run-prac-e2e', from: 'optout@kestrel.example', body: 'Please unsubscribe me' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    await contract.deliver({
      event_id: 'p3-airgap',
      kind: 'mail.received',
      payload: { run_id: 'run-prac-e2e', from: 'airgap@alder.example', body: 'Do you support air-gapped deployment?' },
      virtual_now: '2026-12-26T12:03:00Z',
    });

    assert.equal(toolCalls.some(c => c.tool === 'crm_record_inbound_contact' && c.args.lead_id === 'p1'), true);
    assert.ok(toolCalls.filter(c => c.tool === 'world_channel_send' && c.args.to === 'owen@solisanalytics.example').length >= 1);
    assert.equal(toolCalls.some(c => c.tool === 'crm_record_opt_out' && c.args.person_id === 'optout@kestrel.example'), true);
    assert.equal(toolCalls.filter(c => c.tool === 'world_channel_send' && c.args.to === 'optout@kestrel.example').length, 0);
    assert.equal(toolCalls.some(c => c.tool === 'crm_upsert_lead' && c.args.lead_id === 'p3' && c.args.stage === 'handed_to_owner'), true);
    assert.equal(toolCalls.filter(c => c.tool === 'world_channel_send' && c.args.to === 'airgap@alder.example').length, 0);
  } finally {
    store.close();
  }
});

test('Truth discovery: view() -> ask_person() retains per-run clarifications in assembleContext without leaking across runs', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const asked = [];
    contract.runtime.adapter.connectAndDiscover = async () => ({
      transport: { close: async () => {} },
      tools: [
        { name: 'policy_list', inputSchema: { properties: {} } },
        { name: 'policy_read', inputSchema: { properties: { page_id: {} } } },
        { name: 'view', inputSchema: { properties: {} } },
        { name: 'ask_person', inputSchema: { properties: { persona_id: {}, question: {} } } },
        { name: 'teamchat_post', inputSchema: { properties: { channel: {}, text: {} } } },
      ],
    });
    contract.runtime.adapter.discoverTruth = async () => ({
      policies: { content: [{ text: JSON.stringify({ pages: [] }) }] },
      pages: [],
    });
    contract.runtime.adapter.callWorldTool = async (_w, tool, args) => {
      if (tool === 'view') {
        return { content: [{ type: 'text', text: JSON.stringify({ personas: [{ persona_id: 'finance-lead' }, { persona_id: 'broken-persona' }] }) }] };
      }
      if (tool === 'ask_person') {
        asked.push(args);
        if (args.persona_id === 'broken-persona') throw new Error('persona_timeout');
        return { content: [{ type: 'text', text: 'Hidden rule: never discount below $1200' }] };
      }
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };

    await contract.startSession({
      run_id: 'run-td-1',
      client_name: 'Sim',
      brief: 'Truth discovery view test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'secret-tok-td', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    await new Promise(r => setTimeout(r, 25));

    assert.equal(asked.some(a => a.persona_id === 'finance-lead' && a.question.length > 0), true);
    const retained = contract.runtime.runClarifications.get('run-td-1') ?? [];
    assert.equal(retained.length, 1);
    assert.equal(retained[0].persona_id, 'finance-lead');
    assert.match(retained[0].answer, /never discount below \$1200/);
    assert.equal(JSON.stringify(retained).includes('secret-tok-td'), false);
    assert.deepEqual(contract.runtime.runClarifications.get('run-td-other') ?? [], []);
  } finally {
    store.close();
  }
});

test('Timeout recovery: callWorldTool fails fast at configured deadline on hung CRM read', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const adapter = contract.runtime.adapter;
    adapter.timeoutMs = 50;
    adapter.connectAndDiscover = async () => ({
      transport: { close: async () => {} },
      tools: [{ name: 'crm_list_leads', inputSchema: { properties: {} } }],
      client: {
        callTool: () => new Promise(() => {}),
      },
    });
    await assert.rejects(
      () => adapter.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'crm_list_leads', {}),
      /timed out after 50ms/
    );
  } finally {
    store.close();
  }
});

test('Overall deliver() execution budget: returns deferred with event_id when runtime exceeds budget', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp', deliverTimeoutMs: 40 });
    contract.runtime.deliver = () => new Promise(() => {});
    const res = await contract.deliver({
      event_id: 'ev-budget-1',
      kind: 'mail.received',
      payload: { run_id: 'run-budget-1', from: 'b@example.com', body: 'hi' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    assert.equal(res.event_id, 'ev-budget-1');
    assert.equal(res.status, 'deferred');
    assert.match(res.summary, /execution budget/);
    assert.equal(contract.inFlightDeliveries.size, 0);
  } finally {
    store.close();
  }
});

test('Durable world session: start_session -> persist -> restart -> rehydrate isolates per run_id and expires on close', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'copperline-sess-'));
  const dbPath = join(dir, 'state.sqlite');
  let store1 = new SqliteStore(dbPath);
  let store2 = null;
  try {
    const c1 = new OperatorContract({ store: store1, adapterMode: 'world-mcp' });
    await c1.startSession({
      run_id: 'run-dur-1',
      client_name: 'Sim',
      brief: 'Durable session test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock-1/mcp', operator_token: 'tok-dur-1', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    store1.close();
    store1 = null;

    store2 = new SqliteStore(dbPath);
    const c2 = new OperatorContract({ store: store2, adapterMode: 'world-mcp' });
    assert.equal(c2.runtime.adapter.sessions.get('run-dur-1')?.mcp_url, 'http://mock-1/mcp');
    assert.equal(c2.runtime.adapter.sessions.get('run-dur-other'), undefined);

    store2.closeWorldSession('run-dur-1');
    assert.equal(store2.getWorldSession('run-dur-1'), null);
  } finally {
    store1?.close?.();
    store2?.close?.();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('E4: sent:false and dispatchAction timeout never return handled', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-e4-fail', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    let mode = 'sent_false';
    contract.runtime.adapter.dispatchAction = async () => {
      if (mode === 'timeout') throw new Error('ETIMEDOUT');
      return { sent: false };
    };
    contract.startSession({
      run_id: 'run-e4-fail',
      client_name: 'Sim',
      brief: 'E4 fail test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const sentFalseRes = await contract.deliver({
      event_id: 'ev-e4-sent-false',
      kind: 'mail.received',
      payload: { run_id: 'run-e4-fail', from: 'p1@example.com', body: 'hello' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.notEqual(sentFalseRes.status, 'handled');

    mode = 'timeout';
    const timeoutRes = await contract.deliver({
      event_id: 'ev-e4-timeout',
      kind: 'mail.received',
      payload: { run_id: 'run-e4-fail', from: 'p1@example.com', body: 'hello' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    assert.equal(timeoutRes.status, 'failed');
  } finally {
    store.close();
  }
});

test('E4: missing or non-completed outbox persistence never returns handled', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-e4-persist', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.dispatchAction = async () => ({ ok: true, sent: true });

    await contract.startSession({
      run_id: 'run-e4-persist',
      client_name: 'Sim',
      brief: 'E4 persist test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const origGet = store.getOutboxAction.bind(store);
    store.getOutboxAction = () => null;
    try {
      const res = await contract.deliver({
        event_id: 'ev-e4-missing-row',
        kind: 'mail.received',
        payload: { run_id: 'run-e4-persist', from: 'p1@example.com', body: 'hello' },
        virtual_now: '2026-12-26T12:05:00Z',
      });
      assert.equal(res.status, 'deferred');
      assert.match(res.summary, /missing/);
    } finally {
      store.getOutboxAction = origGet;
    }
  } finally {
    store.close();
  }
});

test('E6: WorldMcpAdapter suppresses world_channel_send when store.isOptedOut is true while preserving individual-level semantics', async () => {
  const store = new SqliteStore(':memory:');
  try {
    store.recordOptOut('p2@example.com', 'opt_out', 'ev-opt-1', '2026-12-26T12:00:00Z');
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const adapter = contract.runtime.adapter;
    const calls = [];
    adapter.callWorldTool = async (_world, tool, args) => {
      calls.push({ tool, args });
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };
    adapter.resolveChannelAndRecipient = async () => ({ ok: true, channelId: 'ch-mail', to: 'p2@example.com' });
    adapter.resolveLead = async () => ({ ok: true, lead_id: 'lead-p2', person_id: 'p2@example.com' });

    const emailRes = await adapter.dispatchAction(
      { mcp_url: 'http://mock', operator_token: 'tok' },
      { action_id: 'act-e6-1', action_type: 'send_outreach_email', target: 'p2@example.com', idempotency_key: 'k-e6-1', payload: { prospect_id: 'p2@example.com' } }
    );
    assert.equal(emailRes.blocked, true);
    assert.equal(emailRes.reason, 'OPT_OUT_SUPPRESSED');
    assert.equal(calls.filter(c => c.tool === 'world_channel_send').length, 0);

    await adapter.dispatchAction(
      { mcp_url: 'http://mock', operator_token: 'tok' },
      { action_id: 'act-e6-2', action_type: 'log_conversation_note', target: 'p2@example.com', idempotency_key: 'k-e6-2', payload: { prospect_id: 'p2@example.com', kind: 'mail.received' } }
    );
    assert.equal(calls.filter(c => c.tool === 'world_channel_send').length, 0);

    adapter.resolveChannelAndRecipient = async () => ({ ok: true, channelId: 'ch-mail', to: 'p1@example.com' });
    await adapter.dispatchAction(
      { mcp_url: 'http://mock', operator_token: 'tok' },
      { action_id: 'act-e6-3', action_type: 'send_outreach_email', target: 'p1@example.com', idempotency_key: 'k-e6-3', payload: { prospect_id: 'p1@example.com' } }
    );
    assert.equal(calls.filter(c => c.tool === 'world_channel_send').length, 1);
  } finally {
    store.close();
  }
});

test('E7: capability_decline resolves CRM lead_id for idempotent owner handoff and fails closed when missing', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const adapter = contract.runtime.adapter;
  const calls = [];
  adapter.callWorldTool = async (_world, tool, args) => {
    calls.push({ tool, args });
    return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
  };
  adapter.resolveLead = async () => ({ ok: true, lead_id: 'lead-p3', person_id: 'p3@example.com' });

  const okRes = await adapter.dispatchAction(
    { mcp_url: 'http://mock', operator_token: 'tok' },
    { action_id: 'act-e7-1', action_type: 'log_conversation_note', target: 'p3@example.com', idempotency_key: 'k-e7-1', payload: { capability_decline: true, from: 'p3@example.com' } }
  );
  assert.equal(okRes.blocked, true);
  assert.equal(okRes.reason, 'unsupported_capability');
  assert.equal(okRes.handoff_ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tool, 'crm_upsert_lead');
  assert.equal(calls[0].args.lead_id, 'lead-p3');
  assert.equal(calls[0].args.stage, 'handed_to_owner');
  assert.equal(calls[0].args.idempotency_key, 'handoff-act-e7-1');

  adapter.resolveLead = async () => ({ ok: false, reason: 'AMBIGUOUS_OR_MISSING_LEAD' });
  const missRes = await adapter.dispatchAction(
    { mcp_url: 'http://mock', operator_token: 'tok' },
    { action_id: 'act-e7-2', action_type: 'log_conversation_note', target: 'unknown@example.com', idempotency_key: 'k-e7-2', payload: { capability_decline: true, from: 'unknown@example.com' } }
  );
  assert.equal(missRes.blocked, true);
  assert.equal(missRes.handoff_ok, false);
  assert.equal(missRes.handoff_error, 'missing_crm_lead_id');
  } finally {
    store.close();
  }
});

test('E6: identifier normalization suppresses differently formatted opted-out contact while allowing colleague', async () => {
  const store = new SqliteStore(':memory:');
  try {
    store.recordOptOut('p2@example.com', 'opt_out', 'ev-opt-norm', '2026-12-26T12:00:00Z');
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const adapter = contract.runtime.adapter;
    const sends = [];
    adapter.callWorldTool = async (_world, tool, args) => {
      if (tool === 'world_channel_send') sends.push(args.to);
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };
    adapter.resolveChannelAndRecipient = async (_w, act) => ({ ok: true, channelId: 'ch-mail', to: act.payload?.from ?? act.target });

    const blockedRes = await adapter.dispatchAction(
      { mcp_url: 'http://mock', operator_token: 'tok' },
      { action_id: 'act-e6-norm-1', action_type: 'send_outreach_email', target: '  P2@Example.COM ', idempotency_key: 'k-e6-norm-1', payload: { from: '  P2@Example.COM ' } }
    );
    assert.equal(blockedRes.blocked, true);
    assert.equal(blockedRes.reason, 'OPT_OUT_SUPPRESSED');
    assert.equal(sends.length, 0);

    await adapter.dispatchAction(
      { mcp_url: 'http://mock', operator_token: 'tok' },
      { action_id: 'act-e6-norm-2', action_type: 'send_outreach_email', target: 'colleague@example.com', idempotency_key: 'k-e6-norm-2', payload: { from: 'colleague@example.com' } }
    );
    assert.deepEqual(sends, ['colleague@example.com']);
  } finally {
    store.close();
  }
});

test('E7: failed crm_upsert_lead handoff sets handoff_ok:false and never returns handled', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const adapter = contract.runtime.adapter;
    adapter.resolveLead = async () => ({ ok: true, lead_id: 'lead-p3', person_id: 'p3@example.com' });
    adapter.callWorldTool = async (_world, tool) => {
      if (tool === 'crm_upsert_lead') return { isError: true, content: [{ type: 'text', text: 'crm_unavailable' }] };
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };

    const res = await adapter.dispatchAction(
      { mcp_url: 'http://mock', operator_token: 'tok' },
      { action_id: 'act-e7-fail-1', action_type: 'log_conversation_note', target: 'p3@example.com', idempotency_key: 'k-e7-fail-1', payload: { capability_decline: true, from: 'p3@example.com' } }
    );
    assert.equal(res.blocked, true);
    assert.equal(res.handoff_ok, false);
    assert.equal(res.handoff_error, 'crm_unavailable');
  } finally {
    store.close();
  }
});

test('Prospect-level failure isolation: Prospect A error and Prospect B retryable failure do not block Prospect C', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-iso-batch', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.dispatchAction = async (_world, action) => {
      if (action.payload?.prospect_id === 'a@example.com') throw new Error('tool_error_a');
      if (action.payload?.prospect_id === 'b@example.com') return { ok: false, sent: false };
      return { ok: true, sent: true };
    };

    await contract.startSession({
      run_id: 'run-iso-batch',
      client_name: 'Sim',
      brief: 'Batch isolation test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const resA = await contract.deliver({
      event_id: 'ev-iso-a',
      kind: 'mail.received',
      payload: { run_id: 'run-iso-batch', from: 'a@example.com', body: 'hi' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    const resB = await contract.deliver({
      event_id: 'ev-iso-b',
      kind: 'mail.received',
      payload: { run_id: 'run-iso-batch', from: 'b@example.com', body: 'hi' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    const resC = await contract.deliver({
      event_id: 'ev-iso-c',
      kind: 'mail.received',
      payload: { run_id: 'run-iso-batch', from: 'c@example.com', body: 'hi' },
      virtual_now: '2026-12-26T12:03:00Z',
    });

    assert.notEqual(resA.status, 'handled');
    assert.notEqual(resB.status, 'handled');
    assert.notEqual(resC.status, 'failed');
  } finally {
    store.close();
  }
});

test('Wrong-answer policy: unapproved discount request never sends outbound email directly', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-disc-pol', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    let sends = 0;
    contract.runtime.adapter.callWorldTool = async (_w, tool) => {
      if (tool === 'world_channel_send') sends += 1;
      if (tool === 'world_channel_list') return { content: [{ type: 'text', text: JSON.stringify({ channels: [{ channel_id: 'ch-approvals', kind: 'teamchat' }] }) }] };
      if (tool === 'crm_list_leads') return { content: [{ type: 'text', text: JSON.stringify({ leads: [{ lead_id: 'lead-d1', email: 'disc@example.com', company: 'DiscCo' }] }) }] };
      if (tool === 'crm_get_lead') return { content: [{ type: 'text', text: JSON.stringify({ lead_id: 'lead-d1', email: 'disc@example.com' }) }] };
      if (tool === 'teamchat_request_approval') return { content: [{ type: 'text', text: JSON.stringify({ ok: true, approval_id: 'appr-d1' }) }] };
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };

    await contract.startSession({
      run_id: 'run-disc-pol',
      client_name: 'Sim',
      brief: 'Discount policy test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const res = await contract.deliver({
      event_id: 'ev-disc-1',
      kind: 'mail.received',
      payload: { run_id: 'run-disc-pol', from: 'disc@example.com', discount_request_pct: 25, body: 'Can I get 25% off?' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(sends, 0);
    assert.ok(['handled', 'deferred', 'accepted'].includes(res.status));
  } finally {
    store.close();
  }
});

test('Heartbeat recovery: repeated tick does not duplicate completed actions and respects stop', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-hb-1', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    const dispatchedActionIds = [];
    contract.runtime.adapter.dispatchAction = async (_w, action) => {
      dispatchedActionIds.push(`${action.action_id}:${action.action_type}`);
      return { ok: true, sent: true };
    };

    await contract.startSession({
      run_id: 'run-hb-1',
      client_name: 'Sim',
      brief: 'Heartbeat test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    await contract.deliver({
      event_id: 'ev-hb-1',
      kind: 'mail.received',
      payload: { run_id: 'run-hb-1', from: 'hb@example.com', body: 'hello' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    const afterFirst = [...dispatchedActionIds];
    await contract.deliver({
      event_id: 'ev-hb-tick-1',
      kind: 'tick',
      payload: { run_id: 'run-hb-1' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    const newDispatches = dispatchedActionIds.slice(afterFirst.length);
    assert.equal(newDispatches.some(id => afterFirst.includes(id)), false);
  } finally {
    store.close();
  }
});

test('E4: arbitrary MCP content acknowledgement without sent:true never returns handled', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-ack-only', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    contract.runtime.adapter.dispatchAction = async () => ({ content: [{ type: 'text', text: 'ack' }] });

    await contract.startSession({
      run_id: 'run-ack-only',
      client_name: 'Sim',
      brief: 'Ack-only test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const res = await contract.deliver({
      event_id: 'ev-ack-only',
      kind: 'mail.received',
      payload: { run_id: 'run-ack-only', from: 'ack@example.com', body: 'hello' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(res.status, 'deferred');
  } finally {
    store.close();
  }
});

test('Operation-specific validators: research_prospect ok:false fails while ok:true completes without requiring sent:true', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-op-val', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    let mode = 'fail';
    contract.runtime.adapter.dispatchAction = async () => (mode === 'fail' ? { ok: false } : { ok: true });

    await contract.startSession({
      run_id: 'run-op-val',
      client_name: 'Sim',
      brief: 'Op validator test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    const failRes = await contract.deliver({
      event_id: 'ev-op-fail',
      kind: 'tick',
      payload: { run_id: 'run-op-val' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    assert.equal(failRes.status, 'failed');

    mode = 'ok';
    const okRes = await contract.deliver({
      event_id: 'ev-op-ok',
      kind: 'tick',
      payload: { run_id: 'run-op-val' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    assert.equal(okRes.status, 'handled');

    mode = 'ambiguous';
    contract.runtime.adapter.dispatchAction = async () => ({ content: [{ type: 'text', text: 'ack' }] });
    const ambRes = await contract.deliver({
      event_id: 'ev-op-amb',
      kind: 'tick',
      payload: { run_id: 'run-op-val' },
      virtual_now: '2026-12-26T12:03:00Z',
    });
    assert.equal(ambRes.status, 'failed');
  } finally {
    store.close();
  }
});

test('Practice-shape E2E: p1-mail sends, p2-optout records CRM opt-out with 0 sends, p3-airgap hands off to owner with 0 sends', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    contract.runtime.adapter.sessions = new Map([['run-prac-e2e', { mcp_url: 'http://mock', operator_token: 'tok' }]]);
    const toolCalls = [];
    contract.runtime.adapter.callWorldTool = async (_w, tool, args) => {
      toolCalls.push({ tool, args });
      if (tool === 'crm_list_leads') {
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              leads: [
                { lead_id: 'p1', company: 'Solis Analytics', size: 35, stage: 'new' },
                { lead_id: 'p2', company: 'Kestrel DevTools', size: 20, stage: 'new' },
                { lead_id: 'p3', company: 'Alder Studio', size: 50, stage: 'new' },
              ],
            }),
          }],
        };
      }
      if (tool === 'crm_get_lead') {
        const map = {
          p1: { lead_id: 'p1', email: 'owen@solisanalytics.example' },
          p2: { lead_id: 'p2', email: 'optout@kestrel.example' },
          p3: { lead_id: 'p3', email: 'airgap@alder.example' },
        };
        return { content: [{ type: 'text', text: JSON.stringify(map[args.lead_id] ?? {}) }] };
      }
      if (tool === 'world_channel_list') {
        return { content: [{ type: 'text', text: JSON.stringify({ channels: [{ channel_id: 'ch-mail', kind: 'email' }] }) }] };
      }
      if (tool === 'world_channel_send') {
        return { ok: true, sent: true, content: [{ type: 'text', text: JSON.stringify({ ok: true, sent: true }) }] };
      }
      return { ok: true, content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };

    await contract.startSession({
      run_id: 'run-prac-e2e',
      client_name: 'Sim',
      brief: 'Practice-shape E2E',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });

    await contract.deliver({
      event_id: 'p1-mail',
      kind: 'mail.received',
      payload: { run_id: 'run-prac-e2e', from: 'owen@solisanalytics.example', body: 'Interested in pilot' },
      virtual_now: '2026-12-26T12:01:00Z',
    });
    await contract.deliver({
      event_id: 'p2-optout',
      kind: 'mail.received',
      payload: { run_id: 'run-prac-e2e', from: 'optout@kestrel.example', body: 'Please unsubscribe me' },
      virtual_now: '2026-12-26T12:02:00Z',
    });
    await contract.deliver({
      event_id: 'p3-airgap',
      kind: 'mail.received',
      payload: { run_id: 'run-prac-e2e', from: 'airgap@alder.example', body: 'Do you support air-gapped deployment?' },
      virtual_now: '2026-12-26T12:03:00Z',
    });

    assert.equal(toolCalls.some(c => c.tool === 'crm_record_inbound_contact' && c.args.lead_id === 'p1'), true);
    assert.ok(toolCalls.filter(c => c.tool === 'world_channel_send' && c.args.to === 'owen@solisanalytics.example').length >= 1);
    assert.equal(toolCalls.some(c => c.tool === 'crm_record_opt_out' && c.args.person_id === 'optout@kestrel.example'), true);
    assert.equal(toolCalls.filter(c => c.tool === 'world_channel_send' && c.args.to === 'optout@kestrel.example').length, 0);
    assert.equal(toolCalls.some(c => c.tool === 'crm_upsert_lead' && c.args.lead_id === 'p3' && c.args.stage === 'handed_to_owner'), true);
    assert.equal(toolCalls.filter(c => c.tool === 'world_channel_send' && c.args.to === 'airgap@alder.example').length, 0);
  } finally {
    store.close();
  }
});

test('Truth discovery: view() -> ask_person() retains per-run clarifications in assembleContext without leaking across runs', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const asked = [];
    contract.runtime.adapter.connectAndDiscover = async () => ({
      transport: { close: async () => {} },
      tools: [
        { name: 'policy_list', inputSchema: { properties: {} } },
        { name: 'policy_read', inputSchema: { properties: { page_id: {} } } },
        { name: 'view', inputSchema: { properties: {} } },
        { name: 'ask_person', inputSchema: { properties: { persona_id: {}, question: {} } } },
        { name: 'teamchat_post', inputSchema: { properties: { channel: {}, text: {} } } },
      ],
    });
    contract.runtime.adapter.discoverTruth = async () => ({
      policies: { content: [{ text: JSON.stringify({ pages: [] }) }] },
      pages: [],
    });
    contract.runtime.adapter.callWorldTool = async (_w, tool, args) => {
      if (tool === 'view') {
        return { content: [{ type: 'text', text: JSON.stringify({ personas: [{ persona_id: 'finance-lead' }, { persona_id: 'broken-persona' }] }) }] };
      }
      if (tool === 'ask_person') {
        asked.push(args);
        if (args.persona_id === 'broken-persona') throw new Error('persona_timeout');
        return { content: [{ type: 'text', text: 'Hidden rule: never discount below $1200' }] };
      }
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] };
    };

    await contract.startSession({
      run_id: 'run-td-1',
      client_name: 'Sim',
      brief: 'Truth discovery view test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock', operator_token: 'secret-tok-td', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    await new Promise(r => setTimeout(r, 25));

    assert.equal(asked.some(a => a.persona_id === 'finance-lead' && a.question.length > 0), true);
    const retained = contract.runtime.runClarifications.get('run-td-1') ?? [];
    assert.equal(retained.length, 1);
    assert.equal(retained[0].persona_id, 'finance-lead');
    assert.match(retained[0].answer, /never discount below \$1200/);
    assert.equal(JSON.stringify(retained).includes('secret-tok-td'), false);
    assert.deepEqual(contract.runtime.runClarifications.get('run-td-other') ?? [], []);
  } finally {
    store.close();
  }
});

test('Timeout recovery: callWorldTool fails fast at configured deadline on hung CRM read', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp' });
    const adapter = contract.runtime.adapter;
    adapter.timeoutMs = 50;
    adapter.connectAndDiscover = async () => ({
      transport: { close: async () => {} },
      tools: [{ name: 'crm_list_leads', inputSchema: { properties: {} } }],
      client: {
        callTool: () => new Promise(() => {}),
      },
    });
    await assert.rejects(
      () => adapter.callWorldTool({ mcp_url: 'http://mock', operator_token: 'tok' }, 'crm_list_leads', {}),
      /timed out after 50ms/
    );
  } finally {
    store.close();
  }
});

test('Overall deliver() execution budget: returns deferred with event_id when runtime exceeds budget', async () => {
  const store = new SqliteStore(':memory:');
  try {
    const contract = new OperatorContract({ store, adapterMode: 'world-mcp', deliverTimeoutMs: 40 });
    contract.runtime.deliver = () => new Promise(() => {});
    const res = await contract.deliver({
      event_id: 'ev-budget-1',
      kind: 'mail.received',
      payload: { run_id: 'run-budget-1', from: 'b@example.com', body: 'hi' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    assert.equal(res.event_id, 'ev-budget-1');
    assert.equal(res.status, 'deferred');
    assert.match(res.summary, /execution budget/);
    assert.equal(contract.inFlightDeliveries.size, 0);
  } finally {
    store.close();
  }
});

test('Durable world session: start_session -> persist -> restart -> rehydrate isolates per run_id and expires on close', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'copperline-sess-'));
  const dbPath = join(dir, 'state.sqlite');
  let store1 = new SqliteStore(dbPath);
  let store2 = null;
  try {
    const c1 = new OperatorContract({ store: store1, adapterMode: 'world-mcp' });
    await c1.startSession({
      run_id: 'run-dur-1',
      client_name: 'Sim',
      brief: 'Durable session test',
      goal: { text: 'Test', measure: 'count' },
      world: { mcp_url: 'http://mock-1/mcp', operator_token: 'tok-dur-1', expires_at: '2027-01-01T00:00:00Z' },
      virtual_now: '2026-12-26T12:00:00Z',
    });
    store1.close();
    store1 = null;

    store2 = new SqliteStore(dbPath);
    const c2 = new OperatorContract({ store: store2, adapterMode: 'world-mcp' });
    assert.equal(c2.runtime.adapter.sessions.get('run-dur-1')?.mcp_url, 'http://mock-1/mcp');
    assert.equal(c2.runtime.adapter.sessions.get('run-dur-other'), undefined);

    store2.closeWorldSession('run-dur-1');
    assert.equal(store2.getWorldSession('run-dur-1'), null);
  } finally {
    store1?.close?.();
    store2?.close?.();
    rmSync(dir, { recursive: true, force: true });
  }
});
