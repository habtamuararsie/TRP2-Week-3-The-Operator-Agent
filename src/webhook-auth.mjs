import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyStandardWebhook(headers, rawBody, secret, nowMs = Date.now()) {
  const normalized = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  const id = normalized['webhook-id'];
  const timestamp = normalized['webhook-timestamp'];
  const signatures = normalized['webhook-signature'];
  if (typeof id !== 'string' || typeof timestamp !== 'string' || typeof signatures !== 'string') return false;
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) return false;
  if (!/^\d+$/.test(timestamp) || Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return false;

  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  if (key.length === 0) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
  return signatures.split(' ').some(value => {
    const [version, supplied] = value.split(',', 2);
    if (version !== 'v1' || !supplied) return false;
    const actualBuffer = Buffer.from(supplied);
    const expectedBuffer = Buffer.from(expected);
    return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
  });
}
