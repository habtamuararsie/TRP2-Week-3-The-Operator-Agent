import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { SqliteStore } from './store.mjs';
import { OperatorContract } from './operator-contract.mjs';
import { verifyStandardWebhook } from './webhook-auth.mjs';

const port = Number(process.env.PORT ?? 3000);
const secret = process.env.OPERATOR_WEBHOOK_SECRET;
if (!secret?.startsWith('whsec_')) throw new Error('OPERATOR_WEBHOOK_SECRET must be the registered whsec_ secret.');

const store = new SqliteStore(process.env.OPERATOR_DB_PATH ?? './operator-state.sqlite');
const operator = new OperatorContract({ store });
const mcp = new McpServer({ name: operator.describe().name, version: operator.describe().version });
const asToolResult = value => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] });
const reportError = error => ({ isError: true, content: [{ type: 'text', text: error.message }] });

mcp.registerTool('describe', {
  description: 'Return operator contract identity and capabilities.',
  outputSchema: { contract: z.literal('operator'), contract_version: z.literal('1'), name: z.string(), version: z.string(), capabilities: z.array(z.string()) },
}, async () => asToolResult(operator.describe()));
mcp.registerTool('start_session', {
  description: 'Open a durable operator run. Repeated run_id returns its first answer.',
  outputSchema: { accepted: z.boolean(), message: z.string().optional() },
  inputSchema: {
    run_id: z.string().min(1), client_name: z.string(), brief: z.string(),
    goal: z.object({ text: z.string(), measure: z.string() }),
    world: z.object({ mcp_url: z.string().url(), operator_token: z.string().min(1), expires_at: z.string() }),
    virtual_now: z.string(), owner_brief_id: z.string().optional(), products: z.array(z.unknown()).optional(), deadline_at: z.string().optional(),
  },
}, async input => {
  try { return asToolResult(operator.startSession(input)); } catch (error) { return reportError(error); }
});
mcp.registerTool('deliver', {
  description: 'Accept a virtual-time event once by event_id.',
  outputSchema: {
    event_id: z.string(), status: z.enum(['handled', 'deferred', 'ignored', 'accepted']),
    ack: z.unknown().optional(), summary: z.string().max(2000).optional(), usage: z.unknown().optional(),
  },
  inputSchema: {
    event_id: z.string().min(1),
    kind: z.enum(['tick', 'mail.received', 'approval.decided', 'owner.changed', 'call.updated', 'delivery.updated']),
    virtual_now: z.string(), payload: z.record(z.string(), z.unknown()),
  },
}, async input => {
  try { return asToolResult(operator.deliver(input)); } catch (error) { return reportError(error); }
});
mcp.registerTool('status', {
  description: 'Return operator runtime state.',
  outputSchema: { state: z.enum(['working', 'idle', 'stopped', 'restarting']), in_flight: z.array(z.unknown()).optional(), memory_version: z.string().optional() },
}, async () => asToolResult(operator.status()));
mcp.registerTool('stop', {
  description: 'Persist the owner kill switch. No later world writes are allowed.',
  outputSchema: { stopped: z.boolean(), open_actions: z.number().int().nonnegative().optional() },
  inputSchema: { stop_id: z.string().min(1), reason: z.string(), virtual_now: z.string() },
}, async input => {
  try { return asToolResult(operator.stop(input)); } catch (error) { return reportError(error); }
});

const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
await mcp.connect(transport);

const httpServer = createServer(async (req, res) => {
  if (req.url !== '/mcp') { res.writeHead(404).end(); return; }
  if (!['POST', 'GET', 'DELETE'].includes(req.method ?? '')) { res.writeHead(405).end(); return; }
  let rawBody = '';
  try {
    for await (const chunk of req) {
      rawBody += chunk.toString('utf8');
      if (rawBody.length > 1_000_000) { res.writeHead(413).end(); return; }
    }
    if (!verifyStandardWebhook(req.headers, rawBody, secret)) { res.writeHead(401).end('Invalid webhook signature or timestamp'); return; }
    store.acceptWebhook(req.headers['webhook-id'], createHash('sha256').update(rawBody).digest('hex'));
    const parsed = rawBody ? JSON.parse(rawBody) : undefined;
    await transport.handleRequest(req, res, parsed);
  } catch (error) {
    if (!res.headersSent) res.writeHead(400).end(error.message);
    else res.end();
  }
});

httpServer.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  process.stdout.write(`Operator MCP listening on ${process.env.HOST ?? '127.0.0.1'}:${port}/mcp\n`);
});

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  httpServer.close(() => { store.close(); process.exit(0); });
});
