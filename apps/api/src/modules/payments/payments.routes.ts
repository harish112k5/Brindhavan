import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { expandStayNights } from '../../common/date.js';
import { roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { getPaymentProvider, computeHmacSignature } from '../../services/payment/adapter.js';
import { env } from '../../config/env.js';
import { postLedgerEntry, recordConfirmedBookingFinancials } from '../../services/ledger.js';
import { sendNotification } from '../../services/notify/adapter.js';
import { getBusinessDefaults } from '../../services/settings.js';
import { writeAuditLog } from '../../services/audit.js';

const router = Router();

// Initiate payment order — server ALWAYS derives the authoritative payable amount!
router.post(
  '/initiate',
  requireAuth,
  validateBody(
    z.object({
      purpose: z.enum(['MEMBERSHIP_PURCHASE', 'MEMBERSHIP_RENEWAL', 'BOOKING_FULL', 'EVENT_ADVANCE', 'EVENT_BALANCE']),
      membershipPurchaseId: z.string().uuid().optional(),
      bookingId: z.string().uuid().optional(),
      quotationVersionId: z.string().uuid().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const { userId } = req.auth!;
      const { purpose, membershipPurchaseId, bookingId, quotationVersionId } = req.body;
      let amount = 0;
      let currency = 'INR';
      let description = 'Brindhavan Payment';

      if (purpose === 'MEMBERSHIP_PURCHASE' || purpose === 'MEMBERSHIP_RENEWAL') {
        if (!membershipPurchaseId) throw Errors.badRequest('MISSING_REF', 'membershipPurchaseId is required.');
        const mp = await prisma.membershipPurchase.findFirst({ where: { id: membershipPurchaseId, userId } });
        if (!mp) throw Errors.notFound('Membership purchase');
        if (mp.status !== 'PENDING_PAYMENT') throw Errors.conflict('ALREADY_PROCESSED', 'Membership purchase is no longer awaiting payment.');
        amount = Number(mp.totalAmount);
        currency = mp.currency;
        description = `Brindhavan Membership ${mp.purchaseCode}`;
      } else if (purpose === 'BOOKING_FULL') {
        if (!bookingId) throw Errors.badRequest('MISSING_REF', 'bookingId is required.');
        const booking = await prisma.booking.findFirst({
          where: { id: bookingId, userId },
          include: { priceSnapshot: true },
        });
        if (!booking || !booking.priceSnapshot) throw Errors.notFound('Booking');
        if (booking.status !== 'PAYMENT_PENDING') throw Errors.conflict('INVALID_STATUS', `Booking in status ${booking.status} cannot accept payment.`);
        amount = Number(booking.priceSnapshot.totalAmount);
        currency = booking.priceSnapshot.currency;
        description = `Brindhavan Booking ${booking.bookingCode}`;
      } else if (purpose === 'EVENT_ADVANCE' || purpose === 'EVENT_BALANCE') {
        if (!quotationVersionId) throw Errors.badRequest('MISSING_REF', 'quotationVersionId is required.');
        const qv = await prisma.quotationVersion.findUnique({
          where: { id: quotationVersionId },
          include: { quotation: { include: { eventRequest: true } } },
        });
        if (!qv || qv.quotation.eventRequest?.userId !== userId) throw Errors.notFound('Accepted quotation');
        if (qv.status !== 'ACCEPTED') throw Errors.conflict('INVALID_STATUS', 'Quotation version must be accepted before payment.');
        amount = purpose === 'EVENT_ADVANCE' ? Number(qv.advanceAmount) : Number(qv.remainingAmount);
        currency = qv.currency;
        description = `Brindhavan Event ${purpose} (${qv.quotation.quotationCode} v${qv.versionNo})`;
      }

      if (amount <= 0) throw Errors.badRequest('INVALID_AMOUNT', 'Payable amount must be greater than zero.');

      const paymentReference = generateCode('PAY');
      const provider = getPaymentProvider();
      const order = await provider.createOrder({
        paymentReference,
        amount: roundMoney(amount),
        currency,
        description,
      });

      const payment = await prisma.payment.create({
        data: {
          paymentReference,
          userId,
          purpose,
          membershipPurchaseId: membershipPurchaseId ?? null,
          bookingId: bookingId ?? null,
          quotationVersionId: quotationVersionId ?? null,
          provider: order.provider,
          providerOrderId: order.providerOrderId,
          amount: roundMoney(amount),
          currency,
          status: 'INITIATED',
          attempts: { create: { attemptNo: 1, status: 'INITIATED', providerRef: order.providerOrderId } },
        },
      });

      return sendSuccess(res, { payment, checkout: order.checkoutData }, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const list = await prisma.payment.findMany({
      where: { userId: req.auth!.userId },
      include: { refunds: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const payment = await prisma.payment.findUnique({ where: { id: req.params.id }, include: { refunds: true, attempts: true } });
    if (!payment) throw Errors.notFound('Payment');
    if (payment.userId !== req.auth!.userId && !hasRole(req.auth, 'ADMIN')) throw Errors.forbidden();
    return sendSuccess(res, payment);
  } catch (err) {
    return next(err);
  }
});

// Signed, idempotent payment webhook — ONLY authoritative path to activate membership or confirm booking!
router.post('/webhooks/:provider', async (req: Request & { rawBody?: Buffer }, res, next) => {
  try {
    const providerName = req.params.provider;
    const provider = getPaymentProvider(providerName as 'sandbox');
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body));
    const signature = (req.headers['x-webhook-signature'] ?? req.headers['x-razorpay-signature'] ?? req.headers['stripe-signature']) as string | undefined;

    if (!provider.verifyWebhookSignature(rawBody, signature)) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_WEBHOOK_SIGNATURE', message: 'Webhook signature verification failed.' } });
    }

    const parsed = provider.parseWebhook(req.body as Record<string, unknown>);
    if (!parsed.eventId) {
      return res.status(400).json({ success: false, error: { code: 'MISSING_EVENT_ID', message: 'eventId is required.' } });
    }

    // Idempotency guard: UNIQUE (provider, provider_event_id)
    const already = await prisma.paymentWebhookEvent.findUnique({
      where: { provider_providerEventId: { provider: providerName, providerEventId: parsed.eventId } },
    });
    if (already) {
      return sendSuccess(res, { idempotentDuplicate: true, processed: true });
    }

    await prisma.paymentWebhookEvent.create({
      data: {
        provider: providerName,
        providerEventId: parsed.eventId,
        eventType: parsed.eventType,
        payloadJson: req.body as object,
        signatureValid: true,
      },
    });

    if (!parsed.providerOrderId) {
      return sendSuccess(res, { received: true, ignored: true });
    }

    const payment = await prisma.payment.findUnique({
      where: { providerOrderId: parsed.providerOrderId },
      include: {
        membershipPurchase: { include: { snapshot: true } },
        booking: { include: { property: true, reservations: true, priceSnapshot: true } },
        quotationVersion: { include: { quotation: { include: { eventRequest: true } } } },
      },
    });
    if (!payment) {
      return sendSuccess(res, { received: true, unknownOrder: true });
    }

    if (parsed.status === 'FAILED') {
      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'FAILED', failureReason: parsed.failureReason ?? 'Payment failed' },
        });
        await tx.paymentWebhookEvent.update({
          where: { provider_providerEventId: { provider: providerName, providerEventId: parsed.eventId } },
          data: { processedAt: new Date() },
        });
      });
      await sendNotification({
        userId: payment.userId,
        eventType: 'PAYMENT_FAILED',
        title: 'Payment Failed',
        body: `Payment ${payment.paymentReference} failed. Please retry before your hold expires.`,
      });
      return sendSuccess(res, { received: true, status: 'FAILED' });
    }

    if (parsed.status === 'SUCCESS') {
      let notifyPayload: { userId: string; eventType: string; title: string; body: string; linkUrl?: string } | null = null;

      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'SUCCESS',
            providerPaymentId: parsed.providerPaymentId ?? payment.paymentReference,
            gatewayFee: parsed.gatewayFee ?? 0,
            verifiedAt: new Date(),
          },
        });

        // A. Activate individual membership strictly belonging to purchasing account
        if (payment.membershipPurchaseId && payment.membershipPurchase?.snapshot) {
          const mp = payment.membershipPurchase;
          const snap = mp.snapshot!;
          const defaults = await getBusinessDefaults();
          await tx.membershipPurchase.update({ where: { id: mp.id }, data: { status: 'ACTIVE' } });

          const existingActive = defaults.stackRenewal
            ? await tx.membership.findFirst({ where: { userId: mp.userId, status: 'ACTIVE', expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' } })
            : null;
          const startsAt = existingActive ? existingActive.expiresAt : new Date();
          const expiresAt = new Date(startsAt.getTime() + snap.durationDays * 24 * 60 * 60 * 1000);

          const membership = await tx.membership.create({
            data: {
              membershipNumber: generateCode('BRV-M'),
              qrVerificationToken: generateCode('QR') + Math.random().toString(36).slice(2, 10).toUpperCase(),
              userId: mp.userId,
              purchaseId: mp.id,
              status: 'ACTIVE',
              startsAt,
              expiresAt,
            },
          });
          await tx.membershipHistory.create({
            data: {
              membershipId: membership.id,
              toStatus: 'ACTIVE',
              reason: mp.isRenewal ? 'Activated via verified renewal payment' : 'Activated via verified purchase payment',
            },
          });
          await postLedgerEntry(tx, {
            accountScope: 'BRINDHAVAN_MEMBERSHIP',
            entryType: 'MEMBERSHIP_FEE',
            amount: Number(mp.totalAmount),
            currency: mp.currency,
            description: `Individual membership ${membership.membershipNumber} (${snap.planName})`,
            paymentId: payment.id,
          });
          notifyPayload = {
            userId: mp.userId,
            eventType: 'MEMBERSHIP_ACTIVATED',
            title: 'Brindhavan Membership Activated',
            body: `Your individual membership ${membership.membershipNumber} (${snap.planName}) is active until ${expiresAt.toISOString().slice(0, 10)}.`,
            linkUrl: '/dashboard/membership',
          };
        }

        // B. Confirm booking (handling late webhook after hold expiry safely!)
        if (payment.bookingId && payment.booking) {
          const b = payment.booking;
          const heldCount = await tx.inventoryReservation.count({ where: { bookingId: b.id, status: 'HELD' } });
          const expiredHold = b.status === 'EXPIRED' || (b.holdExpiresAt && b.holdExpiresAt < new Date());
          let canConfirm = true;

          if (b.bookingType !== 'SPECIAL_REQUEST' && (heldCount === 0 || expiredHold)) {
            // Re-check every previously assigned room/night inside transaction!
            const nights = expandStayNights(b.checkInDate.toISOString().slice(0, 10), b.checkOutDate.toISOString().slice(0, 10));
            const priorRooms = [...new Set(b.reservations.map((r) => r.roomId))];
            if (priorRooms.length > 0) {
              const conflict = await tx.inventoryReservation.findFirst({
                where: {
                  roomId: { in: priorRooms },
                  stayDate: { in: nights },
                  status: { in: ['CONFIRMED', 'BLOCKED'] },
                  bookingId: { not: b.id },
                },
              });
              if (conflict) {
                canConfirm = false;
              } else {
                // Safely reclaim held/expired reservations -> CONFIRMED
                await tx.inventoryReservation.updateMany({
                  where: { bookingId: b.id, status: { in: ['HELD', 'EXPIRED'] } },
                  data: { status: 'CONFIRMED', holdExpiresAt: null },
                });
              }
            }
          }

          if (canConfirm) {
            await tx.inventoryReservation.updateMany({
              where: { bookingId: b.id, status: 'HELD' },
              data: { status: 'CONFIRMED', holdExpiresAt: null },
            });
            await tx.booking.update({
              where: { id: b.id },
              data: { status: 'CONFIRMED', confirmedAt: new Date(), holdExpiresAt: null },
            });
            await tx.bookingStatusHistory.create({
              data: {
                bookingId: b.id,
                fromStatus: b.status,
                toStatus: 'CONFIRMED',
                reason: 'Confirmed after verified signed payment webhook',
              },
            });
            await recordConfirmedBookingFinancials(tx, {
              bookingId: b.id,
              paymentId: payment.id,
              gatewayFee: parsed.gatewayFee ?? 0,
            });
            notifyPayload = {
              userId: b.userId,
              eventType: 'BOOKING_CONFIRMED',
              title: `Booking ${b.bookingCode} Confirmed`,
              body: `Your stay at ${b.property.name} is confirmed.`,
              linkUrl: `/dashboard/bookings/${b.id}`,
            };
          } else {
            // Hold expired AND room was sold to another member -> AUTO REFUND!
            const provRef = await provider.initiateRefund({
              providerPaymentId: parsed.providerPaymentId ?? payment.paymentReference,
              amount: Number(payment.amount),
              currency: payment.currency,
              reason: 'Auto-refund: inventory hold expired and room became unavailable',
            });
            const refund = await tx.refund.create({
              data: {
                refundReference: generateCode('REF'),
                paymentId: payment.id,
                amount: Number(payment.amount),
                currency: payment.currency,
                reason: 'Inventory hold expired and room sold out before late payment confirmation',
                status: provRef.status,
                providerRefundId: provRef.providerRefundId,
                processedAt: provRef.status === 'SUCCESS' ? new Date() : null,
              },
            });
            await tx.payment.update({ where: { id: payment.id }, data: { status: provRef.status === 'SUCCESS' ? 'REFUNDED' : 'REFUND_PENDING' } });
            await tx.bookingStatusHistory.create({
              data: {
                bookingId: b.id,
                fromStatus: b.status,
                toStatus: 'EXPIRED',
                reason: `Late payment received after sell-out; auto-refund ${refund.refundReference} initiated.`,
              },
            });
            await postLedgerEntry(tx, {
              accountScope: b.property.ownershipType === 'BRINDHAVAN_OWNED' ? 'BRINDHAVAN_OWNED' : 'THIRD_PARTY',
              entryType: 'REFUND',
              amount: -Number(payment.amount),
              currency: payment.currency,
              description: `Late-webhook auto-refund for ${b.bookingCode}`,
              ownerId: b.property.ownerId,
              propertyId: b.propertyId,
              bookingId: b.id,
              paymentId: payment.id,
              refundId: refund.id,
            });
            notifyPayload = {
              userId: b.userId,
              eventType: 'REFUND_INITIATED',
              title: `Auto-Refund Initiated for ${b.bookingCode}`,
              body: `Your hold expired before payment arrived and the room was booked. A full refund (${refund.refundReference}) has been initiated.`,
            };
          }
        }

        // C. Confirm Event request upon verified advance payment
        if (payment.quotationVersionId && payment.quotationVersion?.quotation.eventRequest) {
          const er = payment.quotationVersion.quotation.eventRequest;
          if (payment.purpose === 'EVENT_ADVANCE') {
            await tx.eventRequest.update({ where: { id: er.id }, data: { status: 'CONFIRMED' } });
            notifyPayload = {
              userId: er.userId,
              eventType: 'EVENT_CONFIRMED',
              title: `Event ${er.requestCode} Confirmed`,
              body: 'Your event advance payment has been verified and your booking is confirmed.',
              linkUrl: '/dashboard/events',
            };
          } else if (payment.purpose === 'EVENT_BALANCE') {
            notifyPayload = {
              userId: er.userId,
              eventType: 'EVENT_BALANCE_PAID',
              title: `Event Balance Verified (${er.requestCode})`,
              body: 'Your remaining event balance payment has been verified.',
              linkUrl: '/dashboard/events',
            };
          }
        }

        await tx.paymentWebhookEvent.update({
          where: { provider_providerEventId: { provider: providerName, providerEventId: parsed.eventId } },
          data: { processedAt: new Date() },
        });
      });

      if (notifyPayload) await sendNotification(notifyPayload);
    }

    return sendSuccess(res, { received: true, processed: true });
  } catch (err) {
    return next(err);
  }
});

