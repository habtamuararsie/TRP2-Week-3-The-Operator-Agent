import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from '../src/store.mjs';
import { OperatorContract } from '../src/operator-contract.mjs';
import { verifyStandardWebhook } from '../src/webhook-auth.mjs';

function withOperator(run) {
  const dir = mkdtempSync(join(tmpdir(), 'operator-contract-'));
  const path = join(dir, 'operator.sqlite');
  let store = new SqliteStore(path);
  let operator = new OperatorContract({ store });
  try { return run({ path, get store() { return store; }, get operator() { return operator; }, reopen() { store.close(); store = new SqliteStore(path); operator = new OperatorContract({ store }); } }); }
  finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
}

const startInput = (run_id = 'run-1') => ({
  run_id, client_name: 'Copperline fixture', brief: 'synthetic test',
  goal: { text: 'fixture', measure: 'fixture count' },
  world: { mcp_url: 'https://world.example/mcp', operator_token: 'fixture-token', expires_at: '2027-01-01T00:00:00Z' },
  virtual_now: '2026-12-24T12:00:00Z',
});
const eventInput = (event_id = 'event-1') => ({
  event_id, kind: 'tick', virtual_now: '2026-12-24T12:00:00Z', payload: { fixture: true },
});

test('describe returns the operator contract identity', () => withOperator(({ operator }) => {
  const result = operator.describe();
  assert.equal(result.contract, 'operator');
  assert.equal(result.contract_version, '1');
  assert.ok(result.name);
  assert.ok(result.version);
  assert.deepEqual(result.capabilities, ['describe', 'start_session', 'deliver', 'status', 'stop']);
}));

test('start_session repeats the first answer for a duplicate run_id', () => withOperator(({ operator, store }) => {
  const first = operator.startSession(startInput());
  const retry = operator.startSession({ ...startInput(), brief: 'changed on retry' });
  assert.deepEqual(retry, first);
  assert.equal(first.accepted, false);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM operator_runs').get().n, 1);
}));

test('deliver repeats the first answer for a duplicate event_id', () => withOperator(({ operator, store }) => {
  const first = operator.deliver(eventInput());
  const retry = operator.deliver({ ...eventInput(), kind: 'owner.changed', payload: { retry: true } });
  assert.deepEqual(retry, first);
  assert.equal(first.status, 'deferred');
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM operator_events').get().n, 1);
}));

test('stop repeats the first answer for a duplicate stop_id', () => withOperator(({ operator, store }) => {
  const first = operator.stop({ stop_id: 'stop-1', reason: 'fixture', virtual_now: '2026-12-24T12:00:00Z' });
  const retry = operator.stop({ stop_id: 'stop-1', reason: 'different retry reason', virtual_now: '2026-12-24T12:01:00Z' });
  assert.deepEqual(retry, first);
  assert.equal(first.stopped, true);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM operator_stops').get().n, 1);
}));

test('run, event, and stop idempotency responses persist after restart', () => withOperator(ctx => {
  const start = ctx.operator.startSession(startInput('persist-run'));
  const event = ctx.operator.deliver(eventInput('persist-event'));
  const stop = ctx.operator.stop({ stop_id: 'persist-stop', reason: 'fixture', virtual_now: '2026-12-24T12:00:00Z' });
  ctx.reopen();
  assert.deepEqual(ctx.operator.startSession(startInput('persist-run')), start);
  assert.deepEqual(ctx.operator.deliver(eventInput('persist-event')), event);
  assert.deepEqual(ctx.operator.stop({ stop_id: 'persist-stop', reason: 'retry', virtual_now: '2026-12-24T12:02:00Z' }), stop);
  assert.equal(ctx.operator.status().state, 'stopped');
}));

test('deliver performs no world action after stop', () => withOperator(({ operator, store }) => {
  assert.equal(operator.deliver(eventInput('before-stop')).status, 'deferred');
  operator.stop({ stop_id: 'kill-switch', reason: 'fixture', virtual_now: '2026-12-24T12:00:00Z' });
  const after = operator.deliver(eventInput('after-stop'));
  assert.equal(after.status, 'ignored');
  assert.match(after.summary, /no world action was attempted/);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM actions').get().n, 0);
}));

