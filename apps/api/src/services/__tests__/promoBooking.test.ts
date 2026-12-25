import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { prisma } from '../../config/db.js';

const runDb = process.env.RUN_DB_TESTS === 'true';

describe.skipIf(!runDb)('Seasonal Promo Code Checkout Wiring', () => {
  const app = createApp();
  let memberToken = '';
  let propertyId = '';
  let roomTypeId = '';
  let campaignId = '';
  let bookingId = '';
  let promoCode = '';

  beforeAll(async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BRV-SAMPLE-10001', password: process.env.SEED_PASSWORD ?? 'Sample@1234' });
    expect(login.status).toBe(200);
    memberToken = login.body.data.accessToken as string;

    const cat = await prisma.propertyCategory.findFirstOrThrow();
    const stamp = Date.now();
    const prop = await prisma.property.create({
      data: {
        slug: `promo-test-prop-${stamp}`,
        name: 'Promo Test Retreat',
        ownershipType: 'BRINDHAVAN_OWNED',
        categoryId: cat.id,
        description: 'Temporary property for testing promo code wiring.',
        addressLine1: '1 Offer Lane',
        city: 'Kodaikanal',
        state: 'Tamil Nadu',
        maxGuests: 4,
        status: 'PUBLISHED',
      },
    });
    propertyId = prop.id;
    const rt = await prisma.roomType.create({
      data: {
        propertyId: prop.id,
        name: 'Garden Room',
        category: 'ROOM',
        description: 'Garden view room.',
        bedConfiguration: '1 Queen',
        maxAdults: 2,
        maxOccupancy: 2,
        basePrice: 10000,
      },
    });
    roomTypeId = rt.id;
    await prisma.room.create({ data: { propertyId: prop.id, roomTypeId: rt.id, roomNumber: 'G-1' } });

    promoCode = `PROMO${stamp.toString().slice(-6)}`;
    const today = new Date().toISOString().slice(0, 10);
    const future = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    const camp = await prisma.seasonalDiscountCampaign.create({
      data: {
        code: promoCode,
        name: 'Test Festive Offer',
        discountType: 'PERCENT',
        discountValue: 30,
        maxDiscountAmount: 10000,
        minNights: 1,
        stayDateFrom: new Date(`${today}T00:00:00.000Z`),
        stayDateTo: new Date(`${future}T00:00:00.000Z`),
        bookingDateFrom: new Date(`${today}T00:00:00.000Z`),
        bookingDateTo: new Date(`${future}T00:00:00.000Z`),
        propertyId: prop.id,
        stackableWithMembership: false,
        status: 'ACTIVE',
      },
    });
    campaignId = camp.id;
  });

  afterAll(async () => {
    if (bookingId) {
      await prisma.inventoryReservation.deleteMany({ where: { bookingId } });
      await prisma.bookingStatusHistory.deleteMany({ where: { bookingId } });
      await prisma.bookingPolicySnapshot.deleteMany({ where: { bookingId } });
      await prisma.bookingPriceSnapshot.deleteMany({ where: { bookingId } });
      await prisma.bookingItem.deleteMany({ where: { bookingId } });
      await prisma.booking.deleteMany({ where: { id: bookingId } });
    }
    if (campaignId) await prisma.seasonalDiscountCampaign.deleteMany({ where: { id: campaignId } });
    if (propertyId) {
      await prisma.room.deleteMany({ where: { propertyId } });
      await prisma.roomType.deleteMany({ where: { propertyId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
  });

  it('rejects invalid promo code on quote preview', async () => {
    const checkIn = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
    const res = await request(app)
      .post('/api/v1/bookings/quote-preview')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ propertyId, checkInDate: checkIn, checkOutDate: checkOut, items: [{ roomTypeId, roomCount: 1 }], promoCode: 'DOESNOTEXIST' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PROMO_CODE_INVALID');
  });

  it('applies higher seasonal campaign discount and increments usageCount on booking', async () => {
    const checkIn = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);

    const quote = await request(app)
      .post('/api/v1/bookings/quote-preview')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ propertyId, checkInDate: checkIn, checkOutDate: checkOut, items: [{ roomTypeId, roomCount: 1 }], promoCode });
    expect(quote.status).toBe(200);
    expect(quote.body.data.discountMode).toBe('CAMPAIGN');
    expect(quote.body.data.appliedPromoCode).toBe(promoCode);
    expect(quote.body.data.campaignDiscount).toBe(3000);

    const book = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        propertyId,
        bookingType: 'NORMAL_ROOM',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        items: [{ roomTypeId, roomCount: 1, adults: 2, children: 0 }],
        promoCode,
        acceptPolicy: true,
      });
    expect(book.status).toBe(201);
    bookingId = book.body.data.id as string;
    expect(Number(book.body.data.priceSnapshot.discountAmount)).toBe(3000);

    const updated = await prisma.seasonalDiscountCampaign.findUniqueOrThrow({ where: { id: campaignId } });
    expect(updated.usageCount).toBe(1);
  });
});
