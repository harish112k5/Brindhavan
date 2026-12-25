import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { prisma } from '../../config/db.js';

const runDb = process.env.RUN_DB_TESTS === 'true';

describe.skipIf(!runDb)('Owner & Investor Assigned Membership + ID/Phone Login', () => {
  const app = createApp();
  let adminToken = '';
  let planId = '';
  let planDiscount = 0;

  let otherPropId = '';
  let otherRoomTypeId = '';

  let ownerUserId = '';
  let ownerId = '';
  let ownerPhone = '';
  let ownerEmail = '';
  let ownerMembershipNumber = '';
  let ownerToken = '';
  let ownerOwnPropId = '';
  let ownerOwnRoomTypeId = '';

  let investorUserId = '';
  let investorId = '';
  let investorPhone = '';
  let investorCode = '';
  let investorMembershipNumber = '';
  let investorToken = '';

  const bookingIds: string[] = [];
  const purchaseIds: string[] = [];
  const assignedMembershipIds: string[] = [];

  const testPassword = 'PartnerPassword@123';

  beforeAll(async () => {
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'admin@brindhavan.local', password: process.env.SEED_PASSWORD ?? 'Sample@1234' });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.accessToken as string;

    const plan = await prisma.membershipPlan.findFirstOrThrow({
      where: { isActive: true, deletedAt: null },
      orderBy: { bookingDiscountPercent: 'desc' },
    });
    planId = plan.id;
    planDiscount = Number(plan.bookingDiscountPercent);

    const cat = await prisma.propertyCategory.findFirstOrThrow();
    const stamp = Date.now();

    // Another location's published property (Brindhavan-owned)
    const otherProp = await prisma.property.create({
      data: {
        slug: `partner-stay-other-${stamp}`,
        name: 'Other Location Resort',
        ownershipType: 'BRINDHAVAN_OWNED',
        categoryId: cat.id,
        description: 'Property at another location for testing Owner/Investor member bookings.',
        addressLine1: '10 Coastal Road',
        city: 'Mahabalipuram',
        state: 'Tamil Nadu',
        maxGuests: 6,
        status: 'PUBLISHED',
      },
    });
    otherPropId = otherProp.id;
    const otherRt = await prisma.roomType.create({
      data: {
        propertyId: otherProp.id,
        name: 'Ocean Suite',
        category: 'SUITE',
        description: 'Suite available to assigned members.',
        bedConfiguration: '1 King',
        maxAdults: 2,
        maxOccupancy: 3,
        basePrice: 8000,
      },
    });
    otherRoomTypeId = otherRt.id;
    await prisma.room.createMany({
      data: [
        { propertyId: otherProp.id, roomTypeId: otherRt.id, roomNumber: 'O-101' },
        { propertyId: otherProp.id, roomTypeId: otherRt.id, roomNumber: 'O-102' },
      ],
    });

    // Register a Property Owner user
    ownerEmail = `owner_mem_${stamp}@example.test`;
    ownerPhone = `+9177777${stamp.toString().slice(-5)}`;
    const oReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Partner Owner', email: ownerEmail, phone: ownerPhone, password: testPassword });
    expect(oReg.status).toBe(201);
    ownerUserId = oReg.body.data.user.id as string;

    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { code: 'OWNER' } });
    await prisma.userRole.create({ data: { userId: ownerUserId, roleId: ownerRole.id } });
    const owner = await prisma.owner.create({
      data: { userId: ownerUserId, ownerType: 'INDIVIDUAL', address: 'Ooty Hills', status: 'APPROVED' },
    });
    ownerId = owner.id;

    // Owner's own published property (used to confirm self-booking restriction)
    const ownProp = await prisma.property.create({
      data: {
        slug: `partner-own-prop-${stamp}`,
        name: 'Partner Own Villa',
        ownershipType: 'THIRD_PARTY',
        ownerId: owner.id,
        categoryId: cat.id,
        description: 'Owner own property.',
        addressLine1: '5 Hilltop',
        city: 'Ooty',
        state: 'Tamil Nadu',
        maxGuests: 4,
        status: 'PUBLISHED',
      },
    });
    ownerOwnPropId = ownProp.id;
    const ownRt = await prisma.roomType.create({
      data: {
        propertyId: ownProp.id,
        name: 'Villa Room',
        category: 'ROOM',
        description: 'Own villa room.',
        bedConfiguration: '1 King',
        maxAdults: 2,
        maxOccupancy: 2,
        basePrice: 6000,
      },
    });
    ownerOwnRoomTypeId = ownRt.id;
    await prisma.room.create({ data: { propertyId: ownProp.id, roomTypeId: ownRt.id, roomNumber: 'V-1' } });

    // Register an Investor user
    const investorEmail = `inv_mem_${stamp}@example.test`;
    investorPhone = `+9166666${stamp.toString().slice(-5)}`;
    investorCode = `INV-T-${stamp.toString().slice(-6)}`;
    const iReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Partner Investor', email: investorEmail, phone: investorPhone, password: testPassword });
    expect(iReg.status).toBe(201);
    investorUserId = iReg.body.data.user.id as string;

    const invRole = await prisma.role.findUniqueOrThrow({ where: { code: 'INVESTOR' } });
    await prisma.userRole.create({ data: { userId: investorUserId, roleId: invRole.id } });
    const inv = await prisma.investor.create({
      data: {
        userId: investorUserId,
        investorCode,
        address: 'Coimbatore',
        status: 'APPROVED',
      },
    });
    investorId = inv.id;
  });

  afterAll(async () => {
    for (const bId of bookingIds) {
      await prisma.inventoryReservation.deleteMany({ where: { bookingId: bId } });
      await prisma.bookingStatusHistory.deleteMany({ where: { bookingId: bId } });
      await prisma.bookingPolicySnapshot.deleteMany({ where: { bookingId: bId } });
      await prisma.bookingPriceSnapshot.deleteMany({ where: { bookingId: bId } });
      await prisma.bookingGuest.deleteMany({ where: { bookingId: bId } });
      await prisma.bookingItem.deleteMany({ where: { bookingId: bId } });
      await prisma.booking.deleteMany({ where: { id: bId } });
    }
    if (otherPropId) {
      await prisma.room.deleteMany({ where: { propertyId: otherPropId } });
      await prisma.roomType.deleteMany({ where: { propertyId: otherPropId } });
      await prisma.property.deleteMany({ where: { id: otherPropId } });
    }
    if (ownerOwnPropId) {
      await prisma.room.deleteMany({ where: { propertyId: ownerOwnPropId } });
      await prisma.roomType.deleteMany({ where: { propertyId: ownerOwnPropId } });
      await prisma.property.deleteMany({ where: { id: ownerOwnPropId } });
    }
    for (const uid of [ownerUserId, investorUserId].filter(Boolean)) {
      const mems = await prisma.membership.findMany({ where: { userId: uid }, select: { id: true, purchaseId: true } });
      for (const m of mems) {
        await prisma.membershipHistory.deleteMany({ where: { membershipId: m.id } });
        await prisma.membership.delete({ where: { id: m.id } });
        purchaseIds.push(m.purchaseId);
      }
      await prisma.notification.deleteMany({ where: { userId: uid } });
      await prisma.auditLog.deleteMany({ where: { actorId: uid } });
      await prisma.refreshToken.deleteMany({ where: { userId: uid } });
      await prisma.userSession.deleteMany({ where: { userId: uid } });
      await prisma.userRole.deleteMany({ where: { userId: uid } });
    }
    for (const pid of purchaseIds) {
      await prisma.membershipPlanSnapshot.deleteMany({ where: { purchaseId: pid } });
      await prisma.membershipPurchase.deleteMany({ where: { id: pid } });
    }
    if (ownerId) await prisma.owner.deleteMany({ where: { id: ownerId } });
    if (investorId) await prisma.investor.deleteMany({ where: { id: investorId } });
    if (assignedMembershipIds.length) {
      await prisma.auditLog.deleteMany({
        where: {
          entityType: 'membership',
          entityId: { in: assignedMembershipIds },
        },
      });
    }
    for (const uid of [ownerUserId, investorUserId].filter(Boolean)) {
      await prisma.user.deleteMany({ where: { id: uid } });
    }
  });

  it('Admin assigns complimentary membership to Owner & Investor while preserving their roles', async () => {
    const ownerRes = await request(app)
      .post('/api/v1/admin/memberships/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        userId: ownerUserId,
        planId,
        isComplimentary: true,
        reason: 'Partner owner complimentary stay offer',
      });
    expect(ownerRes.status).toBe(201);
    assignedMembershipIds.push(ownerRes.body.data.id as string);
    ownerMembershipNumber = ownerRes.body.data.membershipNumber as string;
    expect(ownerMembershipNumber).toMatch(/^BRV-M-/);
    expect(ownerRes.body.data.qrVerificationToken).toBeTruthy();

    const invRes = await request(app)
      .post('/api/v1/admin/memberships/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        userId: investorUserId,
        planId,
        isComplimentary: true,
        reason: 'Investor complimentary stay privilege',
      });
    expect(invRes.status).toBe(201);
    assignedMembershipIds.push(invRes.body.data.id as string);
    investorMembershipNumber = invRes.body.data.membershipNumber as string;
    expect(investorMembershipNumber).toMatch(/^BRV-M-/);
  });

  it('Owner logs in with phone number and Investor logs in with investorCode & membershipNumber', async () => {
    // Owner phone login
    const phoneLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: ownerPhone, password: testPassword });
    expect(phoneLogin.status).toBe(200);
    expect(phoneLogin.body.data.user.roles).toContain('OWNER');
    expect(phoneLogin.body.data.user.roles).toContain('MEMBER');
    ownerToken = phoneLogin.body.data.accessToken as string;

    // Owner wrong password rejected
    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: ownerMembershipNumber, password: 'WrongPassword@1' });
    expect(badLogin.status).toBe(401);

    // Investor code login
    const invCodeLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: investorCode, password: testPassword });
    expect(invCodeLogin.status).toBe(200);
    expect(invCodeLogin.body.data.user.roles).toContain('INVESTOR');
    expect(invCodeLogin.body.data.user.roles).toContain('MEMBER');

    // Investor membershipNumber login
    const invMemLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: investorMembershipNumber, password: testPassword });
    expect(invMemLogin.status).toBe(200);
    investorToken = invMemLogin.body.data.accessToken as string;
  });

  it('Assigned Owner & Investor book rooms at another location with member discount applied', async () => {
    const checkIn = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);

    const oBook = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        propertyId: otherPropId,
        bookingType: 'NORMAL_ROOM',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        acceptPolicy: true,
        items: [{ roomTypeId: otherRoomTypeId, roomCount: 1, adults: 2, children: 0 }],
      });
    expect(oBook.status).toBe(201);
    bookingIds.push(oBook.body.data.id as string);
    expect(Number(oBook.body.data.priceSnapshot.discountPercent)).toBe(planDiscount);

    const iBook = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${investorToken}`)
      .send({
        propertyId: otherPropId,
        bookingType: 'NORMAL_ROOM',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        acceptPolicy: true,
        items: [{ roomTypeId: otherRoomTypeId, roomCount: 1, adults: 2, children: 0 }],
      });
    expect(iBook.status).toBe(201);
    bookingIds.push(iBook.body.data.id as string);
    expect(Number(iBook.body.data.priceSnapshot.discountPercent)).toBe(planDiscount);

    // Confirm database allocated 2 distinct physical room night locks (4 night rows total)
    const heldRows = await prisma.inventoryReservation.count({
      where: { bookingId: { in: bookingIds }, status: 'HELD' },
    });
    expect(heldRows).toBe(4);

    // Owner self-booking stays blocked by default when ALLOW_OWNER_SELF_BOOKING=false
    const selfBook = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        propertyId: ownerOwnPropId,
        bookingType: 'NORMAL_ROOM',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        acceptPolicy: true,
        items: [{ roomTypeId: ownerOwnRoomTypeId, roomCount: 1, adults: 2, children: 0 }],
      });
    expect(selfBook.status).toBe(403);
  });
});
