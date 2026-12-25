import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { prisma } from '../../config/db.js';

const runDb = process.env.RUN_DB_TESTS === 'true';

describe.skipIf(!runDb)('Admin Locks, Owner Controls, Direct Walk-In Room Allocation & Investor Gate/Calculator', () => {
  const app = createApp();
  let adminToken = '';
  let ownerToken = '';
  let investorToken = '';
  let ownerId = '';
  let investorId = '';
  let propertyId = '';
  let roomTypeId = '';
  let roomId = '';
  let walkInBookingId = '';
  let createdProperty = false;

  beforeAll(async () => {
    const pw = process.env.SEED_SAMPLE_PASSWORD ?? 'Sample@1234';
    const [aLogin, oLogin, iLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ identifier: 'admin@brindhavan.local', password: pw }),
      request(app).post('/api/v1/auth/login').send({ identifier: 'owner@brindhavan.local', password: pw }),
      request(app).post('/api/v1/auth/login').send({ identifier: 'investor@brindhavan.local', password: pw }),
    ]);
    expect(aLogin.status).toBe(200);
    expect(oLogin.status).toBe(200);
    expect(iLogin.status).toBe(200);
    adminToken = aLogin.body.data.accessToken as string;
    ownerToken = oLogin.body.data.accessToken as string;
    investorToken = iLogin.body.data.accessToken as string;

    const owner = await prisma.owner.findFirstOrThrow({ where: { user: { email: 'owner@brindhavan.local' } } });
    ownerId = owner.id;
    const investor = await prisma.investor.findFirstOrThrow({ where: { user: { email: 'investor@brindhavan.local' } } });
    investorId = investor.id;

    const cat = await prisma.propertyCategory.findFirstOrThrow();
    const stamp = Date.now();
    const prop = await prisma.property.create({
      data: {
        slug: `lock-test-prop-${stamp}`,
        name: 'Lock Control Test Villa',
        ownershipType: 'THIRD_PARTY',
        ownerId: owner.id,
        categoryId: cat.id,
        description: 'Temporary property for testing admin/owner locks and direct walk-in room doors.',
        addressLine1: '10 Test Road',
        city: 'Mahabalipuram',
        state: 'Tamil Nadu',
        maxGuests: 6,
        status: 'PUBLISHED',
        isOwnerVisible: true,
        isAdminLocked: false,
      },
    });
    createdProperty = true;
    propertyId = prop.id;

    const rt = await prisma.roomType.create({
      data: {
        propertyId: prop.id,
        name: 'Sea View Room',
        category: 'ROOM',
        description: 'Single test room type.',
        bedConfiguration: '1 King',
        maxAdults: 2,
        maxOccupancy: 2,
        basePrice: 5000,
      },
    });
    roomTypeId = rt.id;

    const rm = await prisma.room.create({
      data: { propertyId: prop.id, roomTypeId: rt.id, roomNumber: 'W-201', operationalStatus: 'AVAILABLE', isActive: true },
    });
    roomId = rm.id;
  });

  afterAll(async () => {
    // Restore global Investor Portal & sample investor status
    await prisma.systemSetting.upsert({
      where: { key: 'investment_module_enabled' },
      update: { valueJson: true },
      create: { key: 'investment_module_enabled', valueJson: true, category: 'investment', description: 'Restore' },
    });
    if (investorId) {
      await prisma.investor.update({ where: { id: investorId }, data: { status: 'APPROVED', rejectionReason: null } });
    }
    if (walkInBookingId) {
      await prisma.inventoryReservation.deleteMany({ where: { bookingId: walkInBookingId } });
      await prisma.bookingStatusHistory.deleteMany({ where: { bookingId: walkInBookingId } });
      await prisma.bookingPriceSnapshot.deleteMany({ where: { bookingId: walkInBookingId } });
      await prisma.bookingGuest.deleteMany({ where: { bookingId: walkInBookingId } });
      await prisma.bookingItem.deleteMany({ where: { bookingId: walkInBookingId } });
      await prisma.booking.deleteMany({ where: { id: walkInBookingId } });
    }
    if (createdProperty && propertyId) {
      await prisma.auditLog.deleteMany({ where: { entityId: propertyId } });
      await prisma.room.deleteMany({ where: { propertyId } });
      await prisma.roomType.deleteMany({ where: { propertyId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
    void ownerId;
  });

  it('Admin property lock overrides Owner visibility & room price edits', async () => {
    // Initially visible publicly
    const pubBefore = await request(app).get(`/api/v1/properties/${propertyId}`);
    expect(pubBefore.status).toBe(200);

    // Admin locks property
    const lockRes = await request(app)
      .patch(`/api/v1/admin/properties/${propertyId}/lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isAdminLocked: true, reason: 'Inspection hold' });
    expect(lockRes.status).toBe(200);

    // Hidden from public
    const pubLocked = await request(app).get(`/api/v1/properties/${propertyId}`);
    expect(pubLocked.status).toBe(404);

    // Owner CANNOT turn visibility back ON while Admin-locked
    const ownerVisTry = await request(app)
      .patch(`/api/v1/owners/properties/${propertyId}/visibility`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isOwnerVisible: true });
    expect(ownerVisTry.status).toBe(403);
    expect(ownerVisTry.body.error.code).toBe('ADMIN_LOCKED');

    // Owner CANNOT edit room price while property is Admin-locked
    const ownerPriceTry = await request(app)
      .patch(`/api/v1/properties/${propertyId}/room-types/${roomTypeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ basePrice: 7500 });
    expect(ownerPriceTry.status).toBe(403);
    expect(ownerPriceTry.body.error.code).toBe('ADMIN_LOCKED');

    // Admin unlocks property -> Owner can now edit price & toggle visibility
    const unlockRes = await request(app)
      .patch(`/api/v1/admin/properties/${propertyId}/lock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isAdminLocked: false });
    expect(unlockRes.status).toBe(200);

    const priceOk = await request(app)
      .patch(`/api/v1/properties/${propertyId}/room-types/${roomTypeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ basePrice: 6500 });
    expect(priceOk.status).toBe(200);
    expect(Number(priceOk.body.data.basePrice)).toBe(6500);
  });

  it('Owner allocates specific physical room W-201 for direct walk-in, blocks double booking, then releases it', async () => {
    const checkIn = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 16 * 86400000).toISOString().slice(0, 10);

    const wRes = await request(app)
      .post('/api/v1/operations/walk-in')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        propertyId,
        roomTypeId,
        roomId,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        guestName: 'Direct Walk-In Guest',
        adults: 2,
        walkInIdType: 'Aadhaar',
        walkInIdRef: '123456789012',
        paymentReceiptRef: 'CASH-201',
      });
    expect(wRes.status).toBe(201);
    walkInBookingId = wRes.body.data.id as string;

    // Duplicate booking for the exact same room door & overlapping dates MUST fail 409!
    const dupRes = await request(app)
      .post('/api/v1/operations/walk-in')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        propertyId,
        roomTypeId,
        roomId,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        guestName: 'Second Guest',
        adults: 2,
        walkInIdType: 'Passport',
        walkInIdRef: 'P9876543',
        paymentReceiptRef: 'UPI-202',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('INVENTORY_UNAVAILABLE');

    // Public availability confirms 0 available units!
    const avail = await request(app).get(`/api/v1/properties/${propertyId}/availability?checkIn=${checkIn}&checkOut=${checkOut}`);
    expect(avail.status).toBe(200);
    expect(avail.body.data.roomTypes[0].availableUnits).toBe(0);

    // Monthly BookMyShow-style calendar MUST mark checkIn night FULL (red) and return full month
    const monthStr = checkIn.slice(0, 7);
    const cal = await request(app).get(`/api/v1/properties/${propertyId}/availability-calendar?month=${monthStr}&roomTypeId=${roomTypeId}`);
    expect(cal.status).toBe(200);
    const bookedDay = cal.body.data.days.find((d: { date: string }) => d.date === checkIn);
    expect(bookedDay?.status).toBe('FULL');
    expect(bookedDay?.availableUnits).toBe(0);

    // Owner releases walk-in -> room immediately re-opens!
    const rel = await request(app)
      .post(`/api/v1/operations/walk-in/${walkInBookingId}/release`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(rel.status).toBe(200);

    const calAfter = await request(app).get(`/api/v1/properties/${propertyId}/availability-calendar?month=${monthStr}&roomTypeId=${roomTypeId}`);
    const freeDay = calAfter.body.data.days.find((d: { date: string }) => d.date === checkIn);
    expect(freeDay?.status).toBe('AVAILABLE');
    expect(freeDay?.availableUnits).toBe(1);

    const availAfter = await request(app).get(`/api/v1/properties/${propertyId}/availability?checkIn=${checkIn}&checkOut=${checkOut}`);
    expect(availAfter.status).toBe(200);
    expect(availAfter.body.data.roomTypes[0].availableUnits).toBe(1);
  });

  it('Gates Investor Portal strictly by Admin approval & global switch, and computes exact interest dates', async () => {
    // Approved investor CAN run live calculator
    const calc = await request(app)
      .post('/api/v1/investors/calculator')
      .set('Authorization', `Bearer ${investorToken}`)
      .send({
        principalAmount: 100000,
        annualRatePercent: 10,
        durationMonths: 12,
        paymentFrequency: 'MONTHLY',
        startDate: '2026-01-01',
      });
    expect(calc.status).toBe(200);
    expect(calc.body.data.totalInterest).toBe(10000);
    expect(calc.body.data.maturityDate).toBe('2027-01-01');
    expect(calc.body.data.schedule).toHaveLength(12);

    // Admin locks individual investor -> investor blocked 403 INVESTOR_NOT_APPROVED
    const lockInv = await request(app)
      .post(`/api/v1/admin/investors/${investorId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED', reason: 'Manual review lock' });
    expect(lockInv.status).toBe(200);

    const blockedDash = await request(app)
      .get('/api/v1/investors/dashboard')
      .set('Authorization', `Bearer ${investorToken}`);
    expect(blockedDash.status).toBe(403);
    expect(blockedDash.body.error.code).toBe('INVESTOR_NOT_APPROVED');

    // Admin re-approves investor, then pauses ENTIRE Investor Portal -> investor blocked 403, Admin still OK!
    await request(app)
      .post(`/api/v1/admin/investors/${investorId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED' });

    const pauseAll = await request(app)
      .post('/api/v1/admin/investors/portal-status')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ investmentModuleEnabled: false });
    expect(pauseAll.status).toBe(200);

    const invBlockedGlobal = await request(app)
      .get('/api/v1/investors/dashboard')
      .set('Authorization', `Bearer ${investorToken}`);
    expect(invBlockedGlobal.status).toBe(403);

    const adminCalcStillOk = await request(app)
      .post('/api/v1/investors/calculator')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ principalAmount: 50000, annualRatePercent: 12, durationMonths: 6, paymentFrequency: 'QUARTERLY', startDate: '2026-01-01' });
    expect(adminCalcStillOk.status).toBe(200);
    expect(adminCalcStillOk.body.data.totalInterest).toBe(3000);
    expect(adminCalcStillOk.body.data.schedule).toHaveLength(2);
  });
});
