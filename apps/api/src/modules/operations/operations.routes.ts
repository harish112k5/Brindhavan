import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { expandStayNights } from '../../common/date.js';
import { computeBookingPrice, computeNightlyRate, roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { lockAndHoldRooms } from '../../services/inventory.js';
import { getBusinessDefaults } from '../../services/settings.js';
import { writeAuditLog } from '../../services/audit.js';

const router = Router();
router.use(requireAuth, requireRoles('ADMIN', 'SUPER_ADMIN', 'PROPERTY_MANAGER', 'OWNER', 'OWNER_STAFF'));

async function scopedPropertyIds(userId: string, roles: string[]): Promise<string[] | null> {
  if (roles.includes('ADMIN')) return null; // all properties
  const ids = new Set<string>();
  if (roles.includes('OWNER')) {
    const props = await prisma.property.findMany({ where: { owner: { userId } }, select: { id: true } });
    props.forEach((p) => ids.add(p.id));
  }
  if (roles.includes('PROPERTY_MANAGER')) {
    const mgrs = await prisma.propertyManager.findMany({ where: { userId }, select: { propertyId: true } });
    mgrs.forEach((m) => ids.add(m.propertyId));
  }
  if (roles.includes('OWNER_STAFF')) {
    const st = await prisma.propertyStaff.findMany({ where: { userId, isActive: true }, select: { propertyId: true } });
    st.forEach((s) => ids.add(s.propertyId));
  }
  return [...ids];
}

router.get('/arrivals', async (req, res, next) => {
  try {
    const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
    const bookings = await prisma.booking.findMany({
      where: {
        status: { in: ['CONFIRMED', 'CHECKED_IN'] },
        ...(allowedIds ? { propertyId: { in: allowedIds } } : {}),
      },
      include: {
        property: { select: { name: true } },
        user: { select: { fullName: true, phone: true } },
        items: { include: { roomType: { select: { name: true } } } },
        reservations: { include: { room: { select: { id: true, roomNumber: true, operationalStatus: true } } } },
      },
      orderBy: { checkInDate: 'asc' },
      take: 50,
    });
    return sendSuccess(res, bookings);
  } catch (err) {
    return next(err);
  }
});

router.get('/rooms', async (req, res, next) => {
  try {
    const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
    const rooms = await prisma.room.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        ...(allowedIds ? { propertyId: { in: allowedIds } } : {}),
      },
      include: {
        property: { select: { name: true } },
        roomType: { select: { name: true, category: true } },
        housekeepingTasks: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } },
        maintenanceRequests: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } },
      },
      orderBy: [{ propertyId: 'asc' }, { roomNumber: 'asc' }],
    });
    return sendSuccess(res, rooms);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/check-in/:bookingId',
  validateBody(z.object({ verifiedIdNote: z.string().max(200).optional(), notes: z.string().max(500).optional() })),
  async (req, res, next) => {
    try {
      const booking = await prisma.booking.findUnique({
        where: { id: req.params.bookingId },
        include: { reservations: true },
      });
      if (!booking) throw Errors.notFound('Booking');
      const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
      if (allowedIds && !allowedIds.includes(booking.propertyId)) throw Errors.forbidden();
      if (booking.status !== 'CONFIRMED') throw Errors.conflict('INVALID_STATUS', 'Only CONFIRMED bookings can be checked in.');

      const result = await prisma.$transaction(async (tx) => {
        await tx.checkInRecord.create({
          data: {
            bookingId: booking.id,
            checkedInById: req.auth!.userId,
            verifiedIdNote: req.body.verifiedIdNote,
            notes: req.body.notes,
          },
        });
        const roomIds = [...new Set(booking.reservations.map((r) => r.roomId))];
        if (roomIds.length > 0) {
          await tx.room.updateMany({ where: { id: { in: roomIds } }, data: { operationalStatus: 'OCCUPIED' } });
        }
        return tx.booking.update({ where: { id: booking.id }, data: { status: 'CHECKED_IN' } });
      });
      return sendSuccess(res, result);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/check-out/:bookingId',
  validateBody(z.object({ additionalCharges: z.number().nonnegative().default(0), notes: z.string().max(500).optional() })),
  async (req, res, next) => {
    try {
      const booking = await prisma.booking.findUnique({
        where: { id: req.params.bookingId },
        include: { reservations: true },
      });
      if (!booking) throw Errors.notFound('Booking');
      const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
      if (allowedIds && !allowedIds.includes(booking.propertyId)) throw Errors.forbidden();
      if (booking.status !== 'CHECKED_IN') throw Errors.conflict('INVALID_STATUS', 'Only CHECKED_IN bookings can be checked out.');

      const result = await prisma.$transaction(async (tx) => {
        await tx.checkOutRecord.create({
          data: {
            bookingId: booking.id,
            checkedOutById: req.auth!.userId,
            additionalCharges: req.body.additionalCharges,
            notes: req.body.notes,
          },
        });
        const roomIds = [...new Set(booking.reservations.map((r) => r.roomId))];
        if (roomIds.length > 0) {
          await tx.room.updateMany({ where: { id: { in: roomIds } }, data: { operationalStatus: 'CLEANING' } });
          for (const rid of roomIds) {
            await tx.housekeepingTask.create({ data: { roomId: rid, status: 'OPEN', notes: `Post-checkout cleaning for ${booking.bookingCode}` } });
          }
        }
        return tx.booking.update({ where: { id: booking.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
      });
      return sendSuccess(res, result);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/rooms/:roomId/status',
  validateBody(z.object({ operationalStatus: z.enum(['AVAILABLE', 'OCCUPIED', 'RESERVED', 'HELD', 'CLEANING', 'MAINTENANCE', 'BLOCKED']), notes: z.string().max(300).optional() })),
  async (req, res, next) => {
    try {
      const room = await prisma.room.findUnique({ where: { id: req.params.roomId } });
      if (!room) throw Errors.notFound('Room');
      const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
      if (allowedIds && !allowedIds.includes(room.propertyId)) throw Errors.forbidden();

      const updated = await prisma.room.update({
        where: { id: room.id },
        data: { operationalStatus: req.body.operationalStatus, ...(req.body.notes ? { notes: req.body.notes } : {}) },
      });
      if (req.body.operationalStatus === 'AVAILABLE') {
        await prisma.housekeepingTask.updateMany({
          where: { roomId: room.id, status: { in: ['OPEN', 'IN_PROGRESS'] } },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/maintenance',
  validateBody(z.object({ roomId: z.string().uuid(), title: z.string().min(3).max(160), description: z.string().min(5).max(1000), priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM') })),
  async (req, res, next) => {
    try {
      const room = await prisma.room.findUnique({ where: { id: req.body.roomId } });
      if (!room) throw Errors.notFound('Room');
      const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
      if (allowedIds && !allowedIds.includes(room.propertyId)) throw Errors.forbidden();

      const issue = await prisma.$transaction(async (tx) => {
        const created = await tx.maintenanceRequest.create({
          data: { ...req.body, reportedById: req.auth!.userId },
        });
        await tx.room.update({ where: { id: room.id }, data: { operationalStatus: 'MAINTENANCE' } });
        return created;
      });
      return sendSuccess(res, issue, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Controlled Front-Desk Walk-In Booking (shares exact same physical-room locking table!)
router.post(
  '/walk-in',
  validateBody(
    z.object({
      propertyId: z.string().uuid(),
      roomTypeId: z.string().uuid(),
      roomId: z.string().uuid().optional(),
      checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      guestName: z.string().trim().min(2).max(120),
      adults: z.number().int().min(1).max(20).default(2),
      walkInIdType: z.string().trim().min(2).max(60),
      walkInIdRef: z.string().trim().min(3).max(120),
      paymentReceiptRef: z.string().trim().min(2).max(120),
      overrideDiscountPct: z.number().min(0).max(50).optional(),
      overrideReason: z.string().max(300).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
      if (allowedIds && !allowedIds.includes(req.body.propertyId)) throw Errors.forbidden();

      const prop = await prisma.property.findFirst({ where: { id: req.body.propertyId, deletedAt: null } });
      if (!prop) throw Errors.notFound('Property');
      const isAdmin = req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN');
      if (prop.isAdminLocked && !isAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: 'ADMIN_LOCKED', message: prop.adminLockReason ?? 'This property is locked by Admin.' },
          requestId: res.locals.requestId,
        });
      }

      const nights = expandStayNights(req.body.checkInDate, req.body.checkOutDate);
      const rt = await prisma.roomType.findFirst({
        where: { id: req.body.roomTypeId, propertyId: req.body.propertyId, isActive: true, isAdminLocked: false },
        include: { seasonalRates: { where: { isActive: true } } },
      });
      if (!rt) throw Errors.notFound('Room type (or locked by Admin)');

      const defaults = await getBusinessDefaults();
      const roomSubtotal = roundMoney(
        nights.reduce(
          (s, n) =>
            s +
            computeNightlyRate(n, {
              basePrice: Number(rt.basePrice),
              weekendPrice: rt.weekendPrice ? Number(rt.weekendPrice) : null,
              seasonalRates: rt.seasonalRates.map((sr) => ({
                startDate: sr.startDate,
                endDate: sr.endDate,
                nightlyPrice: Number(sr.nightlyPrice),
                priority: sr.priority,
              })),
            }),
          0,
        ),
      );
      const overridePct = req.body.overrideDiscountPct ?? 0;
      const pricing = computeBookingPrice({
        roomSubtotal,
        membershipDiscountPercent: overridePct,
        taxRatePercent: defaults.taxRatePercent,
      });

      // Attach walk-in under operator's account record while storing guest details explicitly
      const operatorMembership = await prisma.membership.findFirst({
        where: { userId: req.auth!.userId },
        select: { id: true },
      });
      if (!operatorMembership) {
        const anySample = await prisma.membership.findFirst({ select: { id: true } });
        if (!anySample) throw Errors.badRequest('WALK_IN_SETUP_REQUIRED', 'No reference membership record available for walk-in ledger linkage.');
        var refMembershipId = anySample.id;
      } else {
        var refMembershipId = operatorMembership.id;
      }

      const booking = await prisma.$transaction(async (tx) => {
        const created = await tx.booking.create({
          data: {
            bookingCode: generateCode('WLK'),
            userId: req.auth!.userId,
            membershipId: refMembershipId,
            propertyId: req.body.propertyId,
            bookingType: 'NORMAL_ROOM',
            status: 'CONFIRMED',
            checkInDate: nights[0],
            checkOutDate: new Date(`${req.body.checkOutDate}T00:00:00.000Z`),
            nights: nights.length,
            totalAdults: req.body.adults,
            confirmedAt: new Date(),
            walkInIdType: req.body.walkInIdType,
            walkInIdRef: req.body.walkInIdRef,
            paymentReceiptRef: req.body.paymentReceiptRef,
            discountOverridePct: overridePct > 0 ? overridePct : null,
            discountOverrideReason: overridePct > 0 ? req.body.overrideReason ?? 'Front-desk authorized override' : null,
            guests: { create: [{ fullName: req.body.guestName, idType: req.body.walkInIdType, idLast4: req.body.walkInIdRef.slice(-4) }] },
            items: { create: [{ roomTypeId: rt.id, roomCount: 1, adults: req.body.adults, nightlyAvg: roundMoney(roomSubtotal / nights.length), lineSubtotal: roomSubtotal }] },
            priceSnapshot: {
              create: {
                currency: defaults.defaultCurrency,
                roomSubtotal: pricing.roomSubtotal,
                discountPercent: pricing.discountPercent,
                discountAmount: pricing.discountAmount,
                taxableAmount: pricing.taxableAmount,
                taxRatePercent: pricing.taxRatePercent,
                taxAmount: pricing.taxAmount,
                totalAmount: pricing.totalAmount,
                breakdownJson: { source: 'FRONT_DESK_WALK_IN', receiptRef: req.body.paymentReceiptRef },
              },
            },
          },
        });
        if (req.body.roomId) {
          // Owner / Staff picked a specific physical door number — lock it strictly against double booking!
          const room = await tx.room.findFirst({
            where: {
              id: req.body.roomId,
              propertyId: req.body.propertyId,
              roomTypeId: rt.id,
              isActive: true,
              isAdminLocked: false,
              deletedAt: null,
            },
          });
          if (!room) throw Errors.notFound('Active physical room (or locked by Admin)');
          const conflict = await tx.inventoryReservation.findFirst({
            where: {
              roomId: room.id,
              stayDate: { in: nights },
              OR: [
                { status: { in: ['CONFIRMED', 'BLOCKED'] } },
                { status: 'HELD', holdExpiresAt: { gt: new Date() } },
              ],
            },
          });
          if (conflict) {
            throw Errors.conflict('INVENTORY_UNAVAILABLE', `Room ${room.roomNumber} is already booked/blocked for one or more selected dates.`);
          }
          await tx.inventoryReservation.createMany({
            data: nights.map((stayDate) => ({
              propertyId: req.body.propertyId,
              roomId: room.id,
              bookingId: created.id,
              stayDate,
              status: 'CONFIRMED',
              holdExpiresAt: null,
            })),
          });
        } else {
          await lockAndHoldRooms(tx, {
            propertyId: req.body.propertyId,
            bookingId: created.id,
            nights,
            holdExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            entireProperty: false,
            requests: [{ roomTypeId: rt.id, roomCount: 1 }],
          });
          await tx.inventoryReservation.updateMany({
            where: { bookingId: created.id },
            data: { status: 'CONFIRMED', holdExpiresAt: null },
          });
        }
        return created;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles[0] ?? 'OPERATIONS',
        action: 'WALK_IN_BOOKING_CREATED',
        entityType: 'booking',
        entityId: booking.id,
        afterJson: { bookingCode: booking.bookingCode, roomId: req.body.roomId ?? null, overridePct, receiptRef: req.body.paymentReceiptRef },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, booking, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Release a direct walk-in booking so the room immediately re-opens on the platform
router.post('/walk-in/:bookingId/release', async (req, res, next) => {
  try {
    const allowedIds = await scopedPropertyIds(req.auth!.userId, req.auth!.roles);
    const booking = await prisma.booking.findUnique({ where: { id: req.params.bookingId } });
    if (!booking) throw Errors.notFound('Booking');
    if (allowedIds && !allowedIds.includes(booking.propertyId)) throw Errors.forbidden();
    if (!booking.bookingCode.startsWith('WLK-')) {
      throw Errors.badRequest('NOT_WALK_IN', 'Only direct walk-in bookings can be released from this desk action.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      await tx.inventoryReservation.updateMany({ where: { bookingId: booking.id }, data: { status: 'RELEASED' } });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: 'CANCELLED',
          reason: 'Direct walk-in booking released by owner/staff',
          actorUserId: req.auth!.userId,
        },
      });
    });

    return sendSuccess(res, { released: true, bookingCode: booking.bookingCode });
  } catch (err) {
    return next(err);
  }
});

// Suppress unused warning if imported later
void hasRole;

export default router;
