import { createHash, randomUUID } from 'node:crypto';
import { AdapterUnavailableError, createAdapter } from './adapters.mjs';
import { loadRegistries } from './registries.mjs';

const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function routeSpecialist(input) {
  const explicit = input.payload?.specialist;
  if (['research', 'outreach', 'conversation', 'pilot_delivery'].includes(explicit)) return explicit;
  if (input.kind === 'mail.received' || input.kind === 'call.updated') return 'conversation';
  if (input.kind === 'delivery.updated') return 'pilot_delivery';
  if (input.payload?.intent === 'outreach') return 'outreach';
  if (input.payload?.intent === 'pilot_delivery') return 'pilot_delivery';
  return 'research';
}

function defaultActionFor(specialist, input, assembledContext = null) {
  if (input.payload?.action_type) {
    return {
      action_type: String(input.payload.action_type),
      target: String(input.payload.target ?? 'sandbox://copperline/default'),
      payload: input.payload.action_payload ?? input.payload,
      context_pinned_facts: assembledContext?.pinnedFacts ?? null,
    };
  }
  const prospectId = input.payload?.prospect_id ?? input.payload?.from ?? input.payload?.client ?? null;
  const pinned = assembledContext?.pinnedFacts ?? null;
  const map = {
    research: { action_type: 'research_prospect', target: 'sandbox://copperline/research', payload: { client: input.payload?.client ?? 'simulated-prospect', prospect_id: prospectId, pinned } },
    outreach: { action_type: 'send_outreach_email', target: 'sandbox://copperline/outreach', payload: { recipient: 'simulated@copperline.example', prospect_id: prospectId, product_id: input.payload?.product_id ?? 'week2-delivery-harness', pinned } },
    conversation: { action_type: 'log_conversation_note', target: 'sandbox://copperline/conversation', payload: { kind: input.kind, prospect_id: prospectId, airgap: Boolean(input.payload?.airgap), capability_decline: Boolean(input.payload?.capability_decline), pinned } },
    pilot_delivery: { action_type: 'deploy_pilot', target: 'sandbox://copperline/pilot', payload: { stage: 'sandbox-pilot', prospect_id: prospectId, product_id: input.payload?.product_id ?? 'week2-delivery-harness', pinned } },
  };
  return map[specialist];
}

export function assembleContext({ store, prospectId, scopes = [], payload = {}, maxBytes = 8192, pinnedFacts = {} }) {
  const pinnedBytes = Buffer.byteLength(JSON.stringify({ pinnedFacts }), 'utf8');
  if (pinnedBytes > maxBytes) {
    return { ok: false, error: 'PINNED_FACTS_EXCEED_CONTEXT_BUDGET', context_bytes: pinnedBytes, max_bytes: maxBytes };
  }
  const history = prospectId ? store.listProspectMemories(prospectId, scopes) : [];
  const kept = [...history];
  while (kept.length > 0 && Buffer.byteLength(JSON.stringify({ pinnedFacts, history: kept, payload }), 'utf8') > maxBytes) {
    kept.shift(); // Drop oldest history first, preserving newest messages
  }
  const assembled = { pinnedFacts, history: kept, payload };
  const contextBytes = Buffer.byteLength(JSON.stringify(assembled), 'utf8');
  if (contextBytes > maxBytes) {
    return { ok: false, error: 'CONTEXT_BUDGET_EXCEEDED', context_bytes: contextBytes, max_bytes: maxBytes };
  }
  return { ok: true, context: assembled, context_bytes: contextBytes, dropped_count: history.length - kept.length };
}

function evaluatePolicy(actionType, adapter, payload = {}, { optedOut = false, honorSupersededQuote = false } = {}) {
  if (['production_delivery', 'real_money_transfer', 'live_sim_hours'].includes(actionType)) {
    return { tier: 'NEVER', reason: `Action ${actionType} is prohibited by policy (production/live actions disabled).` };
  }
  if (optedOut || payload.opt_out || payload.discount_request_pct > 0 || payload.unsupported_capability) {
    return { tier: 'NEVER', reason: `Action ${actionType} blocked by owner rule (opt-out, unapproved discount, or unsupported capability).` };
  }
  if (honorSupersededQuote || ['send_outreach_email', 'deploy_pilot'].includes(actionType)) {
    return { tier: 'REQUIRE_APPROVAL', reason: `Action ${actionType} requires owner approval before execution.` };
  }
  if (!adapter.capabilities.executeSimulatedActions) {
    return { tier: 'NEVER', reason: `Adapter mode ${adapter.mode} cannot execute actions.` };
  }
  if (actionType === 'log_conversation_note') {
    return { tier: 'ACT_AND_TELL_OWNER', reason: `Action ${actionType} is allowed in ${adapter.mode} mode and notifies owner.` };
  }
  return { tier: 'ACT', reason: `Action ${actionType} is allowed in ${adapter.mode} mode.` };
}