test('signed webhook accepts a valid signature and rejects invalid or expired requests', () => {
  const key = Buffer.from('fixture-standard-webhook-secret');
  const secret = `whsec_${key.toString('base64')}`;
  const webhookId = 'webhook-fixture-1';
  const timestamp = '1798113600';
  const rawBody = '{"jsonrpc":"2.0","method":"ping"}';
  const signature = createHmac('sha256', key).update(`${webhookId}.${timestamp}.${rawBody}`).digest('base64');
  const headers = { 'webhook-id': webhookId, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}` };
  const nowMs = Number(timestamp) * 1000;

  assert.equal(verifyStandardWebhook(headers, rawBody, secret, nowMs), true);
  assert.equal(verifyStandardWebhook(headers, `${rawBody} `, secret, nowMs), false);
  assert.equal(verifyStandardWebhook(headers, rawBody, secret, nowMs + 301_000), false);
});

test('status returns a valid idle state and reflects the stop switch', () => withOperator(({ operator }) => {
  assert.deepEqual(operator.status(), { state: 'idle', in_flight: [] });
  operator.stop({ stop_id: 'status-stop', reason: 'fixture', virtual_now: '2026-12-24T12:00:00Z' });
  assert.deepEqual(operator.status(), { state: 'stopped', in_flight: [] });
}));

test('new run_id starts cleanly after previous run stopped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'operator-stop-next-'));
  const path = join(dir, 'operator.sqlite');
  let store = new SqliteStore(path);
  let operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
  try {
    const r1 = operator.startSession(startInput('run-a'));
    assert.equal(r1.accepted, true);
    operator.stop({ stop_id: 'stop-a', reason: 'end of run a', virtual_now: '2026-12-25T10:00:00Z' });
    assert.equal(operator.deliver(eventInput('ev-after-a')).status, 'ignored');

    const r2 = operator.startSession(startInput('run-b'));
    assert.equal(r2.accepted, true);
    assert.equal(operator.deliver(eventInput('ev-in-b')).status, 'handled');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('emergency shutdown blocks new runs and deliveries even after restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'operator-emergency-'));
  const path = join(dir, 'operator.sqlite');
  let store = new SqliteStore(path);
  let operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
  try {
    store.emergencyStop('emerg-1');
    store.close();
    store = new SqliteStore(path);
    operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
    assert.equal(store.emergencyStopped(), true);
    const r = operator.startSession(startInput('run-after-emerg'));
    assert.equal(r.accepted, false);
    assert.match(r.message, /emergency shutdown/);
    assert.equal(operator.deliver(eventInput('ev-after-emerg')).status, 'ignored');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('explicit abandonOperatorRun recovers stale working run while preserving history and active/emergency guards', () => {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-abandon-'));
  const path = join(dir, 'state.sqlite');
  const store = new SqliteStore(path);
  try {
    const operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
    const s1 = operator.startSession(startInput('run-stale-1'));
    assert.equal(s1.accepted, true);
    const ev1 = operator.deliver(eventInput('ev-stale-1'));
    assert.ok(ev1.status !== 'ignored');

    // Concurrent/new start_session must be rejected without auto-abandoning active run
    const s2 = operator.startSession(startInput('run-concurrent-2'));
    assert.equal(s2.accepted, false);
    assert.match(s2.message, /Another operator run is already open/);
    assert.equal(store.operatorRun('run-stale-1').state, 'working');

    // Explicit owner-authorized recovery transitions stale run to abandoned and writes durable audit event
    const rec = store.abandonOperatorRun('run-stale-1', 'owner_authorized_stale_recovery');
    assert.equal(rec.abandoned, true);
    assert.equal(rec.previous_state, 'working');
    assert.equal(rec.state, 'abandoned');
    assert.ok(rec.abandoned_at);
    assert.ok(rec.audit_event_id);
    assert.equal(store.operatorRun('run-stale-1').state, 'abandoned');
    assert.ok(store.db.prepare('SELECT response FROM operator_events WHERE event_id=?').get('ev-stale-1'));
    const auditRow = store.db.prepare('SELECT response FROM operator_events WHERE event_id=?').get(rec.audit_event_id);
    assert.ok(auditRow);
    const auditParsed = JSON.parse(auditRow.response);
    assert.equal(auditParsed.run_id, 'run-stale-1');
    assert.equal(auditParsed.reason, 'owner_authorized_stale_recovery');
    assert.equal(auditParsed.abandoned_at, rec.abandoned_at);

    // Nonexistent or non-working runs cannot be abandoned
    assert.equal(store.abandonOperatorRun('run-does-not-exist', 'nope').abandoned, false);
    assert.equal(store.abandonOperatorRun('run-stale-1', 'again').abandoned, false);

    // New run can now start
    const s3 = operator.startSession(startInput('run-next-3'));
    assert.equal(s3.accepted, true);

    // Transaction failure rolls back both state transition and audit event
    store.db.exec("CREATE TRIGGER fail_abandon_audit BEFORE INSERT ON operator_events WHEN NEW.event_id LIKE 'abandon-run-next-3-%' BEGIN SELECT RAISE(ABORT, 'simulated_audit_failure'); END;");
    assert.throws(() => store.abandonOperatorRun('run-next-3', 'should_rollback'), /simulated_audit_failure/);
    assert.equal(store.operatorRun('run-next-3').state, 'working');
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM operator_events WHERE event_id LIKE 'abandon-run-next-3-%'").get().n, 0);
    store.db.exec('DROP TRIGGER fail_abandon_audit');

    // Emergency stop still blocks new runs even after abandoning
    store.abandonOperatorRun('run-next-3', 'cleanup');
    store.emergencyStop('emerg-abandon');
    const s4 = operator.startSession(startInput('run-blocked-4'));
    assert.equal(s4.accepted, false);
    assert.match(s4.message, /emergency shutdown/);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('run-scoped operator_events idempotency isolates runs while preserving within-run exactly-once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-runscope-'));
  const path = join(dir, 'state.sqlite');
  const store = new SqliteStore(path);
  try {
    const operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
    assert.equal(operator.startSession(startInput('run-scope-1')).accepted, true);
    operator.stop({ stop_id: 'stop-scope-1' });
    const ignored = operator.deliver(eventInput('p2-optout'));
    assert.equal(ignored.status, 'ignored');

    // New run with same event_id must NOT receive run-scope-1's cached ignored response
    assert.equal(operator.startSession(startInput('run-scope-2')).accepted, true);
    const r2First = operator.deliver(eventInput('p2-optout'));
    assert.notEqual(r2First.status, 'ignored');

    // Duplicate event_id within run-scope-2 returns its own cached response
    const r2Dup = operator.deliver(eventInput('p2-optout'));
    assert.deepEqual(r2Dup, r2First);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('simultaneous deliver() calls for the same (run_id, event_id) deduplicate external market calls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-concurrent-deliver-'));
  const path = join(dir, 'state.sqlite');
  const store = new SqliteStore(path);
  try {
    let releaseCrm;
    let crmCalls = 0;
    const operator = new OperatorContract({ store, adapterMode: 'unconfigured' });
    operator.runtime.adapter = {
      mode: 'world-mcp',
      capabilities: { startSession: true, routeEvents: true, executeSimulatedActions: true, externalReads: true, externalWrites: true },
      sessions: new Map([['run-conc-1', { mcp_url: 'http://mock', operator_token: 'tok' }]]),
      startSession() {},
      connectAndDiscover() { return Promise.resolve({ transport: { close: async () => {} }, tools: [] }); },
      execute(action) { return { simulated: false, action_id: action.action_id }; },
      callWorldTool() {
        crmCalls += 1;
        return new Promise(resolve => { releaseCrm = resolve; });
      },
    };
    operator.startSession(startInput('run-conc-1'));

    const ev = {
      event_id: 'p2-optout',
      kind: 'mail.received',
      payload: { from: 'p2@example.com', opt_out: true, subject: 'Stop', body: 'Unsubscribe' },
      virtual_now: '2026-12-26T10:00:00Z',
    };
    const pA = operator.deliver(ev);
    const pB = operator.deliver(ev);
    assert.equal(crmCalls, 1);

    releaseCrm({ content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] });
    const [resA, resB] = await Promise.all([pA, pB]);
    assert.deepEqual(resA, resB);
    assert.equal(resA.status, 'handled');
    assert.equal(crmCalls, 1);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM operator_events WHERE run_id=? AND event_id=?').get('run-conc-1', 'p2-optout').n, 1);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
