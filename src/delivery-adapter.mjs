import { createHmac, timingSafeEqual } from 'node:crypto';

export const WEEK2_OPERATIONS = Object.freeze([
  'repo.ensure',
  'issue.create',
  'world.discover',
  'world.markBuildComplete',
  'world.reportChangeLive',
]);

export class DeliveryAuthError extends Error {
  constructor(message) { super(message); this.name = 'DeliveryAuthError'; }
}

export class OrderConflictError extends Error {
  constructor(message) { super(message); this.name = 'OrderConflictError'; }
}

export function signDeliveryPayload(body, secret) {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function verifyDeliverySignature(body, signature, secret) {
  if (!secret || !signature) return false;
  const expected = signDeliveryPayload(body, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export class Week2FactoryAdapter {
  constructor({ endpoint = null, authSecret = null, transport = null, timeoutMs = 5000 } = {}) {
    this.endpoint = endpoint;
    this.authSecret = authSecret;
    this.transport = transport;
    this.timeoutMs = timeoutMs;
    this.orders = new Map();
  }

  describeCapabilities() {
    return {
      contract: 'Factory contract v1',
      configured: Boolean(this.endpoint && this.authSecret && this.transport),
      production_enabled: false,
      operations: [...WEEK2_OPERATIONS],
    };
  }

  async submitApprovedPilot({ order_id, run_id, product_id, terms_digest, approval_id, payload = {} }) {
    if (!this.authSecret || !this.transport) {
      throw new DeliveryAuthError('Week 2 Factory transport and authentication secret are not configured (fail-closed).');
    }
    if (!approval_id) {
      throw new DeliveryAuthError('Owner approval_id is required before submitting a pilot.');
    }

    const existing = this.orders.get(order_id);
    if (existing) {
      if (existing.terms_digest !== terms_digest) {
        throw new OrderConflictError(`ORDER_ID_CONFLICT: ${order_id} already exists with different terms.`);
      }
      return existing.response;
    }

    const body = JSON.stringify({ order_id, run_id, product_id, terms_digest, approval_id, payload });
    const signature = signDeliveryPayload(body, this.authSecret);

    let timer;
    try {
      const result = await Promise.race([
        this.transport({ endpoint: this.endpoint, body, signature }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('DELIVERY_TIMEOUT')), this.timeoutMs);
        }),
      ]);
      const response = {
        order_id,
        status: result?.accepted ? 'accepted' : 'unknown',
        authoritative: false,
        simulated: Boolean(result?.simulated ?? true),
      };
      this.orders.set(order_id, { terms_digest, response });
      return response;
    } catch (error) {
      if (error instanceof DeliveryAuthError) throw error;
      const unknown = { order_id, status: 'unknown', authoritative: false, error: error.message };
      this.orders.set(order_id, { terms_digest, response: unknown });
      return unknown;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  getPilotStatus(order_id) {
    const entry = this.orders.get(order_id);
    if (!entry) return { order_id, status: 'unknown', authoritative: false };
    return entry.response;
  }

  reconcilePilot(order_id, externalEvidence = null) {
    const entry = this.orders.get(order_id);
    if (!entry) return { order_id, status: 'unknown', authoritative: false, operations: {} };
    const operations = {};
    for (const op of WEEK2_OPERATIONS) {
      operations[op] = externalEvidence?.[op] ?? { status: 'unknown', authoritative: false };
    }
    const allConfirmed = WEEK2_OPERATIONS.every(op => operations[op].authoritative === true && operations[op].status === 'completed');
    const reconciled = {
      order_id,
      status: allConfirmed ? 'completed' : entry.response.status,
      authoritative: allConfirmed,
      operations,
    };
    entry.response = reconciled;
    return reconciled;
  }
}
