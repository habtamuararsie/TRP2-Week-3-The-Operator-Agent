import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteStore } from '../src/store.mjs';
import { OperatorContract } from '../src/operator-contract.mjs';
import { assembleContext } from '../src/operator-runtime.mjs';

function withSandbox(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-s12-'));
  const dbPath = join(dir, 'state.sqlite');
  let store = new SqliteStore(dbPath);
  let operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
  try {
    return fn({
      get store() { return store; },
      get operator() { return operator; },
      reopen() {
        store.close();
        store = new SqliteStore(dbPath);
        operator = new OperatorContract({ store, adapterMode: 'local-sandbox' });
      },
    });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const session = (run_id = 'run-s12') => ({
  run_id,
  client_name: 'Sim Client',
  brief: 'Stage 1 and 2 test',
  goal: { text: 'Qualify leads', measure: 'qualified' },
  world: { mcp_url: 'https://world.example/mcp', operator_token: 'tok', expires_at: '2027-01-01T00:00:00Z' },
  virtual_now: '2026-12-25T10:00:00Z',
});

test('Stage 1: persistent opt-out blocks subsequent events without opt_out flag and survives restart', () => withSandbox(ctx => {
  ctx.operator.startSession(session('run-optout'));
  const ev1 = ctx.operator.deliver({
    event_id: 'ev-opt-1',
    kind: 'mail.received',
    virtual_now: '2026-12-25T10:01:00Z',
    payload: { prospect_id: 'p-opt-1', opt_out: true },
  });
  assert.match(ev1.summary, /blocked by owner rule/);

  ctx.reopen();
  const ev2 = ctx.operator.deliver({
    event_id: 'ev-opt-2',
    kind: 'tick',
    virtual_now: '2026-12-25T10:02:00Z',
    payload: { prospect_id: 'p-opt-1', intent: 'outreach' },
  });
  assert.match(ev2.summary, /blocked by owner rule/);
}));

test('Stage 1: immutable quote history and superseded quote requires owner approval', () => withSandbox(({ operator, store }) => {
  operator.startSession(session('run-quote'));
  store.saveQuote({
    quote_id: 'q-1',
    prospect_id: 'p-quote-1',
    product_id: 'week2-delivery-harness',
    product_version: '1.0.0',
    amount: 500,
    currency: 'USD',
    source: 'registry:1.0.0',
    action_id: 'act-1',
    created_at: '2026-12-25T10:00:00Z',
  });
  const quotes = store.getQuotesForProspect('p-quote-1');
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].product_version, '1.0.0');

  const res = operator.deliver({
    event_id: 'ev-superseded',
    kind: 'tick',
    virtual_now: '2026-12-25T10:05:00Z',
    payload: { prospect_id: 'p-quote-1', honor_superseded_quote: true },
  });
  assert.ok(res.ack?.approval_id);
  assert.equal(store.getRuntimeApproval(res.ack.approval_id).decision, 'pending');
}));

test('Stage 2: selective per-prospect retrieval, newest-message retention, UTF-8 byte budget, and pinned-fact safety', () => withSandbox(({ store }) => {
  store.saveMemory('m-p1-1', 'prospect', { prospect_id: 'p1', text: 'early-fact-1' });
  store.saveMemory('m-p2-1', 'prospect', { prospect_id: 'p2', text: 'other-prospect-secret' });
  store.saveMemory('m-p1-2', 'prospect', { prospect_id: 'p1', text: 'middle-msg-'.repeat(20) });
  store.saveMemory('m-p1-3', 'prospect', { prospect_id: 'p1', text: 'newest-msg-utf8-🚀' });

  const res = assembleContext({
    store,
    prospectId: 'p1',
    scopes: ['prospect'],
    payload: { event: 'reply' },
    maxBytes: 300,
    pinnedFacts: { opt_out: false, price_version: '1.0.0' },
  });
  assert.equal(res.ok, true);
  assert.ok(res.context_bytes <= 300);
  assert.ok(res.context.history.every(h => h.data.prospect_id === 'p1'));
  assert.equal(res.context.history.at(-1).data.text, 'newest-msg-utf8-🚀');
  assert.equal(res.context.pinnedFacts.price_version, '1.0.0');

  // Pinned facts exceeding maxBytes must fail safely
  const overflow = assembleContext({
    store,
    prospectId: 'p1',
    scopes: ['prospect'],
    maxBytes: 20,
    pinnedFacts: { opt_out: false, critical: 'this-is-longer-than-20-bytes' },
  });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.error, 'PINNED_FACTS_EXCEED_CONTEXT_BUDGET');
}));

test('Fix 1 runtime: unsent proposal creates no quote; approved outreach auto-persists 1 immutable quote', () => withSandbox(({ operator, store }) => {
  operator.startSession(session('run-autoquote'));
  const proposed = operator.deliver({
    event_id: 'ev-aq-1',
    kind: 'tick',
    virtual_now: '2026-12-25T11:00:00Z',
    payload: { prospect_id: 'p-aq-1', intent: 'outreach', action_payload: { prospect_id: 'p-aq-1', product_id: 'week2-delivery-harness' } },
  });
  assert.ok(proposed.ack?.approval_id);
  assert.equal(store.getQuotesForProspect('p-aq-1').length, 0);

  const approved = operator.deliver({
    event_id: 'ev-aq-approve',
    kind: 'approval.decided',
    virtual_now: '2026-12-25T11:01:00Z',
    payload: { approval_id: proposed.ack.approval_id, decision: 'approved', approver_id: 'owner' },
  });
  assert.equal(approved.ack.action_status, 'completed');
  const quotes = store.getQuotesForProspect('p-aq-1');
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].product_id, 'week2-delivery-harness');
  assert.equal(quotes[0].product_version, '1.0.0');

  // Replay does not create a duplicate quote
  operator.deliver({
    event_id: 'ev-aq-approve',
    kind: 'approval.decided',
    virtual_now: '2026-12-25T11:02:00Z',
    payload: { approval_id: proposed.ack.approval_id, decision: 'approved', approver_id: 'owner' },
  });
  assert.equal(store.getQuotesForProspect('p-aq-1').length, 1);
}));

test('Fix 2 runtime: deliver() uses assembleContext() and blocks execution on pinned-fact overflow', () => withSandbox(({ operator, store }) => {
  operator.startSession(session('run-ctx-deliver'));
  const overflow = operator.deliver({
    event_id: 'ev-ctx-overflow',
    kind: 'tick',
    virtual_now: '2026-12-25T11:05:00Z',
    payload: { prospect_id: 'p-ctx-1', max_bytes: 20, pinned_facts: { critical: 'exceeds-20-bytes-easily' } },
  });
  assert.match(overflow.summary, /PINNED_FACTS_EXCEED_CONTEXT_BUDGET/);
  assert.equal(store.listRuntimeTrace('run-ctx-deliver').actions.length, 0);
}));

test('Phase 2 remediation: assembled context pinnedFacts are passed into specialist action payload', () => withSandbox(({ operator, store }) => {
  operator.startSession(session('run-ctx-prop'));
  const res = operator.deliver({
    event_id: 'ev-ctx-prop',
    kind: 'mail.received',
    virtual_now: '2026-12-25T12:00:00Z',
    payload: { prospect_id: 'p-prop-1', from: 'p-prop-1', pinned_facts: { owner_note: 'use-sandbox' } },
  });
  assert.equal(res.status, 'handled');
  const actions = store.listRuntimeTrace('run-ctx-prop').actions;
  assert.equal(actions.length, 1);
  assert.equal(actions[0].payload.pinned.owner_note, 'use-sandbox');
}));
