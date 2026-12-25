import { describe, it, expect } from 'vitest';
import { computeHmacSignature, getPaymentProvider, verifyStripeWebhookHeader } from '../payment/adapter.js';
import { env } from '../../config/env.js';

describe('Payment webhook HMAC security & parsing', () => {
  const provider = getPaymentProvider('sandbox');

  it('accepts a validly signed sandbox webhook payload', () => {
    const payload = Buffer.from(JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded', data: { providerOrderId: 'sbx_ord_123' } }));
    const sig = computeHmacSignature(payload, env.PAYMENT_WEBHOOK_SECRET);
    expect(provider.verifyWebhookSignature(payload, sig)).toBe(true);
  });

  it('rejects a forged or tampered sandbox webhook payload', () => {
    const original = Buffer.from(JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded', data: { providerOrderId: 'sbx_ord_123' } }));
    const tampered = Buffer.from(JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded', data: { providerOrderId: 'sbx_ord_999' } }));
    const sig = computeHmacSignature(original, env.PAYMENT_WEBHOOK_SECRET);
    expect(provider.verifyWebhookSignature(tampered, sig)).toBe(false);
    expect(provider.verifyWebhookSignature(original, undefined)).toBe(false);
    expect(provider.verifyWebhookSignature(original, 'deadbeef')).toBe(false);
  });

  it('parses sandbox payment.succeeded and payment.failed accurately', () => {
    const ok = provider.parseWebhook({ eventId: 'e1', eventType: 'payment.succeeded', data: { providerOrderId: 'o1', gatewayFee: 120 } });
    expect(ok.status).toBe('SUCCESS');
    expect(ok.gatewayFee).toBe(120);

    const fail = provider.parseWebhook({ eventId: 'e2', eventType: 'payment.failed', data: { providerOrderId: 'o1', failureReason: 'Declined' } });
    expect(fail.status).toBe('FAILED');
    expect(fail.failureReason).toBe('Declined');
  });

  it('verifies Stripe t=...,v1=... webhook signatures accurately', () => {
    const secret = 'whsec_test_stripe_secret';
    const raw = Buffer.from('{"id":"evt_stripe_1","type":"payment_intent.succeeded"}');
    const ts = '1735000000';
    const v1 = computeHmacSignature(`${ts}.${raw.toString('utf8')}`, secret);
    expect(verifyStripeWebhookHeader(raw, `t=${ts},v1=${v1}`, secret)).toBe(true);
    expect(verifyStripeWebhookHeader(raw, `t=${ts},v1=bad`, secret)).toBe(false);
    expect(verifyStripeWebhookHeader(raw, undefined, secret)).toBe(false);
  });

  it('parses Razorpay & Stripe webhook payloads cleanly', () => {
    const rzp = getPaymentProvider('razorpay').parseWebhook({
      event_id: 'rzp_evt_1',
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_rzp_1', order_id: 'order_rzp_1', fee: 2360 } } },
    });
    expect(rzp.status).toBe('SUCCESS');
    expect(rzp.providerOrderId).toBe('order_rzp_1');
    expect(rzp.gatewayFee).toBe(23.6);

    const str = getPaymentProvider('stripe').parseWebhook({
      id: 'evt_str_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_123', latest_charge: 'ch_123' } },
    });
    expect(str.status).toBe('SUCCESS');
    expect(str.providerOrderId).toBe('pi_123');
    expect(str.providerPaymentId).toBe('ch_123');
  });
});
