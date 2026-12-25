import { Prisma, ReservationStatus } from '@prisma/client';
import { prisma } from '../config/db.js';
import { expandStayNights } from '../common/date.js';
import { Errors } from '../common/errors.js';

/**
 * Releases expired HELD inventory reservations and transitions their unpaid bookings to EXPIRED.
 */
export async function releaseExpiredHolds(now = new Date()): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const expiredReservations = await tx.inventoryReservation.updateMany({
      where: {
        status: ReservationStatus.HELD,
        holdExpiresAt: { lt: now },
      },
      data: {
        status: ReservationStatus.EXPIRED,
      },
    });

    const expiredBookings = await tx.booking.findMany({
      where: {
        status: 'PAYMENT_PENDING',
        holdExpiresAt: { lt: now },
      },
      select: { id: true },
    });

    for (const b of expiredBookings) {
      await tx.booking.update({
        where: { id: b.id },
        data: { status: 'EXPIRED' },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: b.id,
          fromStatus: 'PAYMENT_PENDING',
          toStatus: 'EXPIRED',
          reason: 'Temporary inventory hold expired before verified payment',
        },
      });
    }

    return expiredReservations.count;
  });
}

/**
 * Checks real-time room availability for each room type at a property for [checkIn, checkOut).
 * Ignores HELD rows whose holdExpiresAt is already in the past.
 */
export async function getPropertyAvailability(propertyId: string, checkInStr: string, checkOutStr: string) {
  const nights = expandStayNights(checkInStr, checkOutStr);
  const now = new Date();

  const roomTypes = await prisma.roomType.findMany({
    where: { propertyId, isActive: true, isAdminLocked: false, deletedAt: null },
    include: {
      rooms: {
        where: { isActive: true, isAdminLocked: false, deletedAt: null },
        select: { id: true, roomNumber: true, operationalStatus: true },
      },
      seasonalRates: {
        where: { isActive: true },
      },
    },
  });

  const reserved = await prisma.inventoryReservation.findMany({
    where: {
      propertyId,
      stayDate: { in: nights },
      OR: [
        { status: { in: ['CONFIRMED', 'BLOCKED'] } },
        { status: 'HELD', holdExpiresAt: { gt: now } },
      ],
    },
    select: { roomId: true, stayDate: true },
  });

  const unavailableRoomIds = new Set(reserved.map((r) => r.roomId));

  return {
    nightsCount: nights.length,
    checkInDate: checkInStr,
    checkOutDate: checkOutStr,
    roomTypes: roomTypes.map((rt) => {
      const availableRooms = rt.rooms.filter(
        (room) => !unavailableRoomIds.has(room.id) && room.operationalStatus !== 'MAINTENANCE',
      );
      return {
        roomTypeId: rt.id,
        name: rt.name,
        category: rt.category,
        maxOccupancy: rt.maxOccupancy,
        maxAdults: rt.maxAdults,
        maxChildren: rt.maxChildren,
        basePrice: Number(rt.basePrice),
        weekendPrice: rt.weekendPrice ? Number(rt.weekendPrice) : null,
        totalUnits: rt.rooms.length,
        availableUnits: availableRooms.length,
        instantBookable: rt.instantBookable,
      };
    }),
    entirePropertyAvailable: roomTypes.every((rt) =>
      rt.rooms.every((room) => !unavailableRoomIds.has(room.id) && room.operationalStatus !== 'MAINTENANCE'),
    ),
  };
}

/**
 * Inside a PostgreSQL transaction, atomically locks and reserves physical rooms for [checkIn, checkOut).
 * Uses FOR UPDATE SKIP LOCKED ordered by room id to prevent deadlocks and double-booking.
 */
export async function lockAndHoldRooms(
  tx: Prisma.TransactionClient,
  params: {
    propertyId: string;
    bookingId: string;
    nights: Date[];
    holdExpiresAt: Date;
    entireProperty: boolean;
    requests: { roomTypeId: string; roomCount: number }[];
  },
): Promise<string[]> {
  // First clear any expired holds for these dates inside the transaction so rooms can be reclaimed cleanly
  await tx.inventoryReservation.updateMany({
    where: {
      propertyId: params.propertyId,
      stayDate: { in: params.nights },
      status: ReservationStatus.HELD,
      holdExpiresAt: { lt: new Date() },
    },
    data: { status: ReservationStatus.EXPIRED },
  });

  const nightIsoList = params.nights.map((d) => d.toISOString().slice(0, 10));
  const lockedRoomIds: string[] = [];

  if (params.entireProperty) {
    const allRooms = await tx.room.findMany({
      where: { propertyId: params.propertyId, isActive: true, isAdminLocked: false, deletedAt: null },
      select: { id: true, operationalStatus: true },
      orderBy: { id: 'asc' },
    });
    if (allRooms.length === 0) {
      throw Errors.conflict('INVENTORY_UNAVAILABLE', 'This property has no active bookable rooms.');
    }
    if (allRooms.some((r) => r.operationalStatus === 'MAINTENANCE')) {
      throw Errors.conflict('INVENTORY_UNAVAILABLE', 'One or more units at this property are under maintenance.');
    }
    const existing = await tx.inventoryReservation.findFirst({
      where: {
        propertyId: params.propertyId,
        stayDate: { in: params.nights },
        status: { in: ['HELD', 'CONFIRMED', 'BLOCKED'] },
      },
    });
    if (existing) {
      throw Errors.conflict('INVENTORY_UNAVAILABLE', 'Entire property is not available for all selected nights.');
    }
    for (const r of allRooms) lockedRoomIds.push(r.id);
  } else {
    for (const reqItem of params.requests) {
      // Lock candidate physical room rows safely
      const candidates = await tx.$queryRaw<{ id: string }[]>`
        SELECT r.id
        FROM rooms r
        WHERE r.property_id = ${params.propertyId}::uuid
          AND r.room_type_id = ${reqItem.roomTypeId}::uuid
          AND r.is_active = true
          AND r.is_admin_locked = false
          AND r.deleted_at IS NULL
          AND r.operational_status <> 'MAINTENANCE'
          AND NOT EXISTS (
            SELECT 1 FROM inventory_reservations ir
            WHERE ir.room_id = r.id
              AND ir.stay_date = ANY(${nightIsoList}::date[])
              AND ir.status IN ('HELD', 'CONFIRMED', 'BLOCKED')
          )
        ORDER BY r.id ASC
        LIMIT ${reqItem.roomCount}
        FOR UPDATE OF r SKIP LOCKED
      `;

      if (candidates.length < reqItem.roomCount) {
        throw Errors.conflict(
          'INVENTORY_UNAVAILABLE',
          'Requested number of rooms is no longer available for the selected dates.',
        );
      }
      for (const c of candidates) lockedRoomIds.push(c.id);
    }
  }

  // Insert one row per (roomId, stayDate). Partial unique index acts as final DB safety net.
  const rows: Prisma.InventoryReservationCreateManyInput[] = [];
  for (const roomId of lockedRoomIds) {
    for (const stayDate of params.nights) {
      rows.push({
        propertyId: params.propertyId,
        roomId,
        bookingId: params.bookingId,
        stayDate,
        status: ReservationStatus.HELD,
        holdExpiresAt: params.holdExpiresAt,
      });
    }
  }

  try {
    await tx.inventoryReservation.createMany({ data: rows });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw Errors.conflict(
        'INVENTORY_UNAVAILABLE',
        'Requested room was just reserved by another member. Please check availability and try again.',
      );
    }
    throw err;
  }
  return lockedRoomIds;
}
