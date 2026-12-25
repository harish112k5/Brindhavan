import { Router } from 'express';
import { z } from 'zod';
import { createEventRequestSchema } from '@brindhavan/shared-contracts';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { parseIsoDate } from '../../common/date.js';
import { roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireActiveIndividualMembership } from '../../services/membershipGuard.js';
import { getBusinessDefaults } from '../../services/settings.js';
import { sendNotification } from '../../services/notify/adapter.js';

const router = Router();

// Active member with event privilege submits event request
router.post('/requests', requireAuth, validateBody(createEventRequestSchema), async (req, res, next) => {
  try {
    const { membership, snapshot } = await requireActiveIndividualMembership(req.auth!.userId);
    if (!snapshot.allowEventBooking) {
      throw Errors.forbidden('Your current membership plan does not include event booking privileges.');
    }

    const property = await prisma.property.findFirst({
      where: { id: req.body.propertyId, status: 'PUBLISHED', deletedAt: null },
    });
    if (!property) throw Errors.notFound('Property');
    if (!property.supportsEvents) {
      throw Errors.badRequest('EVENTS_NOT_SUPPORTED', 'This property does not host events.');
    }

    const eventReq = await prisma.eventRequest.create({
      data: {
        requestCode: generateCode('EVT'),
        userId: req.auth!.userId,
        membershipId: membership.id,
        propertyId: property.id,
        eventType: req.body.eventType,
        eventDate: parseIsoDate(req.body.eventDate),
        startTime: req.body.startTime,
        endTime: req.body.endTime,
        expectedGuests: req.body.expectedGuests,
        accommodationRequired: req.body.accommodationRequired,
        requestedRooms: req.body.requestedRooms,
        checkInDate: req.body.checkInDate ? parseIsoDate(req.body.checkInDate) : null,
        checkOutDate: req.body.checkOutDate ? parseIsoDate(req.body.checkOutDate) : null,
        cateringRequired: req.body.cateringRequired,
        decorationRequired: req.body.decorationRequired,
        specialFacilities: req.body.specialFacilities,
        budgetMin: req.body.budgetMin,
        budgetMax: req.body.budgetMax,
        instructions: req.body.instructions,
        status: 'REQUESTED',
      },
      include: { property: { select: { name: true, city: true } } },
    });

    return sendSuccess(res, eventReq, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/requests/me', requireAuth, async (req, res, next) => {
  try {
    const list = await prisma.eventRequest.findMany({
      where: { userId: req.auth!.userId },
      include: {
        property: { select: { id: true, name: true, city: true } },
        quotations: { include: { versions: { orderBy: { versionNo: 'desc' }, include: { items: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

router.get('/requests', requireAuth, requireRoles('ADMIN', 'BOOKING_STAFF', 'PROPERTY_MANAGER', 'OWNER'), async (req, res, next) => {
  try {
    const where: Record<string, unknown> = {};
    if (hasRole(req.auth, 'OWNER') && !hasRole(req.auth, 'ADMIN')) {
      where.property = { owner: { userId: req.auth!.userId } };
    }
    const list = await prisma.eventRequest.findMany({
      where,
      include: {
        property: { select: { id: true, name: true, city: true } },
        user: { select: { fullName: true, email: true } },
        quotations: { include: { versions: { orderBy: { versionNo: 'desc' }, include: { items: true, approvals: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

router.get('/requests/:id', requireAuth, async (req, res, next) => {
  try {
    const er = await prisma.eventRequest.findUnique({
      where: { id: req.params.id },
      include: {
        property: { include: { owner: true } },
        quotations: { include: { versions: { orderBy: { versionNo: 'desc' }, include: { items: true, approvals: true } } } },
      },
    });
    if (!er) throw Errors.notFound('Event request');
    const allowed =
      er.userId === req.auth!.userId ||
      hasRole(req.auth, 'ADMIN') ||
      hasRole(req.auth, 'BOOKING_STAFF') ||
      (hasRole(req.auth, 'OWNER') && er.property.owner?.userId === req.auth!.userId);
    if (!allowed) throw Errors.forbidden();
    return sendSuccess(res, er);
  } catch (err) {
    return next(err);
  }
});

// Create versioned quotation (supersedes any prior open version when revised)
const quoteBodySchema = z.object({
  venueCharge: z.number().nonnegative(),
  roomCharge: z.number().nonnegative().default(0),
  cateringCharge: z.number().nonnegative().default(0),
  decorationCharge: z.number().nonnegative().default(0),
  additionalCharge: z.number().nonnegative().default(0),
  discountAmount: z.number().nonnegative().default(0),
  advancePercent: z.number().min(1).max(100).optional(),
  validityDays: z.number().int().min(1).max(90).optional(),
  cancellationTerms: z.string().trim().min(5).max(2000),
});

router.post(
  '/requests/:id/quotations',
  requireAuth,
  requireRoles('ADMIN', 'BOOKING_STAFF', 'PROPERTY_MANAGER', 'OWNER'),
  validateBody(quoteBodySchema),
  async (req, res, next) => {
    try {
      const er = await prisma.eventRequest.findUnique({ where: { id: req.params.id }, include: { property: { include: { owner: true } } } });
      if (!er) throw Errors.notFound('Event request');
      const defaults = await getBusinessDefaults();

      const subtotal =
        req.body.venueCharge +
        req.body.roomCharge +
        req.body.cateringCharge +
        req.body.decorationCharge +
        req.body.additionalCharge;
      const taxable = Math.max(0, subtotal - req.body.discountAmount);
      const taxAmount = roundMoney((taxable * defaults.taxRatePercent) / 100);
      const totalAmount = roundMoney(taxable + taxAmount);
      const advancePercent = req.body.advancePercent ?? defaults.eventAdvancePercent;
      const advanceAmount = roundMoney((totalAmount * advancePercent) / 100);
      const remainingAmount = roundMoney(totalAmount - advanceAmount);
      const validUntil = new Date(Date.now() + (req.body.validityDays ?? defaults.quoteValidityDays) * 24 * 60 * 60 * 1000);

      const result = await prisma.$transaction(async (tx) => {
        let quotation = await tx.quotation.findFirst({ where: { eventRequestId: er.id } });
        let versionNo = 1;
        if (!quotation) {
          quotation = await tx.quotation.create({
            data: {
              quotationCode: generateCode('QT'),
              eventRequestId: er.id,
              currentVersionNo: 1,
              status: 'SENT',
              createdById: req.auth!.userId,
            },
          });
        } else {
          versionNo = quotation.currentVersionNo + 1;
          await tx.quotationVersion.updateMany({
            where: { quotationId: quotation.id, status: { in: ['DRAFT', 'SENT', 'PENDING_OWNER_APPROVAL', 'PENDING_ADMIN_APPROVAL'] } },
            data: { status: 'SUPERSEDED' },
          });
          quotation = await tx.quotation.update({
            where: { id: quotation.id },
            data: { currentVersionNo: versionNo, status: 'SENT' },
          });
        }

        const version = await tx.quotationVersion.create({
          data: {
            quotationId: quotation.id,
            versionNo,
            currency: defaults.defaultCurrency,
            venueCharge: req.body.venueCharge,
            roomCharge: req.body.roomCharge,
            cateringCharge: req.body.cateringCharge,
            decorationCharge: req.body.decorationCharge,
            additionalCharge: req.body.additionalCharge,
            discountAmount: req.body.discountAmount,
            taxAmount,
            totalAmount,
            advancePercent,
            advanceAmount,
            remainingAmount,
            cancellationTerms: req.body.cancellationTerms,
            validUntil,
            status: 'SENT',
            sentAt: new Date(),
          },
        });

        await tx.eventRequest.update({
          where: { id: er.id },
          data: { status: 'QUOTATION_SENT' },
        });
        return { quotation, version };
      });

      await sendNotification({
        userId: er.userId,
        eventType: 'EVENT_QUOTATION_SENT',
        title: `Event Quotation v${result.version.versionNo} Sent`,
        body: `Quotation ${result.quotation.quotationCode} v${result.version.versionNo} total: ${defaults.defaultCurrency} ${totalAmount}. Valid until ${validUntil.toISOString().slice(0, 10)}.`,
        linkUrl: '/dashboard/events',
      });

      return sendSuccess(res, result, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Customer accepts a specific quotation version (rejects outdated/expired versions!)
router.post('/quotations/:versionId/accept', requireAuth, async (req, res, next) => {
  try {
    const version = await prisma.quotationVersion.findUnique({
      where: { id: req.params.versionId },
      include: { quotation: { include: { eventRequest: true } } },
    });
    if (!version || !version.quotation.eventRequest) throw Errors.notFound('Quotation version');
    const er = version.quotation.eventRequest;

    if (er.userId !== req.auth!.userId) throw Errors.forbidden();
    if (version.versionNo !== version.quotation.currentVersionNo || version.status === 'SUPERSEDED') {
      throw Errors.conflict('QUOTATION_OUTDATED', 'A newer quotation version exists. Please review and accept the latest version.');
    }
    if (version.validUntil < new Date()) {
      throw Errors.conflict('QUOTATION_EXPIRED', 'This quotation has expired. Request an updated quotation.');
    }
    if (version.status !== 'SENT') {
      throw Errors.conflict('INVALID_STATUS', `Quotation version in status ${version.status} cannot be accepted.`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.quotationVersion.update({
        where: { id: version.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      await tx.quotation.update({
        where: { id: version.quotationId },
        data: { status: 'ACCEPTED' },
      });
      return tx.eventRequest.update({
        where: { id: er.id },
        data: { status: 'PAYMENT_PENDING', acceptedQuotationId: version.id },
      });
    });

    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

export default router;
