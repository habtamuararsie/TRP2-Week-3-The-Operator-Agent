import { createHash } from 'node:crypto';
import { createAdapter } from './adapters.mjs';
import { OperatorRuntime } from './operator-runtime.mjs';

const CONTRACT = Object.freeze({
  contract: 'operator', contract_version: '1',
  name: process.env.OPERATOR_NAME ?? 'TRP2 Week 3 Operator',
  version: process.env.OPERATOR_VERSION ?? '0.1.0',
  capabilities: ['describe', 'start_session', 'deliver', 'status', 'stop'],
});

export class OperatorContract {
  constructor({ store, adapterMode = process.env.OPERATOR_ADAPTER_MODE ?? 'unconfigured', adapter = createAdapter(adapterMode), idGenerator }) {
    this.store = store;
    this.adapter = adapter;
    this.runtime = new OperatorRuntime({ store, adapter, idGenerator });
    this.inFlightDeliveries = new Map();
  }

  describe() { return structuredClone(CONTRACT); }

  startSession(input) {
    const prior = this.store.operatorRun(input.run_id);
    if (prior) return prior.response;
    if (this.store.emergencyStopped()) {
      return this.store.startOperatorRun(input.run_id, { accepted: false, message: 'Operator is in emergency shutdown.' });
    }
    const response = this.runtime.startSession(input);
    return this.store.startOperatorRun(input.run_id, response);
  }

  deliver(input) {
    const activeRun = this.store.db.prepare("SELECT run_id FROM operator_runs WHERE state='working' ORDER BY created_at DESC LIMIT 1").get();
    if (input.payload?.run_id && activeRun?.run_id && input.payload.run_id !== activeRun.run_id) {
      throw new Error(`deliver run_id ${input.payload.run_id} conflicts with active run ${activeRun.run_id}`);
    }
    const runId = input.payload?.run_id ?? activeRun?.run_id ?? (this.adapter.mode === 'world-mcp' ? null : 'global');
    if (!runId) {
      if (this.store.operatorStopped()) {
        return { event_id: input.event_id, status: 'ignored', summary: 'Operator is stopped; no world action was attempted.' };
      }
      return { event_id: input.event_id, status: 'deferred', summary: 'No active operator run.' };
    }
    const key = `${runId}:${input.event_id}`;
    const prior = this.store.getOperatorEvent(runId, input.event_id);
    if (prior) return prior;
    if (this.inFlightDeliveries.has(key)) return this.inFlightDeliveries.get(key);
    const finalize = response => {
      if (response.event_id !== input.event_id) throw new Error('deliver handler returned a mismatched event_id');
      if (response.summary && response.summary.length > 2000) throw new Error('deliver summary exceeds 2000 characters');
      return this.store.recordOperatorEvent(input.event_id, response, runId);
    };
    if (this.store.operatorStopped()) {
      return finalize({ event_id: input.event_id, status: 'ignored', summary: 'Operator is stopped; no world action was attempted.' });
    }
    try {
      const out = this.runtime.deliver(input);
      if (out && typeof out.then === 'function') {
        const budgetMs = Number.isFinite(this.deliverTimeoutMs) && this.deliverTimeoutMs > 0 ? this.deliverTimeoutMs : 85000;
        let budgetTimer;
        const boundedOut = Promise.race([
          out,
          new Promise((_, reject) => {
            budgetTimer = setTimeout(() => reject(new Error(`Delivery exceeded ${budgetMs}ms execution budget; deferred safely.`)), budgetMs);
          }),
        ]).finally(() => {
          if (budgetTimer) clearTimeout(budgetTimer);
        });
        const promise = boundedOut
          .then(finalize)
          .catch(err => {
            const safeMsg = String(err?.message ?? err).replace(/(Bearer\s+|token=|secret=|password=|authorization:\s*)\S+/gi, '$1[REDACTED]');
            console.error(`[contract] deliver failed for ${input.event_id}:`, safeMsg);
            return finalize({ event_id: input.event_id, status: 'deferred', summary: safeMsg.slice(0, 300) });
          })
          .finally(() => {
            this.inFlightDeliveries.delete(key);
          });
        this.inFlightDeliveries.set(key, promise);
        return promise;
      }
      return finalize(out);
    } catch (err) {
      console.error(`[contract] deliver failed for ${input.event_id}:`, err?.message ?? err);
      return finalize({ event_id: input.event_id, status: 'deferred', summary: String(err?.message ?? err).slice(0, 300) });
    }
  }

  status() { return { state: this.store.operatorStatus(), in_flight: [] }; }

  stop(input) {
    const openActions = this.store.db.prepare("SELECT COUNT(*) AS n FROM actions WHERE status IN ('started','unknown_outcome')").get().n
      + this.store.db.prepare("SELECT COUNT(*) AS n FROM outbox_actions WHERE status IN ('executing','unknown_outcome')").get().n;
    return this.store.stopOperator(input.stop_id, { stopped: true, open_actions: openActions });
  }

  acceptSignedRequest(webhookId, rawBody) {
    const digest = createHash('sha256').update(rawBody).digest('hex');
    return this.store.acceptWebhook(webhookId, digest);
  }
}
