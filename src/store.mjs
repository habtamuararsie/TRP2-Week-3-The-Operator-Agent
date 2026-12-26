import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { validateRecord } from './records.mjs';

const now = () => new Date().toISOString();
const json = value => JSON.stringify(value);
const parse = value => JSON.parse(value);

// Local development adapter only. It is replaceable and is not a production approval.
export class SqliteStore {
  constructor(path = ':memory:') {
    this.path = path;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode=WAL;');
    this.migrate();
  }

  migrate() {
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);');
    const migrations = [
      `CREATE TABLE IF NOT EXISTS events(
        event_id TEXT PRIMARY KEY, event_type TEXT NOT NULL, source TEXT NOT NULL,
        occurred_at TEXT NOT NULL, received_at TEXT NOT NULL, entity_refs TEXT NOT NULL,
        payload_ref TEXT, payload TEXT, dedupe_key TEXT NOT NULL, trust_class TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('received','claimed','processed','blocked','rejected')),
        run_id TEXT, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS event_deliveries(
        message_id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(event_id), received_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS runs(
        run_id TEXT PRIMARY KEY, event_id TEXT NOT NULL UNIQUE REFERENCES events(event_id),
        status TEXT NOT NULL, revision INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS tasks(
        task_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(run_id), status TEXT NOT NULL,
        record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS checkpoints(
        run_id TEXT NOT NULL REFERENCES runs(run_id), sequence INTEGER NOT NULL, record TEXT NOT NULL,
        PRIMARY KEY(run_id, sequence));
       CREATE TABLE IF NOT EXISTS actions(
        action_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(run_id), idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK(status IN ('started','completed','failed','unknown_outcome')),
        delivery_observation TEXT NOT NULL CHECK(delivery_observation IN ('not_observed','accepted','processing','completed','failed','unknown')),
        reconciliation_outcome TEXT NOT NULL CHECK(reconciliation_outcome IN ('unreconciled','performed','not_performed','unknown')),
        payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS memories(
        memory_id TEXT PRIMARY KEY, scope TEXT NOT NULL, data TEXT NOT NULL,
        access_suppressed INTEGER NOT NULL DEFAULT 0, tombstoned_at TEXT);`,
      `CREATE TABLE IF NOT EXISTS operator_runs(
        run_id TEXT PRIMARY KEY, response TEXT NOT NULL, state TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS operator_events(
        event_id TEXT PRIMARY KEY, response TEXT NOT NULL, created_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS operator_stops(
        stop_id TEXT PRIMARY KEY, response TEXT NOT NULL, created_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS operator_webhooks(
        webhook_id TEXT PRIMARY KEY, body_sha256 TEXT NOT NULL, first_seen_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS operator_control(
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), stopped INTEGER NOT NULL,
        stop_id TEXT, updated_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS world_sessions(
        run_id TEXT PRIMARY KEY, world_json TEXT NOT NULL, status TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL);`,
      `CREATE TABLE IF NOT EXISTS runtime_goals(
        goal_id TEXT PRIMARY KEY, status TEXT NOT NULL, updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS runtime_runs(
        run_id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, status TEXT NOT NULL, revision INTEGER NOT NULL,
        updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS specialist_tasks(
        task_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, event_id TEXT NOT NULL, specialist TEXT NOT NULL,
        status TEXT NOT NULL, updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS runtime_decisions(
        decision_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, created_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS runtime_approvals(
        approval_id TEXT PRIMARY KEY, action_id TEXT NOT NULL, decision TEXT NOT NULL,
        updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS outbox_actions(
        action_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL, updated_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS runtime_failures(
        failure_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, created_at TEXT NOT NULL, record TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS runtime_leases(
        resource_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, lease_until TEXT NOT NULL,
        revision INTEGER NOT NULL, record TEXT NOT NULL);`,
      `CREATE TABLE IF NOT EXISTS runtime_forecasts(
        forecast_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, specialist TEXT NOT NULL,
        expected_outcome TEXT NOT NULL, confidence REAL NOT NULL, actual_outcome TEXT,
        brier_score REAL, created_at TEXT NOT NULL, scored_at TEXT);`,
      `CREATE TABLE IF NOT EXISTS prospect_opt_outs(
        prospect_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, source TEXT NOT NULL, opted_out_at TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS quote_history(
        quote_id TEXT PRIMARY KEY, prospect_id TEXT NOT NULL, product_id TEXT NOT NULL,
        product_version TEXT NOT NULL, amount REAL NOT NULL, currency TEXT NOT NULL,
        source TEXT NOT NULL, action_id TEXT, created_at TEXT NOT NULL);`,
      `ALTER TABLE operator_control ADD COLUMN emergency_stopped INTEGER NOT NULL DEFAULT 0;`,
      `CREATE TABLE IF NOT EXISTS operator_events_v7(
        run_id TEXT NOT NULL, event_id TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY(run_id, event_id));
       INSERT OR IGNORE INTO operator_events_v7(run_id, event_id, response, created_at)
        SELECT 'legacy', event_id, response, created_at FROM operator_events;
       DROP TABLE operator_events;
       ALTER TABLE operator_events_v7 RENAME TO operator_events;`
    ];
    for (let i = 0; i < migrations.length; i++) {
      const version = i + 1;
      if (this.db.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get(version)) continue;
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(migrations[i]);
        this.db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)').run(version, now());
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    }
  }

  startOperatorRun(runId, response) {
    const time = now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prior = this.db.prepare('SELECT response FROM operator_runs WHERE run_id=?').get(runId);
      if (prior) { this.db.exec('COMMIT'); return parse(prior.response); }
      const active = this.db.prepare("SELECT run_id, updated_at FROM operator_runs WHERE state='working' LIMIT 1").get();
      const isFreshActive = active && (Date.now() - Date.parse(active.updated_at)) < 60000;
      const result = isFreshActive
        ? { accepted: false, message: 'Another operator run is already open.' }
        : response;
      if (this.emergencyStopped()) {
        this.db.exec('COMMIT');
        return { accepted: false, message: 'Operator is in emergency shutdown.' };
      }
      if (!isFreshActive && active) {
        this.db.prepare("UPDATE operator_runs SET state='idle', updated_at=? WHERE state='working' AND run_id != ?").run(time, runId);
      }
      if (result.accepted) {
        this.db.prepare('INSERT INTO operator_runs(run_id,response,state,created_at,updated_at) VALUES(?,?,?,?,?)').run(runId,json(result),'working',time,time);
        this.db.prepare('INSERT INTO operator_control(singleton,stopped,stop_id,updated_at) VALUES(1,0,NULL,?) ON CONFLICT(singleton) DO UPDATE SET stopped=0,stop_id=NULL,updated_at=excluded.updated_at').run(time);
      } else {
        this.db.prepare('INSERT INTO operator_runs(run_id,response,state,created_at,updated_at) VALUES(?,?,?,?,?)').run(runId,json(result),'idle',time,time);
      }
      this.db.exec('COMMIT');
      return result;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  operatorRun(runId) {
    const row = this.db.prepare('SELECT response,state FROM operator_runs WHERE run_id=?').get(runId);
    return row ? { response: parse(row.response), state: row.state } : null;
  }

  saveWorldSession(runId, world, status = 'active') {
    if (!runId || !world?.mcp_url || !world?.operator_token) return;
    const t = now();
    this.db.prepare(
      'INSERT INTO world_sessions(run_id,world_json,status,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(run_id) DO UPDATE SET world_json=excluded.world_json,status=excluded.status,updated_at=excluded.updated_at'
    ).run(runId, json(world), status, t, t);
  }

  getWorldSession(runId) {
    const row = this.db.prepare("SELECT world_json FROM world_sessions WHERE run_id=? AND status='active'").get(runId);
    return row ? parse(row.world_json) : null;
  }

  listActiveWorldSessions() {
    return this.db.prepare("SELECT run_id, world_json FROM world_sessions WHERE status='active'").all().map(r => ({ run_id: r.run_id, world: parse(r.world_json) }));
  }

  closeWorldSession(runId) {
    if (!runId) return;
    this.db.prepare("UPDATE world_sessions SET status='closed', updated_at=? WHERE run_id=?").run(now(), runId);
  }

  abandonOperatorRun(runId, reason = 'owner_authorized_stale_recovery') {
    const time = now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT run_id, state FROM operator_runs WHERE run_id=?').get(runId);
      if (!row) {
        this.db.exec('COMMIT');
        return { abandoned: false, run_id: runId, reason: 'not_found' };
      }
      if (row.state !== 'working') {
        this.db.exec('COMMIT');
        return { abandoned: false, run_id: runId, reason: 'not_working', state: row.state };
      }
      const auditEventId = `abandon-${runId}-${time}`;
      const auditPayload = {
        event_id: auditEventId,
        status: 'abandoned',
        run_id: runId,
        previous_state: 'working',
        state: 'abandoned',
        reason,
        abandoned_at: time,
      };
      this.db.prepare("UPDATE operator_runs SET state='abandoned', updated_at=? WHERE run_id=? AND state='working'").run(time, runId);
      this.db.prepare('INSERT INTO operator_events(run_id,event_id,response,created_at) VALUES(?,?,?,?)').run(runId, auditEventId, json(auditPayload), time);
      this.db.exec('COMMIT');
      return { abandoned: true, run_id: runId, previous_state: 'working', state: 'abandoned', reason, abandoned_at: time, audit_event_id: auditEventId };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getOperatorEvent(runId, eventId) {
    const row = this.db.prepare('SELECT response FROM operator_events WHERE run_id=? AND event_id=?').get(runId, eventId);
    return row ? JSON.parse(row.response) : null;
  }

  recordOperatorEvent(eventId, response, runId = 'global') {
    const time = now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prior = this.db.prepare('SELECT response FROM operator_events WHERE run_id=? AND event_id=?').get(runId, eventId);
      if (prior) { this.db.exec('COMMIT'); return parse(prior.response); }
      this.db.prepare('INSERT INTO operator_events(run_id,event_id,response,created_at) VALUES(?,?,?,?)').run(runId, eventId, json(response), time);
      this.db.exec('COMMIT');
      return response;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  stopOperator(stopId, response) {
    const time = now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prior = this.db.prepare('SELECT response FROM operator_stops WHERE stop_id=?').get(stopId);
      if (prior) { this.db.exec('COMMIT'); return parse(prior.response); }
      this.db.prepare('INSERT INTO operator_stops(stop_id,response,created_at) VALUES(?,?,?)').run(stopId,json(response),time);
      this.db.prepare(`INSERT INTO operator_control(singleton,stopped,stop_id,updated_at) VALUES(1,1,?,?)
        ON CONFLICT(singleton) DO UPDATE SET stopped=1,stop_id=excluded.stop_id,updated_at=excluded.updated_at`).run(stopId,time);
      this.db.prepare("UPDATE operator_runs SET state='stopped',updated_at=? WHERE state='working'").run(time);
      this.db.exec('COMMIT');
      return response;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  operatorStopped() { return Boolean(this.db.prepare('SELECT stopped FROM operator_control WHERE singleton=1').get()?.stopped); }

  acceptWebhook(webhookId, bodySha256) {
    const row = this.db.prepare('SELECT body_sha256 FROM operator_webhooks WHERE webhook_id=?').get(webhookId);
    if (row) {
      if (row.body_sha256 !== bodySha256) throw new Error('webhook-id was reused with a different body');
      return false;
    }
    this.db.prepare('INSERT INTO operator_webhooks(webhook_id,body_sha256,first_seen_at) VALUES(?,?,?)').run(webhookId,bodySha256,now());
    return true;
  }

  operatorStatus() {
    if (this.operatorStopped()) return 'stopped';
    return this.db.prepare("SELECT 1 FROM operator_runs WHERE state='working' LIMIT 1").get() ? 'working' : 'idle';
  }

  acceptEvent({ event, message_id }) {
    validateRecord('eventRecord', event);
    if (typeof message_id !== 'string' || !message_id.trim()) throw new TypeError('message_id is required');
    const existingDelivery = this.db.prepare('SELECT event_id FROM event_deliveries WHERE message_id=?').get(message_id);
    if (existingDelivery) {
      if (existingDelivery.event_id !== event.event_id) throw new Error('message_id is already bound to a different event_id');
      return { event_id: event.event_id, message_id, duplicate: true };
    }
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existingEvent = this.db.prepare('SELECT event_id FROM events WHERE event_id=?').get(event.event_id);
      if (!existingEvent) {
        this.db.prepare(`INSERT INTO events(event_id,event_type,source,occurred_at,received_at,entity_refs,payload_ref,payload,dedupe_key,trust_class,status,run_id,record)
          VALUES(?,?,?,?,?,?,?,?,?,?,'received',NULL,?)`).run(
          event.event_id, event.event_type, event.source, event.occurred_at, event.received_at,
          json(event.entity_refs), event.payload_ref ?? null, event.payload ? json(event.payload) : null,
          event.dedupe_key, event.trust_class, json(event));
      }
      this.db.prepare('INSERT INTO event_deliveries(message_id,event_id,received_at) VALUES(?,?,?)').run(message_id, event.event_id, now());
      this.db.exec('COMMIT');
      return { event_id: event.event_id, message_id, duplicate: Boolean(existingEvent) };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  claimEvent(eventId, taskRecord) {
    validateRecord('taskRecord', taskRecord);
    if (taskRecord.status !== 'ready' && taskRecord.status !== 'created') throw new TypeError('claimed task must be ready or created');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const event = this.db.prepare("SELECT * FROM events WHERE event_id=? AND status='received'").get(eventId);
      if (!event) { this.db.exec('ROLLBACK'); return null; }
      const runId = randomUUID();
      const time = now();
      const run = validateRecord('runRecord', { schema_version: '1.0.0', run_id: runId, event_id: eventId, status: 'running', revision: 1, created_at: time, updated_at: time });
      const task = { ...taskRecord, status: 'ready' };
      validateRecord('taskRecord', task);
      this.db.prepare("UPDATE events SET status='claimed',run_id=? WHERE event_id=? AND status='received'").run(runId, eventId);
      this.db.prepare('INSERT INTO runs(run_id,event_id,status,revision,created_at,updated_at,record) VALUES(?,?,?,?,?,?,?)').run(runId,eventId,run.status,run.revision,time,time,json(run));
      this.db.prepare('INSERT INTO tasks(task_id,run_id,status,record) VALUES(?,?,?,?)').run(task.task_id,runId,task.status,json(task));
      this.db.exec('COMMIT');
      return { run_id: runId, task_id: task.task_id };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  saveCheckpoint(runId, state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new TypeError('checkpoint state must be an object');
    const sequence = (this.db.prepare('SELECT COALESCE(MAX(sequence),0)+1 AS n FROM checkpoints WHERE run_id=?').get(runId)).n;
    const record = validateRecord('checkpointRecord', { schema_version: '1.0.0', run_id: runId, sequence, state, created_at: now(), token_usage: 'unknown' });
    this.db.prepare('INSERT INTO checkpoints(run_id,sequence,record) VALUES(?,?,?)').run(runId,sequence,json(record));
    return record;
  }

  startAction({ action_id, run_id, idempotency_key, payload }) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('action payload must be an object');
    const time = now();
    const record = validateRecord('actionJournalRecord', { schema_version: '1.0.0', action_id, run_id, idempotency_key, status: 'started', delivery_observation: 'not_observed', reconciliation_outcome: 'unreconciled', reconciliation_evidence_ref: null, reconciliation_authority: 'unknown', payload, created_at: time, updated_at: time });
    this.db.prepare('INSERT INTO actions(action_id,run_id,idempotency_key,status,delivery_observation,reconciliation_outcome,payload,created_at,updated_at,record) VALUES(?,?,?, ?,?,?, ?,?,?,?)').run(action_id,run_id,idempotency_key,'started','not_observed','unreconciled',json(payload),time,time,json(record));
    return record;
  }

  observeDelivery(actionId, observation) {
    if (!['accepted','processing','completed','failed','unknown'].includes(observation)) throw new TypeError('invalid delivery observation');
    const row = this.db.prepare('SELECT * FROM actions WHERE action_id=?').get(actionId);
    if (!row) throw new Error(`unknown action ${actionId}`);
    const record = validateRecord('actionJournalRecord', { ...parse(row.record), delivery_observation: observation, updated_at: now() });
    this.db.prepare('UPDATE actions SET delivery_observation=?,updated_at=?,record=? WHERE action_id=?').run(observation,record.updated_at,json(record),actionId);
    return record;
  }

  markActionUnknown(actionId) {
    const row = this.db.prepare('SELECT * FROM actions WHERE action_id=?').get(actionId);
    if (!row || row.status !== 'started') return false;
    const record = validateRecord('actionJournalRecord', { ...parse(row.record), status: 'unknown_outcome', delivery_observation: 'unknown', reconciliation_outcome: 'unknown', reconciliation_authority: 'unknown', updated_at: now() });
    this.db.prepare("UPDATE actions SET status='unknown_outcome',delivery_observation='unknown',reconciliation_outcome='unknown',updated_at=?,record=? WHERE action_id=? AND status='started'").run(record.updated_at,json(record),actionId);
    return true;
  }

  reconcileAction(actionId, { outcome, evidence_ref, authoritative = false }) {
    if (!authoritative || typeof evidence_ref !== 'string' || !evidence_ref.trim()) throw new Error('authoritative reconciliation evidence is required');
    if (!['performed','not_performed','unknown'].includes(outcome)) throw new TypeError('invalid reconciliation outcome');
    const row = this.db.prepare('SELECT * FROM actions WHERE action_id=?').get(actionId);
    if (!row) throw new Error(`unknown action ${actionId}`);
    const status = outcome === 'performed' ? 'completed' : outcome === 'not_performed' ? 'failed' : 'unknown_outcome';
    const record = validateRecord('actionJournalRecord', { ...parse(row.record), status, reconciliation_outcome: outcome, reconciliation_evidence_ref: evidence_ref, reconciliation_authority: 'authoritative', updated_at: now() });
    this.db.prepare('UPDATE actions SET status=?,reconciliation_outcome=?,updated_at=?,record=? WHERE action_id=?').run(status,outcome,record.updated_at,json(record),actionId);
    return record;
  }

  retryAllowed(actionId) {
    const row = this.db.prepare('SELECT status,reconciliation_outcome,record FROM actions WHERE action_id=?').get(actionId);
    return row?.status === 'failed' && row.reconciliation_outcome === 'not_performed' && parse(row.record).reconciliation_authority === 'authoritative' && Boolean(parse(row.record).reconciliation_evidence_ref);
  }

  recover() {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const started = this.db.prepare("SELECT action_id FROM actions WHERE status='started'").all();
      for (const { action_id } of started) this.markActionUnknown(action_id);
      const blockedRuns = this.db.prepare("SELECT DISTINCT run_id FROM actions WHERE status='unknown_outcome'").all();
      for (const { run_id } of blockedRuns) {
        const row = this.db.prepare('SELECT record FROM runs WHERE run_id=?').get(run_id);
        if (!row) continue;
        const current = parse(row.record);
        if (current.status !== 'blocked') {
          const record = validateRecord('runRecord', { ...current, status: 'blocked', revision: current.revision + 1, updated_at: now() });
          this.db.prepare("UPDATE runs SET status='blocked',revision=?,updated_at=?,record=? WHERE run_id=?").run(record.revision,record.updated_at,json(record),run_id);
        }
      }
      const candidates = this.db.prepare("SELECT run_id,event_id,status,revision,created_at,updated_at,record FROM runs WHERE status IN ('running','waiting','unknown_outcome') ORDER BY created_at").all().map(row => ({ ...parse(row.record), checkpoint: this.db.prepare('SELECT record FROM checkpoints WHERE run_id=? ORDER BY sequence DESC LIMIT 1').get(row.run_id)?.record ? parse(this.db.prepare('SELECT record FROM checkpoints WHERE run_id=? ORDER BY sequence DESC LIMIT 1').get(row.run_id).record) : null, tasks: this.db.prepare('SELECT record FROM tasks WHERE run_id=?').all(row.run_id).map(t => parse(t.record)) }));
      this.db.exec('COMMIT');
      return candidates;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  saveMemory(memoryId, scope, data) {
    this.db.prepare('INSERT INTO memories(memory_id,scope,data) VALUES(?,?,?) ON CONFLICT(memory_id) DO UPDATE SET scope=excluded.scope,data=excluded.data').run(memoryId, scope, json(data));
    return data;
  }
  tombstone(memoryId) {
    this.db.prepare('UPDATE memories SET access_suppressed=1,tombstoned_at=? WHERE memory_id=?').run(now(),memoryId);
  }
  readMemory(memoryId) {
    const row = this.db.prepare('SELECT data,access_suppressed FROM memories WHERE memory_id=?').get(memoryId);
    return !row || row.access_suppressed ? null : parse(row.data);
  }

  saveRuntimeGoal(goal) {
    const record = validateRecord('runtimeGoalRecord', goal);
    this.db.prepare('INSERT INTO runtime_goals(goal_id,status,updated_at,record) VALUES(?,?,?,?) ON CONFLICT(goal_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,record=excluded.record')
      .run(record.goal_id, record.status, record.updated_at, json(record));
    return record;
  }
  getRuntimeGoal(goalId) {
    const row = this.db.prepare('SELECT record FROM runtime_goals WHERE goal_id=?').get(goalId);
    return row ? parse(row.record) : null;
  }

  saveRuntimeRun(run) {
    const record = validateRecord('runtimeRunRecord', run);
    this.db.prepare('INSERT INTO runtime_runs(run_id,goal_id,status,revision,updated_at,record) VALUES(?,?,?,?,?,?) ON CONFLICT(run_id) DO UPDATE SET status=excluded.status,revision=excluded.revision,updated_at=excluded.updated_at,record=excluded.record')
      .run(record.run_id, record.goal_id, record.status, record.revision, record.updated_at, json(record));
    return record;
  }
  getRuntimeRun(runId) {
    const row = this.db.prepare('SELECT record FROM runtime_runs WHERE run_id=?').get(runId);
    return row ? parse(row.record) : null;
  }

  saveSpecialistTask(task) {
    const record = validateRecord('specialistTaskRecord', task);
    this.db.prepare('INSERT INTO specialist_tasks(task_id,run_id,event_id,specialist,status,updated_at,record) VALUES(?,?,?,?,?,?,?) ON CONFLICT(task_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,record=excluded.record')
      .run(record.task_id, record.run_id, record.event_id, record.specialist, record.status, record.updated_at, json(record));
    return record;
  }

  saveRuntimeDecision(decision) {
    const record = validateRecord('runtimeDecisionRecord', decision);
    this.db.prepare('INSERT OR REPLACE INTO runtime_decisions(decision_id,run_id,created_at,record) VALUES(?,?,?,?)')
      .run(record.decision_id, record.run_id, record.created_at, json(record));
    return record;
  }

  saveRuntimeApproval(approval) {
    const record = validateRecord('runtimeApprovalRecord', approval);
    this.db.prepare('INSERT INTO runtime_approvals(approval_id,action_id,decision,updated_at,record) VALUES(?,?,?,?,?) ON CONFLICT(approval_id) DO UPDATE SET decision=excluded.decision,updated_at=excluded.updated_at,record=excluded.record')
      .run(record.approval_id, record.action_id, record.decision, record.updated_at, json(record));
    return record;
  }
  getRuntimeApproval(approvalId) {
    const row = this.db.prepare('SELECT record FROM runtime_approvals WHERE approval_id=?').get(approvalId);
    return row ? parse(row.record) : null;
  }

  saveOutboxAction(action) {
    const record = validateRecord('outboxActionRecord', action);
    this.db.prepare('INSERT INTO outbox_actions(action_id,run_id,idempotency_key,status,updated_at,record) VALUES(?,?,?,?,?,?) ON CONFLICT(action_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,record=excluded.record')
      .run(record.action_id, record.run_id, record.idempotency_key, record.status, record.updated_at, json(record));
    return record;
  }
  getOutboxAction(actionId) {
    const row = this.db.prepare('SELECT record FROM outbox_actions WHERE action_id=?').get(actionId);
    return row ? parse(row.record) : null;
  }
  getOutboxActionByKey(idempotencyKey) {
    const row = this.db.prepare('SELECT record FROM outbox_actions WHERE idempotency_key=?').get(idempotencyKey);
    return row ? parse(row.record) : null;
  }

  saveRuntimeFailure(failure) {
    const record = validateRecord('runtimeFailureRecord', failure);
    this.db.prepare('INSERT OR REPLACE INTO runtime_failures(failure_id,run_id,created_at,record) VALUES(?,?,?,?)')
      .run(record.failure_id, record.run_id, record.created_at, json(record));
    return record;
  }

  acquireLease(resourceId, ownerId, leaseUntil, heartbeatAt) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT record FROM runtime_leases WHERE resource_id=?').get(resourceId);
      const current = row ? parse(row.record) : null;
      if (current && current.owner_id !== ownerId && current.lease_until > heartbeatAt) {
        this.db.exec('COMMIT');
        return null;
      }
      const record = validateRecord('runtimeLeaseRecord', {
        schema_version: '1.0.0',
        resource_id: resourceId,
        owner_id: ownerId,
        lease_until: leaseUntil,
        heartbeat_at: heartbeatAt,
        revision: (current?.revision ?? 0) + 1,
      });
      this.db.prepare('INSERT INTO runtime_leases(resource_id,owner_id,lease_until,revision,record) VALUES(?,?,?,?,?) ON CONFLICT(resource_id) DO UPDATE SET owner_id=excluded.owner_id,lease_until=excluded.lease_until,revision=excluded.revision,record=excluded.record')
        .run(record.resource_id, record.owner_id, record.lease_until, record.revision, json(record));
      this.db.exec('COMMIT');
      return record;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  saveForecast(forecast) {
    this.db.prepare('INSERT OR REPLACE INTO runtime_forecasts(forecast_id,run_id,specialist,expected_outcome,confidence,actual_outcome,brier_score,created_at,scored_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(forecast.forecast_id, forecast.run_id, forecast.specialist, forecast.expected_outcome, forecast.confidence, forecast.actual_outcome ?? null, forecast.brier_score ?? null, forecast.created_at, forecast.scored_at ?? null);
    return forecast;
  }
  scoreForecast(forecastId, actualOutcome, scoredAt) {
    const row = this.db.prepare('SELECT * FROM runtime_forecasts WHERE forecast_id=?').get(forecastId);
    if (!row) return null;
    const hit = row.expected_outcome === actualOutcome ? 1 : 0;
    const brier = Number(((hit - row.confidence) ** 2).toFixed(4));
    this.db.prepare('UPDATE runtime_forecasts SET actual_outcome=?,brier_score=?,scored_at=? WHERE forecast_id=?')
      .run(actualOutcome, brier, scoredAt, forecastId);
    return { ...row, actual_outcome: actualOutcome, brier_score: brier, scored_at: scoredAt };
  }
  emergencyStop(stopId = 'emergency') {
    const time = now();
    this.db.prepare('INSERT INTO operator_control(singleton,stopped,stop_id,updated_at,emergency_stopped) VALUES(1,1,?,?,1) ON CONFLICT(singleton) DO UPDATE SET stopped=1,stop_id=excluded.stop_id,updated_at=excluded.updated_at,emergency_stopped=1')
      .run(stopId, time);
    return { stopped: true, emergency_stopped: true };
  }
  emergencyStopped() {
    return this.db.prepare('SELECT emergency_stopped FROM operator_control WHERE singleton=1').get()?.emergency_stopped === 1;
  }
  recordOptOut(prospectId, eventId, source, optedOutAt) {
    this.db.prepare('INSERT OR REPLACE INTO prospect_opt_outs(prospect_id,event_id,source,opted_out_at) VALUES(?,?,?,?)')
      .run(prospectId, eventId, source, optedOutAt);
    return { prospect_id: prospectId, event_id: eventId, source, opted_out_at: optedOutAt };
  }
  isOptedOut(prospectId) {
    if (!prospectId) return false;
    return Boolean(this.db.prepare('SELECT 1 FROM prospect_opt_outs WHERE prospect_id=?').get(prospectId));
  }
  saveQuote(quote) {
    this.db.prepare('INSERT INTO quote_history(quote_id,prospect_id,product_id,product_version,amount,currency,source,action_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(quote.quote_id, quote.prospect_id, quote.product_id, quote.product_version, quote.amount, quote.currency, quote.source, quote.action_id ?? null, quote.created_at);
    return quote;
  }
  getQuotesForProspect(prospectId) {
    return this.db.prepare('SELECT * FROM quote_history WHERE prospect_id=? ORDER BY created_at ASC').all(prospectId);
  }
  listProspectMemories(prospectId, scopes = []) {
    const rows = this.db.prepare('SELECT memory_id,scope,data FROM memories WHERE access_suppressed=0 ORDER BY rowid ASC').all();
    return rows
      .map(r => ({ memory_id: r.memory_id, scope: r.scope, data: parse(r.data) }))
      .filter(r => r.data?.prospect_id === prospectId && (scopes.length === 0 || scopes.includes(r.scope)));
  }
  listRuntimeTrace(runId) {
    return {
      run: this.getRuntimeRun(runId),
      tasks: this.db.prepare('SELECT record FROM specialist_tasks WHERE run_id=? ORDER BY updated_at').all(runId).map(r => parse(r.record)),
      decisions: this.db.prepare('SELECT record FROM runtime_decisions WHERE run_id=? ORDER BY created_at').all(runId).map(r => parse(r.record)),
      actions: this.db.prepare('SELECT record FROM outbox_actions WHERE run_id=? ORDER BY updated_at').all(runId).map(r => parse(r.record)),
      failures: this.db.prepare('SELECT record FROM runtime_failures WHERE run_id=? ORDER BY created_at').all(runId).map(r => parse(r.record)),
    };
  }
  close() { this.db.close(); }
}
