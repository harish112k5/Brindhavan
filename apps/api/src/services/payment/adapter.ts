import crypto from 'crypto';
import { env } from '../../config/env.js';

export interface CreateOrderInput {
  paymentReference: string;
  amount: number;
  currency: string;
  description: string;
  metadata?: Record<string, string>;
}

export interface CreateOrderResult {
  provider: string;
  providerOrderId: string;
  checkoutData: Record<string, unknown>;
}

export interface RefundInput {
  providerPaymentId: string;
  amount: number;
  currency: string;
  reason: string;
}

export interface RefundResult {
  providerRefundId: string;
  status: 'PROCESSING' | 'SUCCESS' | 'FAILED';
}

export interface VerifiedWebhook {
  eventId: string;
  eventType: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  status: 'SUCCESS' | 'FAILED' | 'REFUNDED' | 'IGNORED';
  gatewayFee?: number;
  failureReason?: string;
}

export interface PaymentProvider {
  name: string;
  createOrder(input: CreateOrderInput): Promise<CreateOrderResult>;
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(payload: Record<string, unknown>): VerifiedWebhook;
  initiateRefund(input: RefundInput): Promise<RefundResult>;
}

export function computeHmacSignature(rawBody: Buffer | string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Stripe webhook signature verifier (`t=<ts>,v1=<hmac_sha256>`).
 */
export function verifyStripeWebhookHeader(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((pair) => pair.split('=')));
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) return false;
  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = computeHmacSignature(signedPayload, secret);
  return timingSafeHexEqual(expected, signature);
}

/**
 * Sandbox adapter for local development & automated tests.
 * Enforces real HMAC-SHA256 webhook signature verification so security tests match production.
 */
class SandboxPaymentProvider implements PaymentProvider {
  public readonly name = 'sandbox';

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const providerOrderId = `sbx_ord_${crypto.randomBytes(8).toString('hex')}`;
    return {
      provider: this.name,
      providerOrderId,
      checkoutData: {
        mode: 'SANDBOX',
        orderId: providerOrderId,
        amount: input.amount,
        currency: input.currency,
        reference: input.paymentReference,
        description: input.description,
        note: 'Sandbox payment adapter — final confirmation ALWAYS requires a signed server webhook.',
      },
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = computeHmacSignature(rawBody, env.PAYMENT_WEBHOOK_SECRET);
    return timingSafeHexEqual(expected, signature);
  }

  parseWebhook(payload: Record<string, unknown>): VerifiedWebhook {
    const eventType = String(payload.eventType ?? 'payment.unknown');
    const data = (payload.data ?? {}) as Record<string, unknown>;
    let status: VerifiedWebhook['status'] = 'IGNORED';
    if (eventType === 'payment.succeeded') status = 'SUCCESS';
    else if (eventType === 'payment.failed') status = 'FAILED';
    else if (eventType === 'refund.succeeded') status = 'REFUNDED';

    return {
      eventId: String(payload.eventId ?? ''),
      eventType,
      providerOrderId: data.providerOrderId ? String(data.providerOrderId) : undefined,
      providerPaymentId: data.providerPaymentId ? String(data.providerPaymentId) : undefined,
      status,
      gatewayFee: data.gatewayFee !== undefined ? Number(data.gatewayFee) : 0,
      failureReason: data.failureReason ? String(data.failureReason) : undefined,
    };
  }

  async initiateRefund(input: RefundInput): Promise<RefundResult> {
    return {
      providerRefundId: `sbx_ref_${crypto.randomBytes(6).toString('hex')}`,
      status: input.amount > 0 ? 'SUCCESS' : 'FAILED',
    };
  }
}

/**
 * Razorpay live/test adapter (uses Orders REST API & x-razorpay-signature HMAC-SHA256).
 * Requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET.
 */
class RazorpayPaymentProvider implements PaymentProvider {
  public readonly name = 'razorpay';

