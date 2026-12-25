import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';

const app = createApp();

describe('API Security & Contract Integration Tests', () => {
  it('rejects unauthenticated access to protected endpoints with 401', async () => {
    const endpoints = [
      { method: 'get' as const, path: '/api/v1/membership/me' },
      { method: 'get' as const, path: '/api/v1/bookings/me' },
      { method: 'post' as const, path: '/api/v1/bookings' },
      { method: 'get' as const, path: '/api/v1/owners/properties' },
      { method: 'get' as const, path: '/api/v1/admin/dashboard' },
      { method: 'post' as const, path: '/api/v1/uploads/presign' },
      { method: 'get' as const, path: '/api/v1/notifications' },
    ];

    for (const ep of endpoints) {
      const res = await request(app)[ep.method](ep.path).send({});
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('rejects forged payment webhooks with invalid HMAC signature', async () => {
    const res = await request(app)
      .post('/api/v1/payments/webhooks/sandbox')
      .set('x-webhook-signature', 'forged_invalid_signature')
      .send({ eventId: 'evt_forged_1', eventType: 'payment.succeeded', data: { providerOrderId: 'sbx_fake' } });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('validates public callback enquiry input cleanly', async () => {
    const res = await request(app).post('/api/v1/support/callbacks').send({ fullName: 'A', phone: '12' });
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns clean 404 envelope without leaking internal errors', async () => {
    const res = await request(app).get('/api/v1/non-existent-route');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.body.requestId).toBeTruthy();
  });

  it('serves OpenAPI specification documenting Owner, Membership, and Controlled Investor modules', async () => {
    const res = await request(app).get('/api/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    const paths = Object.keys(res.body.paths || {});
    expect(paths.length).toBeGreaterThan(35);
    expect(paths).toContain('/owners/dashboard');
    expect(paths).toContain('/investors/plans');
    expect(paths).toContain('/investors/investments');
    expect(paths).toContain('/admin/security-events');
  });

  it('rejects unauthenticated access to Investor endpoints with 401', async () => {
    for (const path of ['/api/v1/investors/dashboard', '/api/v1/investors/investments', '/api/v1/admin/investors']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
    }
  });

  it('enforces Cache-Control private, no-store on authenticated/private endpoints', async () => {
    const res = await request(app).get('/api/v1/bookings/me');
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('exposes /discounts/active publicly with cache header', async () => {
    const res = await request(app).get('/api/v1/discounts/active');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('public');
  });
});
