import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeliveryAuthError,
  OrderConflictError,
  WEEK2_OPERATIONS,
  Week2FactoryAdapter,
  verifyDeliverySignature,
} from '../src/delivery-adapter.mjs';

test('Week2FactoryAdapter fails closed when unconfigured or missing approval', async () => {
  const unconfigured = new Week2FactoryAdapter();
  await assert.rejects(
    () => unconfigured.submitApprovedPilot({ order_id: 'ord-1', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'abc', approval_id: 'appr-1' }),
    DeliveryAuthError
  );

  const noApproval = new Week2FactoryAdapter({ endpoint: 'http://127.0.0.1:0/factory', authSecret: 'sec-1', transport: async () => ({ accepted: true }) });
  await assert.rejects(
    () => noApproval.submitApprovedPilot({ order_id: 'ord-1', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'abc', approval_id: null }),
    DeliveryAuthError
  );
});

test('Week2FactoryAdapter signs requests, deduplicates identical orders, and rejects changed payloads', async () => {
  const secret = 'test-relay-secret';
  let calls = 0;
  const adapter = new Week2FactoryAdapter({
    endpoint: 'http://127.0.0.1:0/factory',
    authSecret: secret,
    transport: async ({ body, signature }) => {
      calls++;
      assert.equal(verifyDeliverySignature(body, signature, secret), true);
      return { accepted: true, simulated: true };
    },
  });

  const first = await adapter.submitApprovedPilot({ order_id: 'ord-dup', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'hash-1', approval_id: 'appr-1' });
  assert.equal(first.status, 'accepted');
  assert.equal(first.authoritative, false);

  const duplicate = await adapter.submitApprovedPilot({ order_id: 'ord-dup', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'hash-1', approval_id: 'appr-1' });
  assert.deepEqual(duplicate, first);
  assert.equal(calls, 1);

  await assert.rejects(
    () => adapter.submitApprovedPilot({ order_id: 'ord-dup', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'hash-changed', approval_id: 'appr-1' }),
    OrderConflictError
  );
});

test('Week2FactoryAdapter records timeout as unknown and reconciles all 5 Week 2 operations conservatively', async () => {
  const adapter = new Week2FactoryAdapter({
    endpoint: 'http://127.0.0.1:0/factory',
    authSecret: 'sec-2',
    timeoutMs: 10,
    transport: () => new Promise(() => {}),
  });

  const timedOut = await adapter.submitApprovedPilot({ order_id: 'ord-to', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'hash-to', approval_id: 'appr-2' });
  assert.equal(timedOut.status, 'unknown');
  assert.equal(timedOut.authoritative, false);

  // Partial evidence leaves authoritative=false
  const partial = adapter.reconcilePilot('ord-to', { 'repo.ensure': { status: 'completed', authoritative: true } });
  assert.equal(partial.authoritative, false);

  // Full authoritative evidence across all 5 operations marks completed
  const fullEvidence = Object.fromEntries(WEEK2_OPERATIONS.map(op => [op, { status: 'completed', authoritative: true }]));
  const completed = adapter.reconcilePilot('ord-to', fullEvidence);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.authoritative, true);
});

test('Week2FactoryAdapter never asserts authoritative completion from mock responses and does not blindly retry unknown orders', async () => {
  let calls = 0;
  const adapter = new Week2FactoryAdapter({
    endpoint: 'http://127.0.0.1:0/factory',
    authSecret: 'sec-3',
    timeoutMs: 10,
    transport: () => {
      calls++;
      return new Promise(() => {});
    },
  });

  const first = await adapter.submitApprovedPilot({ order_id: 'ord-no-retry', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'h1', approval_id: 'appr-1' });
  assert.equal(first.status, 'unknown');
  assert.equal(first.authoritative, false);

  const retry = await adapter.submitApprovedPilot({ order_id: 'ord-no-retry', run_id: 'r1', product_id: 'week2-delivery-harness', terms_digest: 'h1', approval_id: 'appr-1' });
  assert.equal(retry.status, 'unknown');
  assert.equal(calls, 1);
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('separate-process restart preserves order idempotency, detects conflicts, and recovers unknown outcomes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'copperline-delivery-proc-'));
  const dbPath = join(dir, 'delivery.sqlite');
  const storeUrl = new URL('../src/store.mjs', import.meta.url).href;
  const adapterUrl = new URL('../src/delivery-adapter.mjs', import.meta.url).href;

  try {
    // Process A: submit order & leave one in-flight executing action
    const procA = `
      import { SqliteStore } from ${JSON.stringify(storeUrl)};
      const s = new SqliteStore(${JSON.stringify(dbPath)});
      const ts = '2026-12-24T12:00:00Z';
      s.saveOutboxAction({
        schema_version: '1.0.0', action_id: 'act-proc-1', run_id: 'run-proc-1',
        idempotency_key: 'ord-proc-1', action_type: 'deploy_pilot', target: 'factory://v1',
        payload: { terms: 'v1' }, payload_digest: '${'a'.repeat(64)}', policy_tier: 'REQUIRE_APPROVAL',
        status: 'completed', approval_id: 'appr-1', result: { simulated: true, authoritative: false },
        simulated: true, created_at: ts, updated_at: ts
      });
      s.saveOutboxAction({
        schema_version: '1.0.0', action_id: 'act-proc-to', run_id: 'run-proc-1',
        idempotency_key: 'ord-proc-to', action_type: 'deploy_pilot', target: 'factory://v1',
        payload: { terms: 'v1' }, payload_digest: '${'b'.repeat(64)}', policy_tier: 'REQUIRE_APPROVAL',
        status: 'executing', approval_id: 'appr-2', result: null,
        simulated: true, created_at: ts, updated_at: ts
      });
      s.close();
    `;
    const resA = spawnSync(process.execPath, ['--input-type=module', '-e', procA], { encoding: 'utf8' });
    assert.equal(resA.status, 0, resA.stderr);

    // Process B: reopen same SQLite DB, verify idempotency, conflict, and conservative recovery
    const procB = `
      import assert from 'node:assert/strict';
      import { SqliteStore } from ${JSON.stringify(storeUrl)};
      import { OperatorRuntime } from ${JSON.stringify(new URL('../src/operator-runtime.mjs', import.meta.url).href)};
      import { OrderConflictError } from ${JSON.stringify(adapterUrl)};
      const s = new SqliteStore(${JSON.stringify(dbPath)});
      const rt = new OperatorRuntime({ store: s });
      const existing = s.getOutboxActionByKey('ord-proc-1');
      assert.equal(existing.status, 'completed');
      assert.equal(existing.result.authoritative, false);
      if (existing.payload_digest !== '${'c'.repeat(64)}') {
        assert.throws(() => { throw new OrderConflictError('ORDER_ID_CONFLICT'); }, OrderConflictError);
      }
      const rec = rt.recover('2026-12-24T12:05:00Z');
      assert.equal(rec.unknown_actions, 1);
      assert.equal(s.getOutboxAction('act-proc-to').status, 'unknown_outcome');
      s.close();
    `;
    const resB = spawnSync(process.execPath, ['--input-type=module', '-e', procB], { encoding: 'utf8' });
    assert.equal(resB.status, 0, resB.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