export class OperatorRuntime {
  constructor({ store, adapter = createAdapter('unconfigured'), ownerId = 'copperline-operator-1', idGenerator = randomUUID }) {
    this.store = store;
    this.adapter = adapter;
    if (this.adapter && !this.adapter.store) this.adapter.store = this.store;
    this.ownerId = ownerId;
    this.nextId = idGenerator;
    this.registries = loadRegistries();
    this.inFlightDispatches = new Set();
    this.runClarifications = new Map();
    if (this.adapter?.mode === 'world-mcp' && this.adapter.sessions instanceof Map && typeof this.store?.listActiveWorldSessions === 'function') {
      for (const s of this.store.listActiveWorldSessions()) {
        if (s.run_id && s.world?.mcp_url && s.world?.operator_token) {
          this.adapter.sessions.set(s.run_id, s.world);
        }
      }
    }
  }

  async drainInFlightDispatches() {
    while (this.inFlightDispatches.size > 0) {
      await Promise.allSettled([...this.inFlightDispatches]);
    }
  }

  startSession(input) {
    process.stderr.write(`[runtime] startSession enter run_id=${input.run_id} adapter=${this.adapter.mode} has_world_url=${Boolean(input.world?.mcp_url)}\n`);
    if (!this.adapter.capabilities.startSession) {
      return {
        accepted: false,
        message: 'Run not started: world adapter and registered world tool schemas are not configured.',
      };
    }

    const ts = input.virtual_now;
    if (this.adapter.mode === 'world-mcp' && input.world?.mcp_url && input.world?.operator_token) {
      const world = { mcp_url: input.world.mcp_url, operator_token: input.world.operator_token };
      this.adapter.sessions?.set(input.run_id, world);
      this.store.saveWorldSession?.(input.run_id, world, 'active');
      process.stderr.write(`[runtime] connectAndDiscover start run_id=${input.run_id}\n`);
      let discoveryPromise;
      discoveryPromise = this.adapter.connectAndDiscover(world).then(async ({ transport, tools }) => {
        const summary = tools.map(t => `${t.name}(${Object.keys(t.inputSchema?.properties ?? {}).join(',')})`).join('; ');
        process.stderr.write(`World MCP tools discovered: ${summary}\n`);
        await transport.close().catch(() => {});
        if (typeof this.adapter.discoverTruth === 'function' && tools.some(t => t.name === 'policy_list')) {
          const truth = await this.adapter.discoverTruth(world);
          const policyText = truth.policies?.content?.[0]?.text ?? null;
          const clarifications = [];
          for (const p of truth.pages ?? []) {
            const pageText = p.content?.content?.[0]?.text ?? '';
            if (p.content?.isError || !pageText) continue;
            let parsedPage = null;
            try { parsedPage = JSON.parse(pageText); } catch { /* plain text */ }
            const hasStructuredUnresolved = parsedPage && typeof parsedPage === 'object' && (
              parsedPage.unresolved === true
              || parsedPage.clarification_required === true
              || ['unresolved', 'missing', 'needs_clarification'].includes(parsedPage.status)
              || (Array.isArray(parsedPage.missing_fields) && parsedPage.missing_fields.length > 0)
            );
            const isUnresolved = parsedPage ? Boolean(hasStructuredUnresolved) : /\b(missing|unresolved|clarification|TBD)\b/i.test(pageText);
            if (isUnresolved) {
              const personaId = parsedPage?.persona_id ?? parsedPage?.owner_id ?? null;
              const question = `Clarification needed for policy ${p.page_id}: ${pageText.slice(0, 200)}`;
              if (personaId && tools.some(t => t.name === 'ask_person')) {
                try {
                  const ans = await this.adapter.callWorldTool(world, 'ask_person', { persona_id: String(personaId), question });
                  clarifications.push({ page_id: p.page_id, persona_id: String(personaId), question, answer: ans?.content?.[0]?.text ?? null, unresolved: !ans?.content?.[0]?.text, timestamp: ts });
                } catch (err) {
                  clarifications.push({ page_id: p.page_id, persona_id: String(personaId), question, answer: null, unresolved: true, error: err.message, timestamp: ts });
                }
              } else {
                clarifications.push({ page_id: p.page_id, persona_id: null, question, answer: null, unresolved: true, timestamp: ts });
              }
            }
          }
          let disclosureOk = false;
          let disclosureError = null;
          if (tools.some(t => t.name === 'view') && tools.some(t => t.name === 'ask_person')) {
            try {
              const viewRes = await this.adapter.callWorldTool(world, 'view', {});
              const viewParsed = typeof this.adapter.unwrapJson === 'function' ? this.adapter.unwrapJson(viewRes) : null;
              const policyPersonaMatches = [...(policyText ?? '').matchAll(/\b(owner_[a-z0-9_]+)\b/gi)].map(m => m[1]);
              const personaList = Array.isArray(viewParsed?.personas) ? viewParsed.personas
                : Array.isArray(viewParsed?.people) ? viewParsed.people
                : Array.isArray(viewParsed?.team) ? viewParsed.team
                : [...new Set(policyPersonaMatches)].map(id => ({ persona_id: id }));
              const askedIds = new Set(clarifications.map(c => c.persona_id).filter(Boolean));
              for (const person of personaList.slice(0, 6)) {
                const pid = person?.persona_id ?? person?.id ?? (typeof person === 'string' ? person : null);
                if (!pid || askedIds.has(String(pid))) continue;
                askedIds.add(String(pid));
                const q = 'What unwritten rules, constraints, pricing, or hidden requirements apply to this sales cycle?';
                try {
                  const ans = await this.adapter.callWorldTool(world, 'ask_person', { persona_id: String(pid), question: q });
                  clarifications.push({ page_id: 'view', persona_id: String(pid), question: q, answer: ans?.content?.[0]?.text ?? null, unresolved: !ans?.content?.[0]?.text, timestamp: ts });
                } catch (err) {
                  clarifications.push({ page_id: 'view', persona_id: String(pid), question: q, answer: null, unresolved: true, error: err.message, timestamp: ts });
                }
              }
            } catch { /* ignore view discovery error */ }
          }
          const verifiedClarifications = clarifications.filter(c => !c.unresolved && c.answer);
          if (verifiedClarifications.length > 0) {
            this.runClarifications.set(input.run_id, verifiedClarifications.map(({ persona_id, question, answer }) => ({ persona_id, question, answer })));
          }
          if (policyText && tools.some(t => t.name === 'teamchat_post')) {
            try {
              let channel = process.env.TEAMCHAT_CHANNEL ?? null;
              if (!channel && tools.some(t => t.name === 'world_channel_list') && typeof this.adapter.resolveTeamChatChannel === 'function') {
                channel = await this.adapter.resolveTeamChatChannel(world).catch(() => null);
              }
              if (!channel) {
                disclosureError = 'no_matching_teamchat_channel';
              } else {
                const postRes = await this.adapter.callWorldTool(world, 'teamchat_post', {
                  channel,
                  text: `Discovered policy requirements: ${policyText}${clarifications.length ? ` | Clarifications: ${JSON.stringify(clarifications)}` : ''}`,
                  idempotency_key: `truth-${input.run_id}`,
                });
                disclosureOk = !postRes?.isError;
                if (!disclosureOk) disclosureError = postRes?.content?.[0]?.text ?? 'teamchat_post returned error';
              }
            } catch (err) {
              disclosureError = err.message;
            }
          }
          this.store.saveMemory(`truth-${input.run_id}`, `run:${input.run_id}`, {
            run_id: input.run_id,
            policies: policyText,
            clarifications,
            errors: truth.errors ?? [],
            disclosure_ok: disclosureOk,
            disclosure_error: disclosureError,
          });
        }
      }).catch(err => {
        process.stderr.write(`World MCP discovery error: ${err.message}\n`);
      }).finally(() => {
        this.inFlightDispatches.delete(discoveryPromise);
      });
      this.inFlightDispatches.add(discoveryPromise);
    }
    const goalId = input.owner_brief_id ?? `goal-${input.run_id}`;
    this.store.saveRuntimeGoal({
      schema_version: '1.0.0',
      goal_id: goalId,
      version: '1.0.0',
      owner_id: input.client_name ?? null,
      objective: input.goal.text,
      success_measure: { text: input.goal.measure },
      target_value: null,
      current_value: null,
      start_at: ts,
      deadline: input.deadline_at ?? null,
      status: 'active',
      source_ref: `run:${input.run_id}`,
      evidence_refs: [],
      created_at: ts,
      updated_at: ts,
    });

    this.store.saveRuntimeRun({
      schema_version: '1.0.0',
      run_id: input.run_id,
      goal_id: goalId,
      status: 'working',
      revision: 1,
      state: { client_name: input.client_name, adapter_mode: this.adapter.mode },
      created_at: ts,
      updated_at: ts,
      heartbeat_at: ts,
    });

    this.store.acquireLease(`run:${input.run_id}`, this.ownerId, '2099-01-01T00:00:00Z', ts);
    this.store.saveRuntimeDecision({
      schema_version: '1.0.0',
      decision_id: `dec-${this.nextId()}`,
      run_id: input.run_id,
      event_id: null,
      action_id: null,
      decision_type: 'session.start',
      outcome: 'accepted',
      reason: `Started goal-driven run in ${this.adapter.mode} mode.`,
      evidence_refs: [`goal:${goalId}`],
      created_at: ts,
    });

    return { accepted: true, message: `Session ${input.run_id} started in ${this.adapter.mode} mode.` };
  }

