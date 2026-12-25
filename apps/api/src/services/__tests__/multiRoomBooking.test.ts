import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { prisma } from '../../config/db.js';

const runDb = process.env.RUN_DB_TESTS === 'true';

describe.skipIf(!runDb)('Multi-Room Continuous Stay Booking', () => {
  const app = createApp();
  let memberToken = '';
  let propertyId = '';
  let roomTypeId = '';
  let bookingId = '';

  beforeAll(async () => {
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'BRV-SAMPLE-10001', password: process.env.SEED_SAMPLE_PASSWORD ?? 'Sample@1234' });
    expect(login.status).toBe(200);
    memberToken = login.body.data.accessToken as string;

    const cat = await prisma.propertyCategory.findFirstOrThrow();
    const stamp = Date.now();
    const prop = await prisma.property.create({
      data: {
        slug: `multi-room-prop-${stamp}`,
        name: 'Multi-Room Test Resort',
        ownershipType: 'BRINDHAVAN_OWNED',
        categoryId: cat.id,
        description: 'Temporary property with 3 physical rooms for multi-room testing.',
        addressLine1: '12 Group Stay Ave',
        city: 'Ooty',
        state: 'Tamil Nadu',
        maxGuests: 12,
        status: 'PUBLISHED',
      },
    });
    propertyId = prop.id;
    const rt = await prisma.roomType.create({
      data: {
        propertyId: prop.id,
        name: 'Family Deluxe',
        category: 'ROOM',
        description: 'Deluxe room for multi-room stays.',
        bedConfiguration: '1 King',
        maxAdults: 2,
        maxChildren: 1,
        maxOccupancy: 3,
        basePrice: 5000,
      },
    });
    roomTypeId = rt.id;
    await prisma.room.createMany({
      data: [
        { propertyId: prop.id, roomTypeId: rt.id, roomNumber: 'M-101' },
        { propertyId: prop.id, roomTypeId: rt.id, roomNumber: 'M-102' },
        { propertyId: prop.id, roomTypeId: rt.id, roomNumber: 'M-103' },
      ],
    });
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
    if (propertyId) {
      await prisma.room.deleteMany({ where: { propertyId } });
      await prisma.roomType.deleteMany({ where: { propertyId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
  });

  it('books 2 rooms x 3 continuous nights in ONE booking and blocks requesting 2 more when only 1 remains', async () => {
    const checkIn = new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10);

    const quote = await request(app)
      .post('/api/v1/bookings/quote-preview')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ propertyId, checkInDate: checkIn, checkOutDate: checkOut, items: [{ roomTypeId, roomCount: 2 }] });
    expect(quote.status).toBe(200);
    expect(quote.body.data.nights).toBe(3);
    expect(quote.body.data.roomSubtotal).toBe(30000); // 2 rooms * 3 nights * 5000

    const book = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        propertyId,
        bookingType: 'MULTIPLE_ROOM',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        items: [{ roomTypeId, roomCount: 2, adults: 4, children: 0 }],
        acceptPolicy: true,
      });
    expect(book.status).toBe(201);
    bookingId = book.body.data.id as string;

    // Exactly 2 distinct physical rooms * 3 nights = 6 reservation rows
    const rows = await prisma.inventoryReservation.findMany({ where: { bookingId, status: 'HELD' } });
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map((r) => r.roomId)).size).toBe(2);

    // Calendar now reports 1 free / 2 booked (LIMITED amber)
    const cal = await request(app).get(`/api/v1/properties/${propertyId}/availability-calendar?month=${checkIn.slice(0, 7)}&roomTypeId=${roomTypeId}`);
    const day = cal.body.data.days.find((d: { date: string }) => d.date === checkIn);
    expect(day.availableUnits).toBe(1);
    expect(day.bookedUnits).toBe(2);
    expect(day.status).toBe('LIMITED');

    // Requesting 2 more rooms fails cleanly 409 INVENTORY_UNAVAILABLE
    const fail = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        propertyId,
        bookingType: 'MULTIPLE_ROOM',
        checkInDate: checkIn,
        checkOutDate: checkOut,
        items: [{ roomTypeId, roomCount: 2, adults: 4, children: 0 }],
        acceptPolicy: true,
      });
    expect(fail.status).toBe(409);
    expect(fail.body.error.code).toBe('INVENTORY_UNAVAILABLE');
  });
});