// DEV-ONLY helper: triggers a REAL HMAC-signed webhook loop against this server's own webhook route.
// Disabled strictly in production or when using live payment providers.
router.post(
  '/sandbox/simulate-webhook',
  requireAuth,
  validateBody(z.object({ paymentId: z.string().uuid(), outcome: z.enum(['SUCCEEDED', 'FAILED']).default('SUCCEEDED') })),
  async (req, res, next) => {
    try {
      if (env.NODE_ENV === 'production' || env.PAYMENT_PROVIDER !== 'sandbox') {
        throw Errors.forbidden('Sandbox webhook simulation is disabled in this environment.');
      }
      const payment = await prisma.payment.findUnique({ where: { id: req.body.paymentId } });
      if (!payment) throw Errors.notFound('Payment');
      if (payment.userId !== req.auth!.userId && !hasRole(req.auth, 'ADMIN')) throw Errors.forbidden();

      const payload = JSON.stringify({
        eventId: generateCode('SBXEVT'),
        eventType: req.body.outcome === 'SUCCEEDED' ? 'payment.succeeded' : 'payment.failed',
        data: {
          providerOrderId: payment.providerOrderId,
          providerPaymentId: generateCode('SBXPAY'),
          gatewayFee: Math.round(Number(payment.amount) * 0.02 * 100) / 100,
          ...(req.body.outcome === 'FAILED' ? { failureReason: 'Simulated sandbox failure' } : {}),
        },
      });
      const signature = computeHmacSignature(Buffer.from(payload), env.PAYMENT_WEBHOOK_SECRET);
      const hookUrl = `http://127.0.0.1:${env.API_PORT}${env.API_PREFIX}/payments/webhooks/sandbox`;
      const resp = await fetch(hookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-webhook-signature': signature },
        body: payload,
      });
      const json = await resp.json();
      return sendSuccess(res, { simulated: true, webhookStatus: resp.status, webhookResponse: json });
    } catch (err) {
      return next(err);
    }
  },
);

