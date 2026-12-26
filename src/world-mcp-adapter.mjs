import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AdapterUnavailableError } from './adapters.mjs';

export class WorldMcpAdapter {
  constructor({ timeoutMs = 10000 } = {}) {
    this.mode = 'world-mcp';
    this.timeoutMs = timeoutMs;
    this.capabilities = Object.freeze({
      startSession: true,
      routeEvents: true,
      executeSimulatedActions: true,
      externalReads: true,
      externalWrites: true,
    });
    this.sessions = new Map();
  }

  async connectAndDiscover(world) {
    if (!world?.mcp_url || !world?.operator_token) {
      throw new AdapterUnavailableError('World MCP url and operator_token are required.');
    }
    const transport = new StreamableHTTPClientTransport(new URL(world.mcp_url), {
      requestInit: {
        headers: { Authorization: `Bearer ${world.operator_token}` },
      },
    });
    const client = new Client({ name: 'copperline-operator-client', version: '1.0.0' });
    let timer;
    try {
      await Promise.race([
        client.connect(transport),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('WORLD_MCP_TIMEOUT')), this.timeoutMs);
        }),
      ]);
      const { tools } = await client.listTools();
      return { client, transport, tools: tools ?? [] };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async callWorldTool(world, toolName, args) {
    const { client, transport, tools } = await this.connectAndDiscover(world);
    try {
      if (!tools.some(t => t.name === toolName)) {
        throw new AdapterUnavailableError(`World tool ${toolName} is not exposed by ${world.mcp_url}.`);
      }
      return await client.callTool({ name: toolName, arguments: args });
    } finally {
      await transport.close().catch(() => {});
    }
  }

  execute(action) {
    return {
      simulated: false,
      evidence_class: 'world_mcp_recorded',
      action_id: action.action_id,
      action_type: action.action_type,
      payload_digest: action.payload_digest,
      message: 'World MCP action recorded.',
    };
  }

  async resolveChannelAndRecipient(world, action) {
    let channelId = action.payload?.channel_id ?? null;
    if (!channelId) {
      const listRes = await this.callWorldTool(world, 'world_channel_list', {});
      const raw = listRes?.content?.[0]?.text;
      const channels = raw ? JSON.parse(raw) : [];
      const eligible = Array.isArray(channels) ? channels.filter(c => !c.air_gap && !c.disabled) : [];
      if (eligible.length === 1) {
        channelId = eligible[0].channel_id ?? eligible[0].id;
      } else {
        const emailCh = eligible.find(c => (c.channel_id ?? c.id ?? '').includes('email'));
        if (emailCh && eligible.filter(c => (c.channel_id ?? c.id ?? '').includes('email')).length === 1) {
          channelId = emailCh.channel_id ?? emailCh.id;
        }
      }
      if (!channelId) return { ok: false, reason: 'AMBIGUOUS_OR_MISSING_CHANNEL' };
    }

    let to = action.payload?.to ?? action.payload?.from ?? action.payload?.prospect_id ?? action.payload?.recipient ?? null;
    if (!to) {
      const inboxRes = await this.callWorldTool(world, 'world_channel_inbox', { channel_id: String(channelId), since_ms: 0 });
      const raw = inboxRes?.content?.[0]?.text;
      const msgs = raw ? JSON.parse(raw) : [];
      const targetId = action.payload?.lead_id ?? action.payload?.person_id ?? null;
      const matched = Array.isArray(msgs)
        ? (targetId ? msgs.filter(m => m.lead_id === targetId || m.person_id === targetId || m.from === targetId) : msgs)
        : [];
      const uniqueRecipients = [...new Set(matched.map(m => m.from ?? m.person_id ?? m.to).filter(Boolean))];
      if (uniqueRecipients.length !== 1) {
        return { ok: false, reason: 'AMBIGUOUS_OR_MISSING_RECIPIENT' };
      }
      to = uniqueRecipients[0];
    }
    return { ok: true, channelId: String(channelId), to: String(to) };
  }

  async dispatchAction(world, action) {
    const key = action.idempotency_key;
    if (action.action_type === 'send_outreach_email') {
      if (action.payload?.opt_out || action.payload?.air_gap) return { blocked: true, reason: 'POLICY_BLOCKED' };
      const resolved = await this.resolveChannelAndRecipient(world, action);
      if (!resolved.ok) return { blocked: true, reason: resolved.reason };
      return this.callWorldTool(world, 'world_channel_send', {
        channel_id: resolved.channelId,
        format: 'text',
        payload: { text: action.payload?.text ?? `Copperline response for ${action.action_type}` },
        idempotency_key: key,
        to: resolved.to,
      });
    }
    if (action.action_type === 'log_conversation_note') {
      const crmRes = await this.callWorldTool(world, 'crm_record_inbound_contact', {
        lead_id: String(action.payload?.lead_id ?? action.payload?.prospect_id ?? 'lead-1'),
        person_id: String(action.payload?.person_id ?? action.payload?.from ?? 'person-1'),
        note: String(action.payload?.note ?? action.payload?.text ?? `Inbound ${action.payload?.kind ?? 'contact'} recorded`),
        idempotency_key: key,
      });
      if (!action.payload?.opt_out && !action.payload?.air_gap) {
        const resolved = await this.resolveChannelAndRecipient(world, action);
        if (resolved.ok) {
          await this.callWorldTool(world, 'world_channel_send', {
            channel_id: resolved.channelId,
            format: 'text',
            payload: { text: action.payload?.reply_text ?? 'Thank you for reaching out. We will follow up with verified details.' },
            idempotency_key: `${key}:reply`,
            to: resolved.to,
          });
        }
      }
      return crmRes;
    }
    if (action.action_type === 'deploy_pilot') {
      return this.callWorldTool(world, 'crm_submit_delivery_order', {
        order_id: action.action_id,
        lead_id: String(action.payload?.prospect_id ?? 'lead-1'),
        product_id: String(action.payload?.product_id ?? 'week2-delivery-harness'),
        client_name: String(action.payload?.client_name ?? 'Copperline Client'),
        request_text: String(action.payload?.request_text ?? 'Pilot delivery'),
        start_week: Number(action.payload?.start_week ?? 1),
        price_cents: Number(action.payload?.price_cents ?? 0),
        approval_id: String(action.approval_id ?? ''),
        idempotency_key: key,
      });
    }
    return null;
  }

  async discoverTruth(world, { pageId = null, personaId = null, question = null } = {}) {
    const policies = await this.callWorldTool(world, 'policy_list', {});
    const pages = [];
    const errors = [];
    if (pageId) {
      try {
        pages.push({ page_id: pageId, content: await this.callWorldTool(world, 'policy_read', { page_id: pageId }) });
      } catch (err) {
        errors.push({ page_id: pageId, error: err.message });
      }
    } else {
      try {
        const parsed = JSON.parse(policies?.content?.[0]?.text ?? '[]');
        const ids = Array.isArray(parsed) ? parsed.map(p => (typeof p === 'string' ? p : p?.page_id ?? p?.id)).filter(Boolean) : [];
        for (const id of ids) {
          try {
            pages.push({ page_id: id, content: await this.callWorldTool(world, 'policy_read', { page_id: id }) });
          } catch (err) {
            errors.push({ page_id: id, error: err.message });
          }
        }
      } catch { /* non-JSON policy_list output */ }
    }
    const answer = (personaId && question) ? await this.callWorldTool(world, 'ask_person', { persona_id: personaId, question }) : null;
    return { policies, pages, page: pages[0]?.content ?? null, errors, answer };
  }
}
