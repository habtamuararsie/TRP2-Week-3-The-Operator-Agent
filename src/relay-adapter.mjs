import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export class RelayAdapter {
  constructor({ relayUrl, relayKey, contract, pollIntervalMs = 500 } = {}) {
    if (!relayUrl || !relayKey) {
      throw new Error('SIMHOURS_RELAY_URL and SIMHOURS_RELAY_KEY are required.');
    }
    this.relayUrl = relayUrl;
    this.relayKey = relayKey;
    this.contract = contract;
    this.pollIntervalMs = pollIntervalMs;
    this.running = false;
  }

  async #withClient(fn) {
    const transport = new StreamableHTTPClientTransport(new URL(this.relayUrl), {
      requestInit: { headers: { Authorization: `Bearer ${this.relayKey}` } },
    });
    const client = new Client({ name: 'copperline-relay-client', version: '1.0.0' });
    await client.connect(transport);
    try {
      return await fn(client);
    } finally {
      await transport.close().catch(() => {});
    }
  }

  async dispatchTool(tool, args = {}) {
    if (tool === 'describe') return this.contract.describe();
    if (tool === 'start_session') return this.contract.startSession(args);
    if (tool === 'deliver') return this.contract.deliver(args);
    if (tool === 'status') return this.contract.status();
    if (tool === 'stop') return this.contract.stop(args);
    throw new Error(`Unsupported operator tool: ${tool}`);
  }

  async pollOnce() {
    return this.#withClient(async client => {
      const next = await client.callTool({ name: 'endpoint_inbox_next', arguments: {} });
      const text = next?.content?.[0]?.text;
      if (!text) return null;
      const item = JSON.parse(text);
      if (!item?.request_id || !item?.tool) return null;

      await client.callTool({ name: 'endpoint_inbox_ack', arguments: { request_id: item.request_id } });
      let result;
      let isError = false;
      try {
        result = await this.dispatchTool(item.tool, item.arguments ?? {});
      } catch (err) {
        isError = true;
        result = { error: err.message };
      }
      await client.callTool({
        name: 'endpoint_reply',
        arguments: { request_id: item.request_id, is_error: isError, result },
      });
      return { request_id: item.request_id, tool: item.tool, is_error: isError, result };
    });
  }

  async sendWebhook(args) {
    return this.#withClient(client => client.callTool({ name: 'run_webhook_send', arguments: args }));
  }

  start() {
    this.running = true;
    const loop = async () => {
      while (this.running) {
        try { await this.pollOnce(); } catch { /* reconnect on next tick */ }
        if (this.running) await new Promise(r => setTimeout(r, this.pollIntervalMs));
      }
    };
    this._loopPromise = loop();
  }

  async stop() {
    this.running = false;
    if (this._loopPromise) await this._loopPromise.catch(() => {});
  }
}