// Admin manual refund execution
router.post(
  '/refunds',
  requireAuth,
  requireRoles('ADMIN'),
  validateBody(
    z.object({
      paymentId: z.string().uuid(),
      amount: z.number().positive(),
      reason: z.string().trim().min(5).max(500),
    }),
  ),
  async (req, res, next) => {
    try {
      const payment = await prisma.payment.findUnique({
        where: { id: req.body.paymentId },
        include: { refunds: true, booking: { include: { property: true } } },
      });
      if (!payment) throw Errors.notFound('Payment');
      if (payment.status !== 'SUCCESS' && payment.status !== 'PARTIALLY_REFUNDED') {
        throw Errors.conflict('NOT_REFUNDABLE', 'Only successful payments can be refunded.');
      }

      const alreadyRefunded = payment.refunds
        .filter((r) => ['SUCCESS', 'PROCESSING', 'APPROVED', 'PENDING'].includes(r.status))
        .reduce((s, r) => s + Number(r.amount), 0);
      if (alreadyRefunded + req.body.amount > Number(payment.amount)) {
        throw Errors.badRequest('EXCEEDS_PAID', 'Refund amount exceeds remaining refundable balance.');
      }

      const provider = getPaymentProvider(payment.provider as 'sandbox');
      const provRef = await provider.initiateRefund({
        providerPaymentId: payment.providerPaymentId ?? payment.paymentReference,
        amount: req.body.amount,
        currency: payment.currency,
        reason: req.body.reason,
      });

      const refund = await prisma.$transaction(async (tx) => {
        const ref = await tx.refund.create({
          data: {
            refundReference: generateCode('REF'),
            paymentId: payment.id,
            amount: req.body.amount,
            currency: payment.currency,
            reason: req.body.reason,
            status: provRef.status,
            providerRefundId: provRef.providerRefundId,
            approvedById: req.auth!.userId,
            processedAt: provRef.status === 'SUCCESS' ? new Date() : null,
          },
        });
        const totalAfter = alreadyRefunded + req.body.amount;
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: totalAfter >= Number(payment.amount) ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
        });
        await postLedgerEntry(tx, {
          accountScope: payment.membershipPurchaseId
            ? 'BRINDHAVAN_MEMBERSHIP'
            : payment.booking?.property.ownershipType === 'BRINDHAVAN_OWNED'
              ? 'BRINDHAVAN_OWNED'
              : 'THIRD_PARTY',
          entryType: 'REFUND',
          amount: -req.body.amount,
          currency: payment.currency,
          description: `Admin refund: ${req.body.reason}`,
          ownerId: payment.booking?.property.ownerId ?? null,
          propertyId: payment.booking?.propertyId ?? null,
          bookingId: payment.bookingId ?? null,
          paymentId: payment.id,
          refundId: ref.id,
          createdById: req.auth!.userId,
        });
        return ref;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        action: 'ADMIN_REFUND_ISSUED',
        entityType: 'refund',
        entityId: refund.id,
        afterJson: { amount: req.body.amount, paymentId: payment.id },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, refund, 201);
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
