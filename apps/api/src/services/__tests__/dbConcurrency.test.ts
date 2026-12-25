import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { computeHmacSignature } from '../payment/adapter.js';

const runDb = process.env.RUN_DB_TESTS === 'true';

describe.skipIf(!runDb)('Live PostgreSQL Concurrency, Membership & Webhook Integration', () => {
  const app = createApp();
  let propertyId = '';
  let singleRoomTypeId = '';
  let singleRoomId = '';
  let member1Token = '';
  let member2Token = '';
  const createdBookingIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdPurchaseIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdWebhookIds: string[] = [];

  beforeAll(async () => {
    const cat = await prisma.propertyCategory.findFirstOrThrow();
    const slug = `concurrency-test-${Date.now()}`;
    const prop = await prisma.property.create({
      data: {
        slug,
        name: 'Concurrency Test Villa',
        ownershipType: 'BRINDHAVAN_OWNED',
        categoryId: cat.id,
        description: 'Temporary test property used to verify zero double booking under parallel load.',
        addressLine1: '1 Test Beach',
        city: 'Chennai',
        state: 'Tamil Nadu',
        maxGuests: 4,
        status: 'PUBLISHED',
      },
    });
    propertyId = prop.id;

    const rt = await prisma.roomType.create({
      data: {
        propertyId: prop.id,
        name: 'Single Last Room',
        category: 'ROOM',
        description: 'Only ONE physical unit exists for concurrency testing.',
        bedConfiguration: '1 King',
        maxAdults: 2,
        maxOccupancy: 2,
        basePrice: 5000,
      },
    });
    singleRoomTypeId = rt.id;

    const room = await prisma.room.create({
      data: { propertyId: prop.id, roomTypeId: rt.id, roomNumber: 'LAST-1' },
    });
    singleRoomId = room.id;

    // Register 2 brand-new users and activate individual memberships via real signed webhooks!
    const plan = await prisma.membershipPlan.findFirstOrThrow({ where: { isActive: true } });
    for (const idx of [1, 2]) {
      const email = `conc_test_${Date.now()}_${idx}@example.test`;
      const reg = await request(app)
        .post('/api/v1/auth/register')
        .send({ fullName: `Test Member ${idx}`, email, phone: `+91888888${Date.now().toString().slice(-3)}${idx}`, password: 'TestPassword@123' });
      expect(reg.status).toBe(201);
      const token = reg.body.data.accessToken as string;
      const userId = reg.body.data.user.id as string;
      createdUserIds.push(userId);
      if (idx === 1) member1Token = token;
      else member2Token = token;

      const mp = await request(app).post('/api/v1/membership/purchase').set('Authorization', `Bearer ${token}`).send({ planId: plan.id });
      expect(mp.status).toBe(201);
      createdPurchaseIds.push(mp.body.data.id);

      const pay = await request(app)
        .post('/api/v1/payments/initiate')
        .set('Authorization', `Bearer ${token}`)
        .send({ purpose: 'MEMBERSHIP_PURCHASE', membershipPurchaseId: mp.body.data.id });
      expect(pay.status).toBe(201);
      createdPaymentIds.push(pay.body.data.payment.id);

      const eventId = `evt_conc_${Date.now()}_${idx}`;
      createdWebhookIds.push(eventId);
      const bodyStr = JSON.stringify({
        eventId,
        eventType: 'payment.succeeded',
        data: { providerOrderId: pay.body.data.payment.providerOrderId, providerPaymentId: `pay_${idx}`, gatewayFee: 0 },
      });
      const sig = computeHmacSignature(Buffer.from(bodyStr), env.PAYMENT_WEBHOOK_SECRET);

      const wh = await request(app)
        .post('/api/v1/payments/webhooks/sandbox')
        .set('Content-Type', 'application/json')
        .set('x-webhook-signature', sig)
        .send(bodyStr);
      expect(wh.status).toBe(200);

      // Re-deliver same webhook -> MUST be idempotent no-op!
      const dup = await request(app)
        .post('/api/v1/payments/webhooks/sandbox')
        .set('Content-Type', 'application/json')
        .set('x-webhook-signature', sig)
        .send(bodyStr);
      expect(dup.status).toBe(200);
      expect(dup.body.data.idempotentDuplicate).toBe(true);
    }
  });

  afterAll(async () => {
    await prisma.financialLedgerEntry.deleteMany({ where: { propertyId } });
    if (createdPaymentIds.length) {
      await prisma.financialLedgerEntry.deleteMany({ where: { paymentId: { in: createdPaymentIds } } });
      await prisma.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
    }
    if (createdWebhookIds.length) {
      await prisma.paymentWebhookEvent.deleteMany({ where: { providerEventId: { in: createdWebhookIds } } });
    }
    if (createdBookingIds.length) {
      await prisma.inventoryReservation.deleteMany({ where: { bookingId: { in: createdBookingIds } } });
      await prisma.booking.deleteMany({ where: { id: { in: createdBookingIds } } });
    }
    await prisma.room.deleteMany({ where: { id: singleRoomId } });
    await prisma.roomType.deleteMany({ where: { id: singleRoomTypeId } });
    await prisma.property.deleteMany({ where: { id: propertyId } });
    for (const uid of createdUserIds) {
      await prisma.membership.deleteMany({ where: { userId: uid } });
      await prisma.membershipPurchase.deleteMany({ where: { userId: uid } });
      await prisma.auditLog.deleteMany({ where: { actorId: uid } });
      await prisma.notification.deleteMany({ where: { userId: uid } });
      await prisma.user.deleteMany({ where: { id: uid } });
    }
    await prisma.$disconnect();
  });

  it('prevents double-booking when 2 active members book the LAST physical room simultaneously', async () => {
    const checkIn = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const payload = {
      propertyId,
      checkInDate: checkIn,
      checkOutDate: checkOut,
      bookingType: 'NORMAL_ROOM',
      items: [{ roomTypeId: singleRoomTypeId, roomCount: 1, adults: 2, children: 0 }],
      acceptPolicy: true,
    };

    const [res1, res2] = await Promise.all([
      request(app).post('/api/v1/bookings').set('Authorization', `Bearer ${member1Token}`).send(payload),
      request(app).post('/api/v1/bookings').set('Authorization', `Bearer ${member2Token}`).send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort();
    for (const r of [res1, res2]) {
      if (r.status === 201 && r.body.data?.id) createdBookingIds.push(r.body.data.id);
    }

    // CRITICAL ASSERTION: strictly ONE wins (201), strictly ONE rejected cleanly (409)
    expect(statuses).toEqual([201, 409]);
    const winner = res1.status === 201 ? res1 : res2;
    const loser = res1.status === 409 ? res1 : res2;
    expect(loser.body.error.code).toBe('INVENTORY_UNAVAILABLE');

    // Confirm database actually holds exactly 2 night rows (for [checkIn, checkOut)) on that room
    const nightRows = await prisma.inventoryReservation.count({
      where: { bookingId: winner.body.data.id, status: 'HELD' },
    });
    expect(nightRows).toBe(2);
  });

  it('blocks a user WITHOUT an active membership from creating a booking', async () => {
    const email = `nomember_${Date.now()}@example.test`;
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'No Membership User', email, phone: `+91777777${Date.now().toString().slice(-4)}`, password: 'TestPassword@123' });
    expect(reg.status).toBe(201);
    createdUserIds.push(reg.body.data.user.id);

    const checkIn = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const res = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${reg.body.data.accessToken}`)
      .send({
        propertyId,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        bookingType: 'NORMAL_ROOM',
        items: [{ roomTypeId: singleRoomTypeId, roomCount: 1, adults: 2, children: 0 }],
        acceptPolicy: true,
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
