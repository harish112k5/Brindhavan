import { Router } from 'express';
import { z } from 'zod';
import { createSpecialRequestSchema } from '@brindhavan/shared-contracts';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { expandStayNights } from '../../common/date.js';
import { roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireActiveIndividualMembership } from '../../services/membershipGuard.js';
import { getBusinessDefaults } from '../../services/settings.js';
import { sendNotification } from '../../services/notify/adapter.js';

const router = Router();

// Active member submits a special booking request
router.post('/', requireAuth, validateBody(createSpecialRequestSchema), async (req, res, next) => {
  try {
    const { membership } = await requireActiveIndividualMembership(req.auth!.userId);
    const nights = expandStayNights(req.body.checkInDate, req.body.checkOutDate);
    const property = await prisma.property.findFirst({
      where: { id: req.body.propertyId, status: 'PUBLISHED', deletedAt: null },
    });
    if (!property) throw Errors.notFound('Property');

    const booking = await prisma.booking.create({
      data: {
        bookingCode: generateCode('SRQ'),
        userId: req.auth!.userId,
        membershipId: membership.id,
        propertyId: property.id,
        bookingType: 'SPECIAL_REQUEST',
        status: 'REQUESTED',
        checkInDate: nights[0],
        checkOutDate: new Date(`${req.body.checkOutDate}T00:00:00.000Z`),
        nights: nights.length,
        totalAdults: req.body.expectedGuests,
        specialRequest: {
          create: {
            requestType: req.body.requestType,
            requestedRooms: req.body.requestedRooms,
            expectedGuests: req.body.expectedGuests,
            preferredRoomTypes: req.body.preferredRoomTypes,
            requirements: req.body.requirements,
            budgetRange: req.body.budgetRange,
          },
        },
        statusHistory: {
          create: { toStatus: 'REQUESTED', reason: 'Special request submitted by member', actorUserId: req.auth!.userId },
        },
      },
      include: { specialRequest: true, property: { select: { name: true } } },
    });

    return sendSuccess(res, booking, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const list = await prisma.booking.findMany({
      where: { userId: req.auth!.userId, bookingType: 'SPECIAL_REQUEST' },
      include: { specialRequest: true, property: { select: { id: true, name: true, city: true } }, priceSnapshot: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

// Staff / Admin / Owner queue
router.get('/', requireAuth, requireRoles('ADMIN', 'BOOKING_STAFF', 'PROPERTY_MANAGER', 'OWNER'), async (req, res, next) => {
  try {
    const where: Record<string, unknown> = { bookingType: 'SPECIAL_REQUEST' };
    if (hasRole(req.auth, 'OWNER') && !hasRole(req.auth, 'ADMIN')) {
      where.property = { owner: { userId: req.auth!.userId } };
    } else if (hasRole(req.auth, 'PROPERTY_MANAGER') && !hasRole(req.auth, 'ADMIN')) {
      where.property = { managers: { some: { userId: req.auth!.userId } } };
    }
    const list = await prisma.booking.findMany({
      where,
      include: { specialRequest: true, property: { select: { id: true, name: true, ownershipType: true } }, user: { select: { fullName: true, email: true } }, priceSnapshot: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

// Approve & send quotation (approval alone NEVER confirms booking!)
router.post(
  '/:id/approve',
  requireAuth,
  requireRoles('ADMIN', 'BOOKING_STAFF', 'PROPERTY_MANAGER', 'OWNER'),
  validateBody(
    z.object({
      quotedSubtotal: z.number().positive(),
      notes: z.string().max(1000).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const booking = await prisma.booking.findFirst({
        where: { id: req.params.id, bookingType: 'SPECIAL_REQUEST' },
        include: { property: { include: { owner: true } }, specialRequest: true },
      });
      if (!booking || !booking.specialRequest) throw Errors.notFound('Special request');

      if (hasRole(req.auth, 'OWNER') && !hasRole(req.auth, 'ADMIN') && booking.property.owner?.userId !== req.auth!.userId) {
        throw Errors.forbidden();
      }

      const defaults = await getBusinessDefaults();
      const subtotal = roundMoney(req.body.quotedSubtotal);
      const taxAmount = roundMoney((subtotal * defaults.taxRatePercent) / 100);
      const totalAmount = roundMoney(subtotal + taxAmount);

      const updated = await prisma.$transaction(async (tx) => {
        await tx.bookingSpecialRequest.update({
          where: { id: booking.specialRequest!.id },
          data: {
            quotedAmount: totalAmount,
            ownerDecisionBy: req.auth!.userId,
            ownerDecisionAt: new Date(),
          },
        });
        await tx.bookingPriceSnapshot.upsert({
          where: { bookingId: booking.id },
          update: {
            roomSubtotal: subtotal,
            taxableAmount: subtotal,
            taxRatePercent: defaults.taxRatePercent,
            taxAmount,
            totalAmount,
          },
          create: {
            bookingId: booking.id,
            currency: defaults.defaultCurrency,
            roomSubtotal: subtotal,
            taxableAmount: subtotal,
            taxRatePercent: defaults.taxRatePercent,
            taxAmount,
            totalAmount,
            breakdownJson: { source: 'SPECIAL_REQUEST_QUOTE', notes: req.body.notes ?? '' },
          },
        });
        const b = await tx.booking.update({
          where: { id: booking.id },
          data: { status: 'QUOTATION_SENT' },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: booking.status,
            toStatus: 'QUOTATION_SENT',
            reason: req.body.notes ?? 'Special request approved and quotation prepared',
            actorUserId: req.auth!.userId,
          },
        });
        return b;
      });

      await sendNotification({
        userId: booking.userId,
        eventType: 'QUOTATION_SENT',
        title: `Quotation Ready for ${booking.bookingCode}`,
        body: `Your special request quotation (${defaults.defaultCurrency} ${totalAmount}) is ready for acceptance.`,
        linkUrl: `/dashboard/special-requests`,
      });

      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/:id/reject',
  requireAuth,
  requireRoles('ADMIN', 'BOOKING_STAFF', 'PROPERTY_MANAGER', 'OWNER'),
  validateBody(z.object({ reason: z.string().trim().min(3).max(500) })),
  async (req, res, next) => {
    try {
      const booking = await prisma.booking.findFirst({
        where: { id: req.params.id, bookingType: 'SPECIAL_REQUEST' },
        include: { property: { include: { owner: true } }, specialRequest: true },
      });
      if (!booking || !booking.specialRequest) throw Errors.notFound('Special request');
      if (hasRole(req.auth, 'OWNER') && !hasRole(req.auth, 'ADMIN') && booking.property.owner?.userId !== req.auth!.userId) {
        throw Errors.forbidden();
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.bookingSpecialRequest.update({
          where: { id: booking.specialRequest!.id },
          data: { rejectionReason: req.body.reason, ownerDecisionBy: req.auth!.userId, ownerDecisionAt: new Date() },
        });
        const b = await tx.booking.update({ where: { id: booking.id }, data: { status: 'REJECTED' } });
        await tx.bookingStatusHistory.create({
          data: { bookingId: booking.id, fromStatus: booking.status, toStatus: 'REJECTED', reason: req.body.reason, actorUserId: req.auth!.userId },
        });
        return b;
      });

      await sendNotification({
        userId: booking.userId,
        eventType: 'SPECIAL_REQUEST_REJECTED',
        title: `Special Request ${booking.bookingCode} Update`,
        body: `Your request could not be approved: ${req.body.reason}`,
      });

      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Customer accepts quotation -> transitions to PAYMENT_PENDING (confirmed only after verified payment webhook)
router.post('/:id/accept', requireAuth, async (req, res, next) => {
  try {
    const booking = await prisma.booking.findFirst({
      where: { id: req.params.id, userId: req.auth!.userId, bookingType: 'SPECIAL_REQUEST' },
    });
    if (!booking) throw Errors.notFound('Special request');
    if (booking.status !== 'QUOTATION_SENT') {
      throw Errors.conflict('INVALID_STATUS', 'Only a sent quotation can be accepted.');
    }
    const defaults = await getBusinessDefaults();
    const holdExpiresAt = new Date(Date.now() + defaults.holdMinutes * 60 * 1000);

    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id: booking.id },
        data: { status: 'PAYMENT_PENDING', holdExpiresAt },
      });
      await tx.bookingStatusHistory.create({
        data: { bookingId: booking.id, fromStatus: 'QUOTATION_SENT', toStatus: 'PAYMENT_PENDING', reason: 'Customer accepted quotation', actorUserId: req.auth!.userId },
      });
      return b;
    });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

export default router;
