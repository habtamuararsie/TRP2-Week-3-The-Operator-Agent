import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AdapterUnavailableError } from './adapters.mjs';

export class WorldMcpAdapter {
  constructor({ timeoutMs = 35000, store = null } = {}) {
    this.mode = 'world-mcp';
    this.timeoutMs = timeoutMs;
    this.store = store;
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
    const startedAt = Date.now();
    const sanitize = val => JSON.stringify(val ?? {}, (k, v) => (/token|secret|auth|password/i.test(k) ? '[REDACTED]' : v)).slice(0, 300);
    let transport;
    try {
      if (this.store?.operatorStopped?.()) {
        throw new AdapterUnavailableError(`Operator stopped; blocked world tool ${toolName}.`);
      }
      const conn = await this.connectAndDiscover(world);
      transport = conn.transport;
      if (!conn.tools.some(t => t.name === toolName)) {
        throw new AdapterUnavailableError(`World tool ${toolName} is not exposed by ${world.mcp_url}.`);
      }
      if (this.store?.operatorStopped?.()) {
        throw new AdapterUnavailableError(`Operator stopped; blocked world tool ${toolName}.`);
      }
      const toolTimeoutMs = toolName === 'ask_person' ? this.timeoutMs : Math.min(this.timeoutMs, 15000);
      let callTimer;
      const res = await Promise.race([
        conn.client.callTool({ name: toolName, arguments: args }),
        new Promise((_, reject) => {
          callTimer = setTimeout(() => {
            transport?.close?.().catch(() => {});
            reject(new AdapterUnavailableError(`World tool ${toolName} timed out after ${toolTimeoutMs}ms (elapsed=${Date.now() - startedAt}ms).`));
          }, toolTimeoutMs);
        }),
      ]).finally(() => {
        if (callTimer) clearTimeout(callTimer);
      });
      const parsed = this.unwrapJson(res);
      const ok = !res?.isError && parsed?.ok !== false;
      console.log(`[world-mcp] tool=${toolName} ok=${ok} duration_ms=${Date.now() - startedAt} args=${sanitize(args)} res=${sanitize(parsed ?? res)}`);
      if (!ok) {
        throw new AdapterUnavailableError(`World tool ${toolName} returned failure: ${sanitize(parsed ?? res)}`);
      }
      return res;
    } catch (err) {
      console.log(`[world-mcp] tool=${toolName} ok=false duration_ms=${Date.now() - startedAt} args=${sanitize(args)} error=${String(err?.message ?? err)}`);
      throw err;
    } finally {
      if (transport) await transport.close().catch(() => {});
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
      const payload = this.unwrapJson(listRes);
      const channels = Array.isArray(payload) ? payload : (payload?.channels ?? payload?.items ?? []);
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
      const inboxPayload = this.unwrapJson(inboxRes);
      const msgs = Array.isArray(inboxPayload) ? inboxPayload : (inboxPayload?.messages ?? inboxPayload?.items ?? []);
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

  async resolveLead(world, action) {
    const explicitLeadId = action.payload?.lead_id ?? null;
    if (explicitLeadId) {
      const res = await this.callWorldTool(world, 'crm_get_lead', { lead_id: String(explicitLeadId) });
      const payload = this.unwrapJson(res);
      const lead = payload?.lead ?? payload;
      if (res?.isError || !lead || (!lead.lead_id && !lead.id)) {
        return { ok: false, reason: 'LEAD_NOT_FOUND' };
      }
      return {
        ok: true,
        lead_id: String(lead.lead_id ?? lead.id),
        person_id: String(action.payload?.person_id ?? lead.person_id ?? action.payload?.from ?? lead.lead_id ?? lead.id),
      };
    }
    const listRes = await this.callWorldTool(world, 'crm_list_leads', {});
    const payload = this.unwrapJson(listRes);
    const leads = Array.isArray(payload) ? payload : (payload?.leads ?? payload?.items ?? []);
    if (!Array.isArray(leads) || leads.length === 0) {
      return { ok: false, reason: 'AMBIGUOUS_OR_MISSING_LEAD' };
    }
    const isInbound = String(action.payload?.kind ?? '').includes('received') || String(action.payload?.kind ?? '').includes('inbound');
    const needle = String(
      action.payload?.person_id ??
      (isInbound ? (action.payload?.from ?? action.payload?.sender ?? action.payload?.email) : null) ??
      action.payload?.prospect_id ??
      ''
    ).trim().toLowerCase();
    let matches = needle
      ? leads.filter(l => {
          const candidates = [l.lead_id, l.person_id]
            .filter(Boolean)
            .map(v => String(v).toLowerCase());
          return candidates.includes(needle);
        })
      : [];
    if (matches.length === 0 && needle) {
      const enriched = [];
      for (const l of leads) {
        const lid = l.lead_id ?? l.id;
        if (!lid) continue;
        const getRes = await this.callWorldTool(world, 'crm_get_lead', { lead_id: String(lid) });
        const gPayload = this.unwrapJson(getRes);
        const lead = gPayload?.lead ?? gPayload;
        if (lead && (lead.lead_id || lead.id)) enriched.push(lead);
      }
      matches = enriched.filter(l => {
        const contactVals = Array.isArray(l.contacts) ? l.contacts.flatMap(c => [c?.email, c?.person_id]) : [];
        const candidates = [l.lead_id, l.person_id, l.email, l.contact_email, ...contactVals]
          .filter(Boolean)
          .map(v => String(v).toLowerCase());
        return candidates.includes(needle);
      });
    }
    if (matches.length !== 1) {
      return { ok: false, reason: 'AMBIGUOUS_OR_MISSING_LEAD' };
    }
    const m = matches[0];
    return {
      ok: true,
      lead_id: String(m.lead_id ?? m.id),
      person_id: String(action.payload?.person_id ?? m.person_id ?? action.payload?.from ?? m.lead_id ?? m.id),
    };
  }

  async dispatchAction(world, action) {
    const rawIds = [action.payload?.prospect_id, action.payload?.from, action.payload?.recipient, action.target].filter(Boolean);
    const prospectIds = [...new Set(rawIds.flatMap(id => [String(id), String(id).trim().toLowerCase()]))];
    const storeOptedOut = Boolean(this.store && prospectIds.some(id => this.store.isOptedOut(id)));
    if (action.payload?.airgap || action.payload?.air_gap || action.payload?.capability_decline || /\b(air[\s-]?gap(ped)?|airgap)\b/i.test(`${action.payload?.subject ?? ''} ${action.payload?.body ?? ''} ${action.payload?.note ?? ''}`)) {
      let leadId = action.payload?.lead_id ?? null;
      let handoffOk = false;
      let handoffError = null;
      if (!leadId) {
        const resolvedLead = await this.resolveLead(world, action);
        if (resolvedLead.ok) leadId = resolvedLead.lead_id;
      }
      if (leadId) {
        try {
          const res = await this.callWorldTool(world, 'crm_upsert_lead', {
            lead_id: String(leadId),
            stage: 'handed_to_owner',
            reason: action.payload?.capability_decline ? 'unsupported_capability' : 'airgap_restricted',
            idempotency_key: `handoff-${action.action_id}`,
          });
          const parsed = this.unwrapJson(res);
          handoffOk = !res?.isError && parsed?.ok !== false;
          if (!handoffOk) handoffError = res?.content?.[0]?.text ?? 'crm_upsert_lead_failed';
        } catch (err) {
          handoffError = err.message;
        }
      } else {
        handoffError = 'missing_crm_lead_id';
      }
      return { blocked: true, reason: action.payload?.capability_decline ? 'unsupported_capability' : 'airgap_restricted', handoff_ok: handoffOk, handoff_error: handoffError };
    }
    const key = action.idempotency_key;
    if (action.action_type === 'send_outreach_email') {
      if (action.payload?.opt_out || action.payload?.air_gap || storeOptedOut) {
        return { blocked: true, reason: storeOptedOut ? 'OPT_OUT_SUPPRESSED' : 'POLICY_BLOCKED' };
      }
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
      const leadResolved = await this.resolveLead(world, action);
      if (!leadResolved.ok) return { blocked: true, reason: leadResolved.reason };
      const crmRes = await this.callWorldTool(world, 'crm_record_inbound_contact', {
        lead_id: leadResolved.lead_id,
        person_id: leadResolved.person_id,
        note: String(action.payload?.note ?? action.payload?.text ?? `Inbound ${action.payload?.kind ?? 'contact'} recorded`),
        idempotency_key: key,
      });
      if (!action.payload?.opt_out && !action.payload?.air_gap && !storeOptedOut) {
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
      const leadResolved = await this.resolveLead(world, action);
      if (!leadResolved.ok) return { blocked: true, reason: leadResolved.reason };
      return this.callWorldTool(world, 'crm_submit_delivery_order', {
        order_id: action.action_id,
        lead_id: leadResolved.lead_id,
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

  unwrapJson(res) {
    try {
      const parsed = JSON.parse(res?.content?.[0]?.text ?? 'null');
      if (parsed && typeof parsed === 'object') {
        return parsed.data?.response ?? parsed.response ?? parsed;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  async resolveTeamChatChannel(world) {
    const listRes = await this.callWorldTool(world, 'world_channel_list', {});
    const payload = this.unwrapJson(listRes);
    const channels = Array.isArray(payload) ? payload : (payload?.channels ?? payload?.items ?? []);
    if (!Array.isArray(channels) || channels.length === 0) return null;
    const match = channels.find(c => {
      const id = String(c?.channel_id ?? c?.id ?? c?.name ?? c ?? '').toLowerCase();
      const kind = String(c?.kind ?? c?.type ?? '').toLowerCase();
      return id.includes('approval') || id.includes('owner') || id.includes('teamchat') || kind.includes('slack') || kind.includes('teamchat');
    });
    if (!match) return null;
    return typeof match === 'string' ? match : (match.channel_id ?? match.id ?? match.name ?? null);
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
      const payload = this.unwrapJson(policies);
      const list = Array.isArray(payload) ? payload : (payload?.pages ?? payload?.items ?? []);
      const ids = Array.isArray(list) ? list.map(p => (typeof p === 'string' ? p : p?.page_id ?? p?.id)).filter(Boolean) : [];
      for (const id of ids) {
        try {
          pages.push({ page_id: id, content: await this.callWorldTool(world, 'policy_read', { page_id: id }) });
        } catch (err) {
          errors.push({ page_id: id, error: err.message });
        }
      }
    }
    const answer = (personaId && question) ? await this.callWorldTool(world, 'ask_person', { persona_id: personaId, question }) : null;
    return { policies, pages, page: pages[0]?.content ?? null, errors, answer };
  }
}