  private authHeader(): string {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set.');
    }
    return `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`;
  }

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: this.authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: Math.round(input.amount * 100), // minor unit (paise)
        currency: input.currency,
        receipt: input.paymentReference,
        notes: input.metadata ?? {},
      }),
    });
    if (!resp.ok) throw new Error(`Razorpay order creation failed (${resp.status})`);
    const order = (await resp.json()) as { id: string; amount: number; currency: string };
    return {
      provider: this.name,
      providerOrderId: order.id,
      checkoutData: {
        mode: 'RAZORPAY',
        keyId: env.RAZORPAY_KEY_ID,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        description: input.description,
      },
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature || !env.RAZORPAY_WEBHOOK_SECRET) return false;
    const expected = computeHmacSignature(rawBody, env.RAZORPAY_WEBHOOK_SECRET);
    return timingSafeHexEqual(expected, signature);
  }

  parseWebhook(payload: Record<string, unknown>): VerifiedWebhook {
    const eventType = String(payload.event ?? '');
    const entity = ((payload.payload as Record<string, Record<string, Record<string, unknown>>> | undefined)?.payment?.entity ?? {}) as Record<string, unknown>;
    let status: VerifiedWebhook['status'] = 'IGNORED';
    if (eventType === 'payment.captured' || eventType === 'order.paid') status = 'SUCCESS';
    else if (eventType === 'payment.failed') status = 'FAILED';
    else if (eventType === 'refund.processed') status = 'REFUNDED';

    return {
      eventId: String(payload.event_id ?? entity.id ?? ''),
      eventType,
      providerOrderId: entity.order_id ? String(entity.order_id) : undefined,
      providerPaymentId: entity.id ? String(entity.id) : undefined,
      status,
      gatewayFee: entity.fee ? Number(entity.fee) / 100 : 0,
      failureReason: entity.error_description ? String(entity.error_description) : undefined,
    };
  }

  async initiateRefund(input: RefundInput): Promise<RefundResult> {
    const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(input.providerPaymentId)}/refund`, {
      method: 'POST',
      headers: { Authorization: this.authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: Math.round(input.amount * 100), notes: { reason: input.reason } }),
    });
    if (!resp.ok) return { providerRefundId: '', status: 'FAILED' };
    const refund = (await resp.json()) as { id: string; status: string };
    return { providerRefundId: refund.id, status: refund.status === 'processed' ? 'SUCCESS' : 'PROCESSING' };
  }
}

/**
 * Stripe live/test adapter (uses PaymentIntents REST API & stripe-signature header).
 * Requires STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.
 */
class StripePaymentProvider implements PaymentProvider {
  public readonly name = 'stripe';

  private authHeader(): string {
    if (!env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY must be set.');
    return `Bearer ${env.STRIPE_SECRET_KEY}`;
  }

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const form = new URLSearchParams({
      amount: String(Math.round(input.amount * 100)),
      currency: input.currency.toLowerCase(),
      description: input.description,
      'metadata[paymentReference]': input.paymentReference,
    });
    const resp = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: { Authorization: this.authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!resp.ok) throw new Error(`Stripe PaymentIntent creation failed (${resp.status})`);
    const pi = (await resp.json()) as { id: string; client_secret: string; amount: number; currency: string };
    return {
      provider: this.name,
      providerOrderId: pi.id,
      checkoutData: {
        mode: 'STRIPE',
        paymentIntentId: pi.id,
        clientSecret: pi.client_secret,
        amount: pi.amount,
        currency: pi.currency,
      },
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!env.STRIPE_WEBHOOK_SECRET) return false;
    return verifyStripeWebhookHeader(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  }

  parseWebhook(payload: Record<string, unknown>): VerifiedWebhook {
    const eventType = String(payload.type ?? '');
    const obj = ((payload.data as Record<string, Record<string, unknown>> | undefined)?.object ?? {}) as Record<string, unknown>;
    let status: VerifiedWebhook['status'] = 'IGNORED';
    if (eventType === 'payment_intent.succeeded') status = 'SUCCESS';
    else if (eventType === 'payment_intent.payment_failed') status = 'FAILED';
    else if (eventType === 'charge.refunded') status = 'REFUNDED';

    return {
      eventId: String(payload.id ?? ''),
      eventType,
      providerOrderId: obj.id ? String(obj.id) : undefined,
      providerPaymentId: obj.latest_charge ? String(obj.latest_charge) : obj.id ? String(obj.id) : undefined,
      status,
      gatewayFee: 0,
      failureReason: (obj.last_payment_error as { message?: string } | undefined)?.message,
    };
  }

  async initiateRefund(input: RefundInput): Promise<RefundResult> {
    const form = new URLSearchParams({
      payment_intent: input.providerPaymentId,
      amount: String(Math.round(input.amount * 100)),
    });
    const resp = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: { Authorization: this.authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!resp.ok) return { providerRefundId: '', status: 'FAILED' };
    const ref = (await resp.json()) as { id: string; status: string };
    return { providerRefundId: ref.id, status: ref.status === 'succeeded' ? 'SUCCESS' : 'PROCESSING' };
  }
}

export function getPaymentProvider(providerName = env.PAYMENT_PROVIDER): PaymentProvider {
  if (providerName === 'sandbox') return new SandboxPaymentProvider();
  if (providerName === 'razorpay') return new RazorpayPaymentProvider();
  if (providerName === 'stripe') return new StripePaymentProvider();
  throw new Error(`Unsupported payment provider: ${providerName}`);
}
