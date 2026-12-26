import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { SqliteStore } from '../src/store.mjs';
import { OperatorContract } from '../src/operator-contract.mjs';
import { RelayAdapter } from '../src/relay-adapter.mjs';

async function withMockRelay(expectedKey, inboxQueue, fn) {
  const acked = [];
  const replies = [];
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedKey}`) {
      res.writeHead(401).end('Unauthorized');
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    const parsed = raw ? JSON.parse(raw) : undefined;
    const mcp = new McpServer({ name: 'mock-relay', version: '1.0.0' });
    mcp.registerTool('endpoint_inbox_next', { description: 'Next', inputSchema: {} }, async () => {
      const next = inboxQueue.shift() ?? null;
      return { content: [{ type: 'text', text: next ? JSON.stringify(next) : '' }] };
    });
    mcp.registerTool('endpoint_inbox_ack', { description: 'Ack', inputSchema: { request_id: z.string() } }, async ({ request_id }) => {
      acked.push(request_id);
      return { content: [{ type: 'text', text: 'ok' }] };
    });
    mcp.registerTool('endpoint_reply', { description: 'Reply', inputSchema: { request_id: z.string(), is_error: z.boolean(), result: z.unknown() } }, async args => {
      replies.push(args);
      return { content: [{ type: 'text', text: 'ok' }] };
    });
    mcp.registerTool('run_webhook_send', { description: 'Webhook', inputSchema: { event: z.string() } }, async args => {
      return { content: [{ type: 'text', text: JSON.stringify({ sent: true, event: args.event }) }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn({ url: `http://127.0.0.1:${port}/api/mcp/relay`, acked, replies });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('RelayAdapter polls, acks, dispatches operator@1.0.0 tools, and preserves idempotency', async () => {
  const store = new SqliteStore(':memory:');
  const contract = new OperatorContract({ store, adapterMode: 'local-sandbox' });
  const queue = [
    { request_id: 'req-1', tool: 'describe', arguments: {} },
    { request_id: 'req-2', tool: 'deliver', arguments: { event_id: 'ev-r1', kind: 'tick', virtual_now: '2026-12-25T10:00:00Z', payload: {} } },
    { request_id: 'req-3', tool: 'deliver', arguments: { event_id: 'ev-r1', kind: 'tick', virtual_now: '2026-12-25T10:00:00Z', payload: {} } },
  ];
  try {
    await withMockRelay('relay-secret-1', queue, async ({ url, acked, replies }) => {
      const relay = new RelayAdapter({ relayUrl: url, relayKey: 'relay-secret-1', contract });
      await relay.pollOnce();
      await relay.pollOnce();
      await relay.pollOnce();
      assert.deepEqual(acked, ['req-1', 'req-2', 'req-3']);
      assert.equal(replies[0].result.contract, 'operator');
      assert.deepEqual(replies[1].result, replies[2].result);
    });
  } finally {
    store.close();
  }
});

test('RelayAdapter rejects invalid relay key and supports graceful shutdown', async () => {
  const store = new SqliteStore(':memory:');
  const contract = new OperatorContract({ store, adapterMode: 'local-sandbox' });
  try {
    await withMockRelay('relay-secret-1', [], async ({ url }) => {
      const bad = new RelayAdapter({ relayUrl: url, relayKey: 'wrong-key', contract });
      await assert.rejects(() => bad.pollOnce());

      const good = new RelayAdapter({ relayUrl: url, relayKey: 'relay-secret-1', contract, pollIntervalMs: 20 });
      good.start();
      await good.stop();
      assert.equal(good.running, false);
    });
  } finally {
    store.close();
  }
});
