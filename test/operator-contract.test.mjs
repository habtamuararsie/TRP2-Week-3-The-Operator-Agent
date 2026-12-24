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