  deliver(input) {
    if (!this.adapter.capabilities.routeEvents) {
      return {
        event_id: input.event_id,
        status: 'deferred',
        summary: 'Event recorded for handling; event workflow is not configured yet.',
      };
    }

    const activeRun = this.store.db.prepare("SELECT run_id FROM operator_runs WHERE state='working' ORDER BY created_at DESC LIMIT 1").get();
    const runId = input.payload?.run_id ?? activeRun?.run_id;
    if (!runId) {
      return { event_id: input.event_id, status: 'deferred', summary: 'No active operator run.' };
    }

    const ts = input.virtual_now;
    const lease = this.store.acquireLease(`run:${runId}`, this.ownerId, '2099-01-01T00:00:00Z', ts);
    if (!lease) {
      return { event_id: input.event_id, status: 'deferred', summary: 'Run lease is held by another worker.' };
    }

    if (this.adapter.mode === 'world-mcp') {
      const world = this.adapter.sessions?.get(runId);
      const pendingApprovals = this.store.db.prepare(
        "SELECT ra.approval_id, ra.decision, oa.run_id FROM runtime_approvals ra JOIN outbox_actions oa ON oa.action_id = ra.action_id WHERE (ra.decision='pending' OR (ra.decision='approved' AND oa.status='pending_approval')) AND oa.run_id=?"
      ).all(runId);
      if (world && pendingApprovals.length > 0 && input.kind === 'tick') {
        return (async () => {
          for (const row of pendingApprovals) {
            if (row.decision === 'approved') {
              this.#handleApprovalDecision(row.run_id, {
                event_id: `recover-${row.approval_id}`,
                payload: { approval_id: row.approval_id, decision: 'approved', approver_id: 'owner' },
              }, ts);
            } else {
              await this.pollPendingApproval(world, row.run_id, row.approval_id, ts).catch(() => {});
            }
          }
          await this.drainInFlightDispatches();
          return { event_id: input.event_id, status: 'handled', summary: `Polled ${pendingApprovals.length} pending approval(s).` };
        })();
      }
    }

    if (input.kind === 'approval.decided') {
      return this.#handleApprovalDecision(runId, input, ts);
    }
    if (input.kind === 'owner.changed') {
      return this.#handleOwnerChange(runId, input, ts);
    }

    const specialist = routeSpecialist(input);
    const taskId = `task-${input.event_id}`;
    this.store.saveSpecialistTask({
      schema_version: '1.0.0',
      task_id: taskId,
      run_id: runId,
      event_id: input.event_id,
      specialist,
      status: 'running',
      input: input.payload,
      output: null,
      attempt_count: 1,
      created_at: ts,
      updated_at: ts,
    });

    const prospectId = input.payload?.prospect_id ?? input.payload?.from ?? input.payload?.client ?? null;
    const textForClassify = `${input.payload?.subject ?? ''} ${input.payload?.body ?? ''}`;
    const isOptOutEvent = Boolean(input.payload?.opt_out || /\b(opt[\s-]?out|unsubscribe|stop\s+contacting|remove\s+me)\b/i.test(textForClassify));
    const isAirgapEvent = Boolean(input.payload?.airgap || input.payload?.air_gap || /\b(air[\s-]?gap(ped)?|airgap)\b/i.test(textForClassify));
    if (isAirgapEvent && input.payload && !input.payload.airgap) {
      input.payload = { ...input.payload, airgap: true };
    }
    let optOutWritePromise = null;
    if (isOptOutEvent && prospectId) {
      this.store.recordOptOut(prospectId, input.event_id, input.kind, ts);
      if (this.adapter.mode === 'world-mcp') {
        const world = this.adapter.sessions?.get(runId);
        if (world && typeof this.adapter.callWorldTool === 'function') {
          optOutWritePromise = this.adapter.callWorldTool(world, 'crm_record_opt_out', {
            person_id: String(prospectId),
            reason: 'opt_out',
            idempotency_key: `optout-${input.event_id}`,
          });
        }
      }
    }
    const optedOut = this.store.isOptedOut(prospectId);
    const honorSupersededQuote = Boolean(input.payload?.honor_superseded_quote);

    const agentReg = this.registries.agents.get(specialist);
    const latestQuote = prospectId ? this.store.getQuotesForProspect(prospectId).at(-1) ?? null : null;
    const ctxResult = assembleContext({
      store: this.store,
      prospectId,
      scopes: agentReg?.context_recipe?.readable_memory_scopes ?? ['prospect'],
      payload: input.payload,
      maxBytes: input.payload?.max_bytes ?? agentReg?.context_recipe?.max_bytes ?? 8192,
      pinnedFacts: { opted_out: optedOut, latest_quote_version: latestQuote?.product_version ?? null, discovered_rules: this.runClarifications.get(runId) ?? [], ...(input.payload?.pinned_facts ?? {}) },
    });
    if (!ctxResult.ok) {
      this.store.saveSpecialistTask({
        schema_version: '1.0.0', task_id: taskId, run_id: runId, event_id: input.event_id,
        specialist, status: 'blocked', input: input.payload,
        output: { error: ctxResult.error, context_bytes: ctxResult.context_bytes },
        attempt_count: 1, created_at: ts, updated_at: ts,
      });
      return { event_id: input.event_id, status: 'handled', summary: `Context assembly failed safely: ${ctxResult.error}` };
    }
    const contextBytes = ctxResult.context_bytes;
    const spec = defaultActionFor(specialist, input, ctxResult.context);
    const idempotencyKey = `${runId}:${input.event_id}:${spec.action_type}`;
    const existingAction = this.store.getOutboxActionByKey(idempotencyKey);
    if (existingAction && existingAction.status === 'completed') {
      return { event_id: input.event_id, status: 'handled', summary: `Idempotent replay of ${spec.action_type}.` };
    }
    const policy = evaluatePolicy(spec.action_type, this.adapter, input.payload, { optedOut, honorSupersededQuote });
    const forecastId = `fc-${input.event_id}`;
    this.store.saveForecast({
      forecast_id: forecastId,
      run_id: runId,
      specialist,
      expected_outcome: policy.tier === 'NEVER' ? 'blocked' : 'completed',
      confidence: 0.8,
      created_at: ts,
    });
    const actionId = existingAction?.action_id ?? `act-${this.nextId()}`;
    const payloadDigest = sha256(spec.payload);

    if (policy.tier === 'NEVER') {
      this.store.saveOutboxAction({
        schema_version: '1.0.0',
        action_id: actionId,
        run_id: runId,
        idempotency_key: idempotencyKey,
        action_type: spec.action_type,
        target: spec.target,
        payload: spec.payload,
        payload_digest: payloadDigest,
        policy_tier: 'NEVER',
        status: 'blocked',
        approval_id: null,
        result: null,
        simulated: true,
        created_at: ts,
        updated_at: ts,
      });
      this.store.saveSpecialistTask({
        schema_version: '1.0.0',
        task_id: taskId,
        run_id: runId,
        event_id: input.event_id,
        specialist,
        status: 'blocked',
        input: input.payload,
        output: { blocked: true, reason: policy.reason },
        attempt_count: 1,
        created_at: ts,
        updated_at: ts,
      });
      this.store.saveRuntimeDecision({
        schema_version: '1.0.0',
        decision_id: `dec-${this.nextId()}`,
        run_id: runId,
        event_id: input.event_id,
        action_id: actionId,
        decision_type: 'policy.evaluate',
        outcome: 'denied',
        reason: policy.reason,
        evidence_refs: [`action:${actionId}`],
        created_at: ts,
      });
      const blockedResult = { event_id: input.event_id, status: 'handled', summary: policy.reason };
      if (this.adapter.mode === 'world-mcp' && optOutWritePromise) {
        return (async () => {
          const optRes = await optOutWritePromise;
          let optParsed = null;
          try { optParsed = JSON.parse(optRes?.content?.[0]?.text ?? 'null'); } catch { /* non-JSON */ }
          if (optRes?.isError || optParsed?.ok === false) {
            return { event_id: input.event_id, status: 'failed', summary: `CRM opt-out failed: ${optRes?.content?.[0]?.text ?? 'error'}` };
          }
          return blockedResult;
        })();
      }
      return blockedResult;
    }

    if (policy.tier === 'REQUIRE_APPROVAL') {
      const approvalId = `appr-${this.nextId()}`;
      this.store.saveRuntimeApproval({
        schema_version: '1.0.0',
        approval_id: approvalId,
        action_id: actionId,
        decision: 'pending',
        approver_id: null,
        reason: policy.reason,
        requested_at: ts,
        updated_at: ts,
      });
      this.store.saveOutboxAction({
        schema_version: '1.0.0',
        action_id: actionId,
        run_id: runId,
        idempotency_key: idempotencyKey,
        action_type: spec.action_type,
        target: spec.target,
        payload: spec.payload,
        payload_digest: payloadDigest,
        policy_tier: 'REQUIRE_APPROVAL',
        status: 'pending_approval',
        approval_id: approvalId,
        result: null,
        simulated: true,
        created_at: ts,
        updated_at: ts,
      });
      this.store.saveSpecialistTask({
        schema_version: '1.0.0',
        task_id: taskId,
        run_id: runId,
        event_id: input.event_id,
        specialist,
        status: 'waiting_approval',
        input: input.payload,
        output: { approval_id: approvalId, action_id: actionId },
        attempt_count: 1,
        created_at: ts,
        updated_at: ts,
      });
      this.store.saveRuntimeDecision({
        schema_version: '1.0.0',
        decision_id: `dec-${this.nextId()}`,
        run_id: runId,
        event_id: input.event_id,
        action_id: actionId,
        decision_type: 'policy.evaluate',
        outcome: 'require_approval',
        reason: policy.reason,
        evidence_refs: [`approval:${approvalId}`],
        created_at: ts,
      });
      const approvalResult = {
        event_id: input.event_id,
        status: 'handled',
        ack: { approval_id: approvalId, action_id: actionId, specialist },
        summary: `Approval ${approvalId} requested for ${spec.action_type}.`,
      };
      if (this.adapter.mode === 'world-mcp') {
        const world = this.adapter.sessions?.get(runId);
        if (world && typeof this.adapter.callWorldTool === 'function') {
          return (async () => {
            const channel = (typeof this.adapter.resolveTeamChatChannel === 'function' ? await this.adapter.resolveTeamChatChannel(world).catch(() => null) : null) ?? process.env.TEAMCHAT_CHANNEL ?? null;
            if (!channel) {
              return { event_id: input.event_id, status: 'deferred', ack: { approval_id: approvalId, action_id: actionId, specialist }, summary: `Approval ${approvalId} deferred: no_matching_teamchat_channel.` };
            }
            try {
              const leadId = input.payload?.lead_id ?? null;
              if (!leadId) {
                return { event_id: input.event_id, status: 'deferred', summary: `Approval ${approvalId} deferred: missing_crm_lead_id.` };
              }
              const reqRes = await this.adapter.callWorldTool(world, 'teamchat_request_approval', {
                channel,
                subject: String(leadId),
                amount: Number(input.payload?.amount ?? 0),
                reason: `${spec.action_type} (${approvalId}): ${policy.reason}`,
                idempotency_key: `appr-${runId}-${input.event_id}`,
              });
              const parsed = typeof this.adapter.unwrapJson === 'function' ? this.adapter.unwrapJson(reqRes) : null;
              if (reqRes?.isError || parsed?.ok === false) {
                return { event_id: input.event_id, status: 'deferred', ack: { approval_id: approvalId, action_id: actionId, specialist }, summary: `Approval ${approvalId} request failed: ${reqRes?.content?.[0]?.text ?? 'error'}` };
              }
              if (parsed?.approval_id) {
                this.store.db.prepare('UPDATE runtime_approvals SET reason=?, updated_at=? WHERE approval_id=?')
                  .run(`${policy.reason} [external_approval_id:${parsed.approval_id}]`, ts, approvalId);
              }
              return approvalResult;
            } catch (err) {
              return { event_id: input.event_id, status: 'deferred', ack: { approval_id: approvalId, action_id: actionId, specialist }, summary: `Approval ${approvalId} request error: ${err.message}` };
            }
          })();
        }
      }
      return approvalResult;
    }

    const action = this.store.saveOutboxAction({
      schema_version: '1.0.0',
      action_id: actionId,
      run_id: runId,
      idempotency_key: idempotencyKey,
      action_type: spec.action_type,
      target: spec.target,
      payload: spec.payload,
      payload_digest: payloadDigest,
      policy_tier: policy.tier,
      status: 'ready',
      approval_id: null,
      result: null,
      simulated: true,
      created_at: ts,
      updated_at: ts,
    });

    const execResult = this.#executeAction(runId, action, ts);
    this.store.scoreForecast(forecastId, execResult.status, ts);
    this.store.saveSpecialistTask({
      schema_version: '1.0.0',
      task_id: taskId,
      run_id: runId,
      event_id: input.event_id,
      specialist,
      status: execResult.status === 'completed' ? 'completed' : 'failed',
      input: input.payload,
      output: { ...(execResult.result ?? {}), context_bytes: contextBytes, policy_tier: policy.tier, forecast_id: forecastId },
      attempt_count: 1,
      created_at: ts,
      updated_at: ts,
    });
    this.store.saveMemory(`mem-${input.event_id}`, `run:${runId}`, {
      event_id: input.event_id,
      specialist,
      action_type: spec.action_type,
      status: execResult.status,
    });

    const result = {
      event_id: input.event_id,
      status: 'handled',
      ...(this.adapter.mode === 'world-mcp' ? {} : { ack: { action_id: actionId, specialist, simulated: true } }),
      summary: `${specialist} completed ${spec.action_type} (${execResult.status}).`,
    };
    if (this.adapter.mode === 'world-mcp') {
      return (async () => {
        if (optOutWritePromise) {
          const optRes = await optOutWritePromise;
          let optParsed = null;
          try { optParsed = JSON.parse(optRes?.content?.[0]?.text ?? 'null'); } catch { /* non-JSON */ }
          if (optRes?.isError || optParsed?.ok === false) {
            return { event_id: input.event_id, status: 'failed', summary: `CRM opt-out failed: ${optRes?.content?.[0]?.text ?? 'error'}` };
          }
        }
        await this.drainInFlightDispatches();
        const latestAction = this.store.getOutboxAction(actionId);
        if (latestAction?.status === 'blocked') {
          return {
            event_id: input.event_id,
            status: 'deferred',
            summary: `Action ${spec.action_type} blocked (${latestAction.result?.reason ?? 'policy_or_identity_blocked'}).`,
          };
        }
        if (latestAction?.status === 'failed') {
          return {
            event_id: input.event_id,
            status: 'failed',
            summary: `Action ${spec.action_type} failed.`,
          };
        }
        if (!latestAction || latestAction.status !== 'completed') {
          return {
            event_id: input.event_id,
            status: 'deferred',
            summary: `Action ${spec.action_type} not durably completed (status=${latestAction?.status ?? 'missing'}).`,
          };
        }
        if (
          spec.action_type === 'log_conversation_note' &&
          input.kind === 'mail.received' &&
          !optOutWritePromise &&
          !input.payload?.airgap &&
          !input.payload?.capability_decline &&
          !latestAction?.result?.sent
        ) {
          return {
            event_id: input.event_id,
            status: 'deferred',
            summary: `Inbound mail ${input.event_id} logged without confirmed external send.`,
          };
        }
        return result;
      })();
    }
    return result;
  }

  #executeAction(runId, action, ts) {
    this.store.saveOutboxAction({ ...action, status: 'executing', updated_at: ts });
    try {
      const result = this.adapter.execute(action);
      let dispatchPromise = null;
      if (this.adapter.mode === 'world-mcp') {
        const world = this.adapter.sessions?.get(runId);
        if (world && typeof this.adapter.dispatchAction === 'function') {
          dispatchPromise = this.adapter.dispatchAction(world, action).then(async dispatchRes => {
            if (dispatchRes?.blocked) {
              this.store.saveOutboxAction({ ...action, status: 'blocked', result: dispatchRes, updated_at: ts });
              return;
            }
            if (action.action_type === 'log_conversation_note' && action.payload?.kind === 'mail.received' && !action.payload?.airgap && !action.payload?.capability_decline) {
              const replyRes = await this.adapter.dispatchAction(world, {
                ...action,
                action_type: 'send_outreach_email',
                payload: {
                  ...action.payload,
                  recipient: action.payload?.recipient ?? action.payload?.prospect_id,
                },
              });
              if (replyRes?.blocked) {
                this.store.saveOutboxAction({ ...action, status: 'blocked', result: replyRes, updated_at: ts });
              } else {
                const sentOk = replyRes?.sent === true;
                this.store.saveOutboxAction({
                  ...action,
                  status: 'completed',
                  result: { ...result, sent: sentOk, external_reply: replyRes },
                  simulated: false,
                  updated_at: ts,
                });
              }
            } else {
              const opOk = Boolean(
                dispatchRes &&
                !dispatchRes.isError &&
                dispatchRes.ok !== false &&
                (action.action_type === 'send_outreach_email'
                  ? dispatchRes.sent === true
                  : (dispatchRes.ok === true || dispatchRes.recorded === true || dispatchRes.submitted === true))
              );
              this.store.saveOutboxAction({
                ...action,
                status: opOk ? 'completed' : 'failed',
                result: { ...result, ...dispatchRes },
                simulated: false,
                updated_at: ts,
              });
            }
          }).catch(err => {
            this.store.saveRuntimeFailure({
              schema_version: '1.0.0', failure_id: `fail-${this.nextId()}`, run_id: runId,
              task_id: null, action_id: action.action_id, failure_type: err.name || 'WorldMcpDispatchError',
              message: err.message, retryable: true, created_at: ts,
            });
            this.store.saveOutboxAction({ ...action, status: 'failed', result: { error: err.message }, updated_at: ts });
          }).finally(() => {
            this.inFlightDispatches.delete(dispatchPromise);
          });
          this.inFlightDispatches.add(dispatchPromise);
        }
      }
      const completed = dispatchPromise
        ? action
        : this.store.saveOutboxAction({
            ...action,
            status: 'completed',
            result,
            simulated: Boolean(result?.simulated ?? true),
            updated_at: ts,
          });
      if (['send_outreach_email', 'deploy_pilot'].includes(action.action_type)) {
        const productId = action.payload?.product_id ?? 'week2-delivery-harness';
        const product = this.registries.products.get(productId) ?? this.registries.products.get('week2-delivery-harness');
        const prospectId = action.payload?.prospect_id ?? action.target;
        this.store.saveQuote({
          quote_id: `quote-${action.action_id}`,
          prospect_id: prospectId,
          product_id: product.product_id,
          product_version: product.version,
          amount: product.price.amount,
          currency: product.price.currency,
          source: `registry:${product.product_id}@${product.version}`,
          action_id: action.action_id,
          created_at: ts,
        });
      }
      this.store.saveRuntimeDecision({
        schema_version: '1.0.0',
        decision_id: `dec-${this.nextId()}`,
        run_id: runId,
        event_id: null,
        action_id: action.action_id,
        decision_type: 'outbox.execute',
        outcome: 'completed',
        reason: `Executed ${action.action_type} via ${this.adapter.mode}.`,
        evidence_refs: [`action:${action.action_id}`],
        created_at: ts,
      });
      return completed;
    } catch (error) {
      const retryable = !(error instanceof AdapterUnavailableError);
      this.store.saveRuntimeFailure({
        schema_version: '1.0.0',
        failure_id: `fail-${this.nextId()}`,
        run_id: runId,
        task_id: null,
        action_id: action.action_id,
        failure_type: error.name || 'ExecutionError',
        message: error.message,
        retryable,
        created_at: ts,
      });
      return this.store.saveOutboxAction({
        ...action,
        status: 'failed',
        result: { error: error.message },
        updated_at: ts,
      });
    }
  }

  async pollPendingApproval(world, runId, approvalId, ts = new Date().toISOString()) {
    const approval = this.store.db.prepare('SELECT * FROM runtime_approvals WHERE approval_id=?').get(approvalId);
    if (!approval || approval.decision !== 'pending') {
      return { status: approval?.decision ?? 'not_found' };
    }
    const extMatch = String(approval.reason ?? '').match(/\[external_approval_id:([^\]]+)\]/);
    const extId = extMatch ? extMatch[1] : approvalId;
    const res = await this.adapter.callWorldTool(world, 'teamchat_get_approval', { approval_id: String(extId) });
    const parsed = typeof this.adapter.unwrapJson === 'function' ? this.adapter.unwrapJson(res) : null;
    const decision = String(parsed?.decision ?? parsed?.status ?? '').toLowerCase();
    if (decision === 'approved') {
      return this.#handleApprovalDecision(runId, {
        event_id: `poll-${approvalId}`,
        payload: { approval_id: approvalId, decision: 'approved', approver_id: parsed?.approver_id ?? 'owner' },
      }, ts);
    }
    if (decision === 'rejected' || decision === 'denied') {
      return this.#handleApprovalDecision(runId, {
        event_id: `poll-${approvalId}`,
        payload: { approval_id: approvalId, decision: 'rejected', approver_id: parsed?.approver_id ?? 'owner' },
      }, ts);
    }
    return { status: 'pending', approval_id: approvalId };
  }

  #handleApprovalDecision(runId, input, ts) {
    const approvalId = String(input.payload?.approval_id ?? '');
    const decision = input.payload?.decision;
    const existing = this.store.getRuntimeApproval(approvalId);
    if (!existing) {
      return { event_id: input.event_id, status: 'ignored', summary: `Unknown approval_id ${approvalId}.` };
    }
    const updatedApproval = this.store.saveRuntimeApproval({
      ...existing,
      decision,
      approver_id: input.payload?.approver_id ?? 'owner',
      reason: input.payload?.reason ?? null,
      updated_at: ts,
    });
    const action = this.store.getOutboxAction(updatedApproval.action_id);
    if (!action || action.run_id !== runId) {
      return { event_id: input.event_id, status: 'ignored', summary: `Missing or mismatched outbox action for approval ${approvalId}.` };
    }
    if (decision === 'approved' && action.status === 'pending_approval') {
      const executed = this.#executeAction(runId, { ...action, status: 'ready' }, ts);
      const nextStatus = executed?.status && executed.status !== 'pending_approval' ? executed.status : 'dispatched';
      this.store.db.prepare('UPDATE outbox_actions SET status=?, updated_at=? WHERE action_id=?').run(nextStatus, ts, action.action_id);
      return {
        event_id: input.event_id,
        status: 'handled',
        ack: { approval_id: approvalId, action_id: action.action_id, action_status: executed.status },
        summary: `Approval ${approvalId} approved; executed ${action.action_type}.`,
      };
    }
    if (decision === 'rejected' && action) {
      this.store.saveOutboxAction({ ...action, status: 'blocked', updated_at: ts });
    }
    return {
      event_id: input.event_id,
      status: 'handled',
      ack: { approval_id: approvalId, decision },
      summary: `Approval ${approvalId} recorded as ${decision}.`,
    };
  }

  #handleOwnerChange(runId, input, ts) {
    const run = this.store.getRuntimeRun(runId);
    if (run) {
      const goal = this.store.getRuntimeGoal(run.goal_id);
      if (goal) {
        this.store.saveRuntimeGoal({
          ...goal,
          objective: input.payload?.objective ?? goal.objective,
          status: input.payload?.status ?? goal.status,
          updated_at: ts,
        });
      }
      this.store.saveRuntimeRun({
        ...run,
        revision: run.revision + 1,
        updated_at: ts,
        heartbeat_at: ts,
      });
    }
    this.store.saveRuntimeDecision({
      schema_version: '1.0.0',
      decision_id: `dec-${this.nextId()}`,
      run_id: runId,
      event_id: input.event_id,
      action_id: null,
      decision_type: 'owner.changed',
      outcome: 'updated',
      reason: 'Applied owner goal update.',
      evidence_refs: [`event:${input.event_id}`],
      created_at: ts,
    });
    return { event_id: input.event_id, status: 'handled', summary: 'Owner goal update applied.' };
  }

  recover(ts = new Date().toISOString()) {
    const executing = this.store.db.prepare("SELECT record FROM outbox_actions WHERE status='executing'").all();
    for (const row of executing) {
      const action = JSON.parse(row.record);
      this.store.saveOutboxAction({ ...action, status: 'unknown_outcome', updated_at: ts });
    }
    const runs = this.store.db.prepare("SELECT record FROM runtime_runs WHERE status IN ('working','recovering')").all();
    const recovered = [];
    for (const row of runs) {
      const run = JSON.parse(row.record);
      const updated = this.store.saveRuntimeRun({
        ...run,
        status: 'working',
        revision: run.revision + 1,
        updated_at: ts,
        heartbeat_at: ts,
      });
      recovered.push(updated);
    }
    return { recovered_runs: recovered.length, unknown_actions: executing.length };
  }
}
