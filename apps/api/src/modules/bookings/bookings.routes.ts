import { Router } from 'express';
import { z } from 'zod';
import { createInstantBookingSchema } from '@brindhavan/shared-contracts';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { daysFromTodayUtc, expandStayNights } from '../../common/date.js';
import { computeCancellationRefund, computeNightlyRate, roundMoney, type CancellationTier } from '../../common/pricing.js';
import { chooseBestDiscount, findActiveCampaign } from '../../services/discounts.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireActiveIndividualMembership } from '../../services/membershipGuard.js';
import { getBusinessDefaults } from '../../services/settings.js';
import { lockAndHoldRooms } from '../../services/inventory.js';
import { postLedgerEntry } from '../../services/ledger.js';
import { getPaymentProvider } from '../../services/payment/adapter.js';
import { sendNotification } from '../../services/notify/adapter.js';
import { writeAuditLog } from '../../services/audit.js';

const router = Router();

// Server-authoritative quote preview (requires active membership to reflect real member discount)
router.post(
  '/quote-preview',
  requireAuth,
  validateBody(
    z.object({
      propertyId: z.string().uuid(),
      checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      items: z.array(z.object({ roomTypeId: z.string().uuid(), roomCount: z.number().int().min(1).max(50) })).min(1),
      promoCode: z.string().trim().max(40).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const { snapshot } = await requireActiveIndividualMembership(req.auth!.userId);
      const nights = expandStayNights(req.body.checkInDate, req.body.checkOutDate);
      const defaults = await getBusinessDefaults();

      let roomSubtotal = 0;
      const lineDetails = [];
      for (const item of req.body.items) {
        const rt = await prisma.roomType.findFirst({
          where: { id: item.roomTypeId, propertyId: req.body.propertyId, isActive: true, isAdminLocked: false, deletedAt: null },
          include: { seasonalRates: { where: { isActive: true } } },
        });
        if (!rt) throw Errors.notFound('Room type');

        const perRoomTotal = nights.reduce(
          (sum, n) =>
            sum +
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
        );
        const lineSubtotal = roundMoney(perRoomTotal * item.roomCount);
        roomSubtotal += lineSubtotal;
        lineDetails.push({
          roomTypeId: rt.id,
          name: rt.name,
          roomCount: item.roomCount,
          nights: nights.length,
          nightlyAvg: roundMoney(perRoomTotal / nights.length),
          lineSubtotal,
        });
      }

      const explicitCode = req.body.promoCode?.trim() || null;
      const campaign = await findActiveCampaign({
        propertyId: req.body.propertyId,
        checkInDate: nights[0],
        nights: nights.length,
        promoCode: explicitCode,
      });
      if (explicitCode && !campaign) {
        throw Errors.badRequest('PROMO_CODE_INVALID', `Promo code "${explicitCode.toUpperCase()}" is invalid, expired, or ineligible for these dates.`);
      }

      const best = chooseBestDiscount({
        baseSubtotal: roundMoney(roomSubtotal),
        membershipDiscountPercent: Number(snapshot.bookingDiscountPercent),
        campaign,
      });
      const taxableAmount = roundMoney(Math.max(0, roomSubtotal - best.totalDiscount));
      const taxAmount = roundMoney((taxableAmount * defaults.taxRatePercent) / 100);
      const totalAmount = roundMoney(taxableAmount + taxAmount);

      return sendSuccess(res, {
        nights: nights.length,
        currency: defaults.defaultCurrency,
        lines: lineDetails,
        roomSubtotal: roundMoney(roomSubtotal),
        extrasSubtotal: 0,
        grossSubtotal: roundMoney(roomSubtotal),
        discountPercent: roomSubtotal > 0 ? roundMoney((best.totalDiscount / roomSubtotal) * 100) : 0,
        discountAmount: best.totalDiscount,
        membershipDiscount: best.membershipDiscount,
        campaignDiscount: best.campaignDiscount,
        appliedPromoCode: best.campaignCode,
        discountMode: best.mode,
        taxableAmount,
        taxRatePercent: defaults.taxRatePercent,
        taxAmount,
        totalAmount,
      });
    } catch (err) {
      return next(err);
    }
  },
);

// Normal instant booking: NEVER trusts client price, commission, status, or membership ID.
router.post('/', requireAuth, validateBody(createInstantBookingSchema), async (req, res, next) => {
  try {
    const { userId } = req.auth!;
    const { propertyId, checkInDate, checkOutDate, bookingType, items, guests, specialNotes, promoCode } = req.body;

    // 1. Strict individual membership check (must belong to authenticated user & be active)
    const { membership, snapshot } = await requireActiveIndividualMembership(userId);
    const defaults = await getBusinessDefaults();

    // 2. Date rules & advance booking window check
    const daysAhead = daysFromTodayUtc(checkInDate);
    if (daysAhead < 0) throw Errors.badRequest('PAST_DATE', 'Check-in date cannot be in the past.');
    if (daysAhead > snapshot.advanceBookingWindowDays) {
      throw Errors.forbidden(
        `Your membership plan permits booking up to ${snapshot.advanceBookingWindowDays} days in advance. Submit a special request instead.`,
      );
    }
    const nights = expandStayNights(checkInDate, checkOutDate);

    // 3. Property eligibility check
    const property = await prisma.property.findFirst({
      where: {
        id: propertyId,
        status: 'PUBLISHED',
        isAdminLocked: false,
        isOwnerVisible: true,
        deletedAt: null,
        OR: [{ ownerId: null }, { owner: { status: 'APPROVED' } }],
      },
      include: {
        owner: true,
        policies: { include: { policyVersion: true } },
        roomTypes: {
          where: { isActive: true, isAdminLocked: false, deletedAt: null },
          include: { seasonalRates: { where: { isActive: true } } },
        },
      },
    });
    if (!property) throw Errors.notFound('Published property');

    // Configurable owner self-booking rule
    if (property.owner?.userId === userId && !defaults.allowOwnerSelfBooking) {
      throw Errors.forbidden('Self-booking on your own property is currently disabled by platform policy.');
    }

    const isEntire = bookingType === 'ENTIRE_PROPERTY';
    if (isEntire) {
      if (!property.supportsEntireProperty) {
        throw Errors.badRequest('ENTIRE_PROPERTY_NOT_SUPPORTED', 'This property does not offer entire-property bookings.');
      }
      if (!snapshot.allowEntireProperty) {
        throw Errors.forbidden('Your membership plan does not include entire-property booking privileges.');
      }
      if (property.entirePropertyRequiresApproval) {
        throw Errors.badRequest('SPECIAL_APPROVAL_REQUIRED', 'Entire-property booking at this property requires a special request approval.');
      }
    }

    if (!isEntire && items.length === 0) {
      throw Errors.badRequest('ROOMS_REQUIRED', 'Select at least one room type.');
    }

    const totalRooms = isEntire ? 1 : items.reduce((s: number, i: { roomCount: number }) => s + i.roomCount, 0);
    if (!isEntire && totalRooms > snapshot.maxRoomsPerBooking) {
      throw Errors.forbidden(
        `Your membership plan allows up to ${snapshot.maxRoomsPerBooking} rooms per instant booking. Submit a special request for bulk bookings.`,
      );
    }

    // 4. Authoritative server-side pricing & capacity validation
    let roomSubtotal = 0;
    let totalAdults = 0;
    let totalChildren = 0;
    const itemCreates: {
      roomTypeId: string;
      roomCount: number;
      adults: number;
      children: number;
      nightlyAvg: number;
      lineSubtotal: number;
    }[] = [];

    if (isEntire) {
      for (const rt of property.roomTypes) {
        const roomCount = await prisma.room.count({ where: { roomTypeId: rt.id, isActive: true, deletedAt: null } });
        if (roomCount === 0) continue;
        const perRoom = nights.reduce(
          (sum, n) =>
            sum +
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
        );
        const lineSubtotal = roundMoney(perRoom * roomCount);
        roomSubtotal += lineSubtotal;
        itemCreates.push({
          roomTypeId: rt.id,
          roomCount,
          adults: rt.maxAdults * roomCount,
          children: 0,
          nightlyAvg: roundMoney(perRoom / nights.length),
          lineSubtotal,
        });
      }
      totalAdults = property.maxGuests;
    } else {
      for (const item of items) {
        const rt = property.roomTypes.find((r) => r.id === item.roomTypeId);
        if (!rt) throw Errors.notFound('Room type at this property');
        if (!rt.instantBookable) {
          throw Errors.badRequest('SPECIAL_APPROVAL_REQUIRED', `${rt.name} requires a special request approval.`);
        }
        if (item.adults + item.children > rt.maxOccupancy * item.roomCount) {
          throw Errors.badRequest('CAPACITY_EXCEEDED', `Selected guests exceed maximum capacity for ${rt.name}.`);
        }
        const perRoom = nights.reduce(
          (sum, n) =>
            sum +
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
        );
        const lineSubtotal = roundMoney(perRoom * item.roomCount);
        roomSubtotal += lineSubtotal;
        totalAdults += item.adults;
        totalChildren += item.children;
        itemCreates.push({
          roomTypeId: rt.id,
          roomCount: item.roomCount,
          adults: item.adults,
          children: item.children,
          nightlyAvg: roundMoney(perRoom / nights.length),
          lineSubtotal,
        });
      }
    }

    const explicitPromo = promoCode?.trim() || null;
    const campaign = await findActiveCampaign({
      propertyId: property.id,
      checkInDate: nights[0],
      nights: nights.length,
      promoCode: explicitPromo,
    });
    if (explicitPromo && !campaign) {
      throw Errors.badRequest('PROMO_CODE_INVALID', `Promo code "${explicitPromo.toUpperCase()}" is invalid, expired, or ineligible for these dates.`);
    }
    const best = chooseBestDiscount({
      baseSubtotal: roundMoney(roomSubtotal),
      membershipDiscountPercent: Number(snapshot.bookingDiscountPercent),
      campaign,
    });
    const roundedSubtotal = roundMoney(roomSubtotal);
    const taxableAmount = roundMoney(Math.max(0, roundedSubtotal - best.totalDiscount));
    const taxAmount = roundMoney((taxableAmount * defaults.taxRatePercent) / 100);
    const pricing = {
      roomSubtotal: roundedSubtotal,
      extrasSubtotal: 0,
      discountPercent: roundedSubtotal > 0 ? roundMoney((best.totalDiscount / roundedSubtotal) * 100) : 0,
      discountAmount: best.totalDiscount,
      taxableAmount,
      taxRatePercent: defaults.taxRatePercent,
      taxAmount,
      totalAmount: roundMoney(taxableAmount + taxAmount),
    };

    const holdExpiresAt = new Date(Date.now() + defaults.holdMinutes * 60 * 1000);
    const policyLink = property.policies.find((p) => p.policyType === 'NORMAL_ROOM_CANCELLATION')?.policyVersion;

    // 5. Atomic PostgreSQL transaction: create booking + lock/hold physical rooms + save snapshots
    const created = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.create({
        data: {
          bookingCode: generateCode('BRV'),
          userId,
          membershipId: membership.id,
          propertyId: property.id,
          bookingType,
          status: 'PAYMENT_PENDING',
          checkInDate: nights[0],
          checkOutDate: new Date(`${checkOutDate}T00:00:00.000Z`),
          nights: nights.length,
          totalAdults,
          totalChildren,
          specialNotes,
          holdExpiresAt,
          items: { create: itemCreates },
          guests: { create: guests },
          priceSnapshot: {
            create: {
              currency: defaults.defaultCurrency,
              roomSubtotal: pricing.roomSubtotal,
              extrasSubtotal: pricing.extrasSubtotal,
              discountPercent: pricing.discountPercent,
              discountAmount: pricing.discountAmount,
              taxableAmount: pricing.taxableAmount,
              taxRatePercent: pricing.taxRatePercent,
              taxAmount: pricing.taxAmount,
              totalAmount: pricing.totalAmount,
              breakdownJson: {
                lines: itemCreates,
                membershipPlanCode: snapshot.planCode,
                discountMode: best.mode,
                membershipDiscount: best.membershipDiscount,
                campaignDiscount: best.campaignDiscount,
                promoCode: best.campaignCode,
              },
            },
          },
          policySnapshot: {
            create: {
              policyVersionId: policyLink?.id ?? null,
              policyType: 'NORMAL_ROOM_CANCELLATION',
              title: policyLink?.title ?? 'Standard Cancellation Policy',
              rulesJson: (policyLink?.rulesJson ?? { tiers: [{ hoursBeforeCheckIn: 72, refundPercent: 100 }, { hoursBeforeCheckIn: 0, refundPercent: 0 }] }) as object,
            },
          },
          statusHistory: {
            create: {
              toStatus: 'PAYMENT_PENDING',
              reason: `Temporary inventory hold created (${defaults.holdMinutes} min)`,
              actorUserId: userId,
            },
          },
        },
        include: { items: true, priceSnapshot: true, policySnapshot: true },
      });

      await lockAndHoldRooms(tx, {
        propertyId: property.id,
        bookingId: booking.id,
        nights,
        holdExpiresAt,
        entireProperty: isEntire,
        requests: items.map((i: { roomTypeId: string; roomCount: number }) => ({ roomTypeId: i.roomTypeId, roomCount: i.roomCount })),
      });

      if (best.campaignId) {
        await tx.seasonalDiscountCampaign.update({
          where: { id: best.campaignId },
          data: { usageCount: { increment: 1 } },
        });
      }

      return booking;
    });

    await writeAuditLog({
      actorId: userId,
      actorRole: 'MEMBER',
      action: 'BOOKING_HOLD_CREATED',
      entityType: 'booking',
      entityId: created.id,
      afterJson: { bookingCode: created.bookingCode, totalAmount: pricing.totalAmount, holdExpiresAt },
      ipAddress: req.ip,
      requestId: res.locals.requestId,
    });

    return sendSuccess(res, created, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: req.auth!.userId },
      include: {
        property: {
          select: { id: true, name: true, city: true, state: true, images: { where: { isCover: true }, take: 1 } },
        },
        items: { include: { roomType: { select: { name: true } } } },
        priceSnapshot: true,
        cancellation: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, bookings);
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: req.params.id },
      include: {
        property: { include: { owner: true, managers: true, staff: true, images: { where: { isCover: true }, take: 1 } } },
        items: { include: { roomType: true } },
        guests: true,
        priceSnapshot: true,
        policySnapshot: true,
        statusHistory: { orderBy: { createdAt: 'desc' } },
        reservations: { include: { room: { select: { roomNumber: true } } } },
        payments: { include: { refunds: true } },
        cancellation: true,
        specialRequest: true,
      },
    });
    if (!booking) throw Errors.notFound('Booking');

    const { userId, roles } = req.auth!;
    const isAdmin = roles.includes('ADMIN');
    const isOwner = roles.includes('OWNER') && booking.property.owner?.userId === userId;
    const isManager = roles.includes('PROPERTY_MANAGER') && booking.property.managers.some((m) => m.userId === userId);
    const isStaff = roles.includes('BOOKING_STAFF') || (roles.includes('OWNER_STAFF') && booking.property.staff.some((s) => s.userId === userId));
    if (booking.userId !== userId && !isAdmin && !isOwner && !isManager && !isStaff) {
      throw Errors.forbidden('You cannot access another customer’s booking.');
    }

    return sendSuccess(res, booking);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/:id/cancel',
  requireAuth,
  validateBody(z.object({ reason: z.string().trim().min(3).max(500) })),
  async (req, res, next) => {
    try {
      const booking = await prisma.booking.findUnique({
        where: { id: req.params.id },
        include: {
          property: { include: { owner: true } },
          policySnapshot: true,
          payments: { where: { status: 'SUCCESS' } },
        },
      });
      if (!booking) throw Errors.notFound('Booking');

      const isAdmin = hasRole(req.auth, 'ADMIN');
      const isOwner = hasRole(req.auth, 'OWNER') && booking.property.owner?.userId === req.auth!.userId;
      if (booking.userId !== req.auth!.userId && !isAdmin && !isOwner) {
        throw Errors.forbidden('Not authorized to cancel this booking.');
      }
      if (!['PAYMENT_PENDING', 'CONFIRMED', 'REQUESTED', 'UNDER_REVIEW', 'OWNER_REVIEW'].includes(booking.status)) {
        throw Errors.conflict('CANNOT_CANCEL', `Booking in status ${booking.status} cannot be cancelled.`);
      }

      const grossPaid = roundMoney(booking.payments.reduce((s, p) => s + Number(p.amount), 0));
      const hoursUntilCheckIn = (booking.checkInDate.getTime() - Date.now()) / (1000 * 60 * 60);
      const tiers = ((booking.policySnapshot?.rulesJson as { tiers?: CancellationTier[] })?.tiers ?? [
        { hoursBeforeCheckIn: 72, refundPercent: 100 },
        { hoursBeforeCheckIn: 0, refundPercent: 0 },
      ]) as CancellationTier[];

      const initiatedBy = isAdmin ? 'BRINDHAVAN' : isOwner ? 'OWNER' : 'MEMBER';
      const calc = computeCancellationRefund({ grossPaid, hoursUntilCheckIn, tiers, initiatedBy });

      const result = await prisma.$transaction(async (tx) => {
        const updated = await tx.booking.update({
          where: { id: booking.id },
          data: { status: 'CANCELLED', cancelledAt: new Date() },
        });
        await tx.inventoryReservation.updateMany({
          where: { bookingId: booking.id, status: { in: ['HELD', 'CONFIRMED'] } },
          data: { status: 'RELEASED' },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: booking.status,
            toStatus: 'CANCELLED',
            reason: req.body.reason,
            actorUserId: req.auth!.userId,
          },
        });
        const cancellation = await tx.bookingCancellation.create({
          data: {
            bookingId: booking.id,
            cancelledById: req.auth!.userId,
            cancelledByRole: initiatedBy,
            policyApplied: booking.policySnapshot?.title ?? 'Default Policy',
            reason: req.body.reason,
            grossPaid,
            cancellationCharge: calc.cancellationCharge,
            refundAmount: calc.refundAmount,
          },
        });

        let refundRecord = null;
        if (calc.refundAmount > 0 && booking.payments[0]) {
          const pay = booking.payments[0];
          const provider = getPaymentProvider(pay.provider as 'sandbox');
          const provRef = await provider.initiateRefund({
            providerPaymentId: pay.providerPaymentId ?? pay.paymentReference,
            amount: calc.refundAmount,
            currency: pay.currency,
            reason: req.body.reason,
          });
          refundRecord = await tx.refund.create({
            data: {
              refundReference: generateCode('REF'),
              paymentId: pay.id,
              amount: calc.refundAmount,
              currency: pay.currency,
              reason: req.body.reason,
              status: provRef.status,
              providerRefundId: provRef.providerRefundId,
              processedAt: provRef.status === 'SUCCESS' ? new Date() : null,
            },
          });
          await tx.payment.update({
            where: { id: pay.id },
            data: { status: calc.refundAmount >= grossPaid ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
          });
          const scope = booking.property.ownershipType === 'BRINDHAVAN_OWNED' ? 'BRINDHAVAN_OWNED' : 'THIRD_PARTY';
          await postLedgerEntry(tx, {
            accountScope: scope,
            entryType: 'REFUND',
            amount: -calc.refundAmount,
            currency: pay.currency,
            description: `Cancellation refund for ${booking.bookingCode}`,
            ownerId: booking.property.ownerId,
            propertyId: booking.propertyId,
            bookingId: booking.id,
            paymentId: pay.id,
            refundId: refundRecord.id,
          });
          if (calc.cancellationCharge > 0) {
            await postLedgerEntry(tx, {
              accountScope: scope,
              entryType: 'CANCELLATION_FEE',
              amount: calc.cancellationCharge,
              currency: pay.currency,
              description: `Cancellation charge retained for ${booking.bookingCode}`,
              ownerId: booking.property.ownerId,
              propertyId: booking.propertyId,
              bookingId: booking.id,
            });
          }
        }
        return { booking: updated, cancellation, refund: refundRecord };
      });

      await sendNotification({
        userId: booking.userId,
        eventType: 'BOOKING_CANCELLED',
        title: `Booking ${booking.bookingCode} Cancelled`,
        body: `Refund eligible: ${calc.refundAmount}. Cancellation charge: ${calc.cancellationCharge}.`,
        linkUrl: `/dashboard/bookings/${booking.id}`,
      });

      return sendSuccess(res, result);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/:id/invoice', requireAuth, async (req, res, next) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: req.params.id },
      include: {
        user: { select: { fullName: true, email: true, phone: true } },
        property: { select: { name: true, addressLine1: true, city: true, state: true, ownershipType: true, owner: { select: { userId: true } } } },
        membership: { select: { membershipNumber: true } },
        items: { include: { roomType: { select: { name: true } } } },
        priceSnapshot: true,
        payments: { where: { status: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] } } },
      },
    });
    if (!booking) throw Errors.notFound('Booking');
    const isAdmin = hasRole(req.auth, 'ADMIN');
    const isOwner = hasRole(req.auth, 'OWNER') && booking.property.owner?.userId === req.auth!.userId;
    if (booking.userId !== req.auth!.userId && !isAdmin && !isOwner) throw Errors.forbidden();

    return sendSuccess(res, {
      invoiceNumber: `INV-${booking.bookingCode}`,
      issuedAt: booking.confirmedAt ?? booking.createdAt,
      bookingCode: booking.bookingCode,
      status: booking.status,
      member: booking.user,
      membershipNumber: booking.membership.membershipNumber,
      property: {
        name: booking.property.name,
        address: `${booking.property.addressLine1}, ${booking.property.city}, ${booking.property.state}`,
      },
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
      nights: booking.nights,
      items: booking.items,
      pricing: booking.priceSnapshot,
      payments: booking.payments,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
