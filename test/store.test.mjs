import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { SqliteStore } from '../src/store.mjs';
import { validateRecord } from '../src/records.mjs';

const at = '2026-12-22T10:00:00.000Z';
const event = (event_id = 'event-1') => ({
  schema_version: '1.0.0', event_id, event_type: 'owner.command', source: 'synthetic-test',
  occurred_at: at, received_at: at, entity_refs: [], dedupe_key: event_id,
  trust_class: 'synthetic_test', payload: { request: 'fixture' }
});
const task = (task_id = 'task-1') => ({
  schema_version: '1.0.0', task_id, goal_id: 'fixture-goal', agent_id: 'fixture-agent',
  agent_version: '1.0.0', task_type: 'fixture.work', expected_output_schema: 'fixture.result',
  context_recipe_version: '1.0.0', permissions_snapshot: {}, step_budget: 1, priority: 1,
  status: 'ready', payload: { fixture: true }
});
function withDatabase(testFn) {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-store-'));
  const path = join(dir, 'state.sqlite');
  try { return testFn(path); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
async function runChild(source) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], { cwd: process.cwd(), windowsHide: true });
    let stdout = ''; let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr || `child exit ${code}`)));
  });
}

test('canonical event and task schema validation rejects malformed records', () => {
  assert.doesNotThrow(() => validateRecord('eventRecord', event()));
  assert.throws(() => validateRecord('eventRecord', { ...event(), unexpected: true }), /not allowed/);
  assert.throws(() => validateRecord('eventRecord', { ...event(), payload_ref: 'blob-1' }), /exactly one/);
  const { payload: _eventPayload, ...eventWithoutPayload } = event();
  assert.throws(() => validateRecord('eventRecord', eventWithoutPayload), /exactly one/);
  assert.throws(() => validateRecord('taskRecord', { ...task(), input_ref: 'task-input' }), /exactly one/);
  const { payload: _taskPayload, ...taskWithoutPayload } = task();
  assert.throws(() => validateRecord('taskRecord', taskWithoutPayload), /exactly one/);
  assert.throws(() => validateRecord('taskRecord', { ...task(), step_budget: 0 }), /must be >= 1/);
});

test('event_id and message_id remain distinct; duplicate deliveries do not create another event', () => {
  const s = new SqliteStore();
  assert.deepEqual(s.acceptEvent({ event: event(), message_id: 'message-1' }), { event_id: 'event-1', message_id: 'message-1', duplicate: false });
  assert.deepEqual(s.acceptEvent({ event: event(), message_id: 'message-2' }), { event_id: 'event-1', message_id: 'message-2', duplicate: true });
  assert.deepEqual(s.acceptEvent({ event: event(), message_id: 'message-1' }), { event_id: 'event-1', message_id: 'message-1', duplicate: true });
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM events').get().n, 1);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM event_deliveries').get().n, 2);
  assert.throws(() => s.acceptEvent({ event: event('event-2'), message_id: 'message-1' }), /different event_id/);
  s.close();
});

test('competing claims create one Run and Task atomically', () => withDatabase(path => {
  const first = new SqliteStore(path); const second = new SqliteStore(path);
  first.acceptEvent({ event: event(), message_id: 'message-1' });
  const winner = first.claimEvent('event-1', task());
  const loser = second.claimEvent('event-1', task('task-2'));
  assert.ok(winner.run_id); assert.equal(loser, null);
  assert.equal(first.db.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 1);
  assert.equal(first.db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1);
  assert.equal(first.db.prepare('SELECT status FROM events WHERE event_id=?').get('event-1').status, 'claimed');
  first.close(); second.close();
}));

