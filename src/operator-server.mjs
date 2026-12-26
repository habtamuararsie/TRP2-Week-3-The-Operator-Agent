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
const asToolResult = value => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] });
const reportError = error => {
  process.stderr.write(`Tool error: ${error.message}\n`);
  return { isError: true, content: [{ type: 'text', text: error.message }] };
};

function createMcpServer() {
  const mcp = new McpServer({ name: operator.describe().name, version: operator.describe().version });
  mcp.registerTool('describe', {
    description: 'Return operator contract identity and capabilities.',
    outputSchema: { contract: z.literal('operator'), contract_version: z.literal('1'), name: z.string(), version: z.string(), capabilities: z.array(z.string()) },
  }, async () => asToolResult(operator.describe()));
  mcp.registerTool('start_session', {
    description: 'Open a durable operator run. Repeated run_id returns its first answer.',
    outputSchema: { accepted: z.boolean(), message: z.string().optional() },
    inputSchema: {
      run_id: z.string().min(1), client_name: z.string().optional(), brief: z.string().optional(),
      goal: z.unknown().optional(),
      world: z.unknown().optional(),
      virtual_now: z.string().optional(), owner_brief_id: z.string().optional(), products: z.array(z.unknown()).optional(), deadline_at: z.string().optional(),
    },
  }, async input => {
    process.stderr.write(`[mcp] tool=start_session run_id=${input.run_id}\n`);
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
      kind: z.string().min(1),
      virtual_now: z.string(), payload: z.record(z.string(), z.unknown()).optional(),
    },
  }, async input => {
    process.stderr.write(`[mcp] tool=deliver event_id=${input.event_id} kind=${input.kind}\n`);
    try { return asToolResult(await operator.deliver(input)); } catch (error) { return reportError(error); }
  });
  mcp.registerTool('status', {
    description: 'Return operator runtime state.',
    outputSchema: { state: z.enum(['working', 'idle', 'stopped', 'restarting']), in_flight: z.array(z.unknown()).optional(), memory_version: z.string().optional() },
  }, async () => {
    process.stderr.write('[mcp] tool=status\n');
    return asToolResult(operator.status());
  });
  mcp.registerTool('stop', {
    description: 'Persist the owner kill switch. No later world writes are allowed.',
    outputSchema: { stopped: z.boolean(), open_actions: z.number().int().nonnegative().optional() },
    inputSchema: { stop_id: z.string().min(1), reason: z.string(), virtual_now: z.string() },
  }, async input => {
    process.stderr.write(`[mcp] tool=stop stop_id=${input.stop_id}\n`);
    try { return asToolResult(operator.stop(input)); } catch (error) { return reportError(error); }
  });
  return mcp;
}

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
    const mcp = createMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  } catch (error) {
    process.stderr.write(`MCP request error: ${error.message}\n`);
    if (!res.headersSent) res.writeHead(400).end(error.message);
    else res.end();
  }
});

httpServer.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  process.stdout.write(`Operator MCP listening on ${process.env.HOST ?? '127.0.0.1'}:${port}/mcp\n`);
});

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (shuttingDown) return;
  shuttingDown = true;
  httpServer.close(async () => {
    try {
      await operator.runtime.drainInFlightDispatches();
    } finally {
      store.close();
      process.exit(0);
    }
  });
});
