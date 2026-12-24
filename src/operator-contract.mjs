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
  }

  describe() { return structuredClone(CONTRACT); }

  startSession(input) {
    const prior = this.store.operatorRun(input.run_id);
    if (prior) return prior.response;
    if (this.store.operatorStopped()) {
      return this.store.startOperatorRun(input.run_id, { accepted: false, message: 'Operator is stopped.' });
    }
    const response = this.runtime.startSession(input);
    return this.store.startOperatorRun(input.run_id, response);
  }

  deliver(input) {
    const prior = this.store.db.prepare('SELECT response FROM operator_events WHERE event_id=?').get(input.event_id);
    if (prior) return JSON.parse(prior.response);
    const response = this.store.operatorStopped()
      ? { event_id: input.event_id, status: 'ignored', summary: 'Operator is stopped; no world action was attempted.' }
      : this.runtime.deliver(input);
    if (response.event_id !== input.event_id) throw new Error('deliver handler returned a mismatched event_id');
    if (response.summary && response.summary.length > 2000) throw new Error('deliver summary exceeds 2000 characters');
    return this.store.recordOperatorEvent(input.event_id, response);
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