test('simultaneous process claims produce exactly one Run and Task', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-race-'));
  const path = join(dir, 'state.sqlite');
  try {
    const s = new SqliteStore(path);
    s.acceptEvent({ event: event(), message_id: 'message-race' });
    s.close();
    const storeUrl = new URL('../src/store.mjs', import.meta.url).href;
    const scripts = ['task-race-a', 'task-race-b'].map(id => `import {SqliteStore} from ${JSON.stringify(storeUrl)}; const s=new SqliteStore(${JSON.stringify(path)}); const t=${JSON.stringify(task(id))}; console.log(JSON.stringify(s.claimEvent('event-1',t))); s.close();`);
    const answers = await Promise.all(scripts.map(runChild));
    const claims = answers.map(x => JSON.parse(x));
    assert.equal(claims.filter(Boolean).length, 1);
    const verify = new SqliteStore(path);
    assert.equal(verify.db.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 1);
    assert.equal(verify.db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n, 1);
    verify.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('restart recovery exposes runs with no checkpoint and restores the latest checkpoint', () => withDatabase(path => {
  const storeUrl = new URL('../src/store.mjs', import.meta.url).href;
  const source = `import { SqliteStore } from ${JSON.stringify(storeUrl)};\n` +
    `const s=new SqliteStore(${JSON.stringify(path)});\n` +
    `const ev=(id)=>({schema_version:'1.0.0',event_id:id,event_type:'owner.command',source:'synthetic-test',occurred_at:'${at}',received_at:'${at}',entity_refs:[],dedupe_key:id,trust_class:'synthetic_test',payload:{fixture:true}});\n` +
    `const tk=(id)=>({schema_version:'1.0.0',task_id:id,goal_id:'fixture-goal',agent_id:'fixture-agent',agent_version:'1.0.0',task_type:'fixture.work',expected_output_schema:'fixture.result',context_recipe_version:'1.0.0',permissions_snapshot:{},step_budget:1,priority:1,status:'ready',payload:{fixture:true}});\n` +
    `s.acceptEvent({event:ev('before-checkpoint'),message_id:'message-before'}); const before=s.claimEvent('before-checkpoint',tk('task-before'));\n` +
    `s.acceptEvent({event:ev('after-checkpoint'),message_id:'message-after'}); const after=s.claimEvent('after-checkpoint',tk('task-after')); s.saveCheckpoint(after.run_id,{phase:'durable'}); console.log(JSON.stringify({before:before.run_id,after:after.run_id})); process.exit(0);`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  const runIds = JSON.parse(child.stdout.trim());
  const s = new SqliteStore(path);
  try {
    const recovered = s.recover();
    assert.equal(recovered.length, 2);
    assert.equal(recovered.find(r => r.run_id === runIds.before).checkpoint, null);
    assert.deepEqual(recovered.find(r => r.run_id === runIds.after).checkpoint.state, { phase: 'durable' });
    assert.equal(recovered.find(r => r.run_id === runIds.after).checkpoint.token_usage, 'unknown');
    assert.deepEqual(s.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(x => x.version), [1, 2, 3, 4, 5, 6, 7]);
  } finally {
    s.close();
  }
  return true;
}));

test('action journal separates observation and reconciliation; unknown outcomes cannot be retried', () => withDatabase(path => {
  const s = new SqliteStore(path);
  s.acceptEvent({ event: event(), message_id: 'message-1' });
  const { run_id } = s.claimEvent('event-1', task());
  s.startAction({ action_id: 'action-1', run_id, idempotency_key: 'effect-1', payload: { fixture: true } });
  s.observeDelivery('action-1', 'accepted');
  assert.equal(s.db.prepare('SELECT reconciliation_outcome FROM actions WHERE action_id=?').get('action-1').reconciliation_outcome, 'unreconciled');
  s.close();
  const restarted = new SqliteStore(path);
  restarted.recover();
  assert.equal(restarted.retryAllowed('action-1'), false);
  assert.equal(restarted.db.prepare('SELECT status FROM runs WHERE run_id=?').get(run_id).status, 'blocked');
  assert.equal(JSON.parse(restarted.db.prepare('SELECT record FROM actions WHERE action_id=?').get('action-1').record).reconciliation_evidence_ref, null);
  assert.throws(() => restarted.reconcileAction('action-1', { outcome: 'not_performed', evidence_ref: 'evidence-1' }), /authoritative/);
  restarted.reconcileAction('action-1', { outcome: 'not_performed', evidence_ref: 'evidence-1', authoritative: true });
  assert.equal(restarted.retryAllowed('action-1'), true);
  assert.equal(JSON.parse(restarted.db.prepare('SELECT record FROM actions WHERE action_id=?').get('action-1').record).reconciliation_evidence_ref, 'evidence-1');
  restarted.close();
}));

test('memory tombstone suppresses later reads without deleting the record', () => {
  const s = new SqliteStore();
  s.db.prepare('INSERT INTO memories(memory_id,scope,data) VALUES(?,?,?)').run('mem-1','prospect_person','{"fixture":"private"}');
  s.tombstone('mem-1');
  assert.equal(s.readMemory('mem-1'), null);
  assert.equal(s.db.prepare('SELECT access_suppressed FROM memories WHERE memory_id=?').get('mem-1').access_suppressed, 1);
  s.close();
});
