import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { roundMoney } from '../../common/pricing.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { getBusinessDefaults } from '../../services/settings.js';

const router = Router();

// Public: list active membership plans
router.get('/plans', async (_req, res, next) => {
  try {
    const plans = await prisma.membershipPlan.findMany({
      where: { isActive: true, deletedAt: null },
      include: { benefits: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { sortOrder: 'asc' },
    });
    return sendSuccess(res, plans);
  } catch (err) {
    return next(err);
  }
});

// Public zero-PII digital membership QR verification (for hotel front-desk check-in)
router.get('/verify/:codeOrToken', async (req, res, next) => {
  try {
    const raw = String(req.params.codeOrToken || '').trim();
    if (!raw) throw Errors.badRequest('MISSING_CODE', 'Membership code or QR token is required.');

    const m = await prisma.membership.findFirst({
      where: { OR: [{ qrVerificationToken: raw }, { membershipNumber: raw.toUpperCase() }] },
      include: {
        user: { select: { fullName: true } },
        purchase: { include: { snapshot: { select: { planName: true } } } },
      },
    });
    if (!m) {
      return res.status(404).json({
        success: false,
        data: { valid: false },
        error: { code: 'MEMBERSHIP_NOT_FOUND', message: 'Membership verification record not found.' },
      });
    }

    const effectiveExpiry = new Date(m.expiresAt.getTime() + m.gracePeriodDays * 24 * 60 * 60 * 1000);
    const valid = m.status === 'ACTIVE' && effectiveExpiry > new Date();
    const parts = m.user.fullName.trim().split(/\s+/);
    const maskedHolder = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];

    return sendSuccess(res, {
      valid,
      membershipNumber: m.membershipNumber,
      planName: m.purchase.snapshot?.planName ?? 'Individual Membership',
      status: m.status,
      expiresAt: m.expiresAt,
      holderDisplay: maskedHolder,
      nonTransferable: true,
    });
  } catch (err) {
    return next(err);
  }
});

// Member: current individual membership
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const membership = await prisma.membership.findFirst({
      where: { userId: req.auth!.userId },
      include: {
        purchase: { include: { snapshot: true } },
        history: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { expiresAt: 'desc' },
    });
    return sendSuccess(res, membership);
  } catch (err) {
    return next(err);
  }
});

// Member: purchase & renewal history
router.get('/history', requireAuth, async (req, res, next) => {
  try {
    const purchases = await prisma.membershipPurchase.findMany({
      where: { userId: req.auth!.userId },
      include: { snapshot: true, membership: true, payments: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, purchases);
  } catch (err) {
    return next(err);
  }
});

async function createPendingMembershipPurchase(userId: string, planId: string, isRenewal: boolean) {
  const plan = await prisma.membershipPlan.findFirst({
    where: { id: planId, isActive: true, deletedAt: null },
    include: { benefits: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!plan) throw Errors.notFound('Membership plan');

  const defaults = await getBusinessDefaults();
  const baseAmount = roundMoney(Number(plan.price));
  const taxAmount = roundMoney((baseAmount * defaults.taxRatePercent) / 100);
  const totalAmount = roundMoney(baseAmount + taxAmount);

  // Never activate membership here — activation happens strictly on verified signed payment webhook!
  return prisma.membershipPurchase.create({
    data: {
      purchaseCode: generateCode('MP'),
      userId,
      planId: plan.id,
      isRenewal,
      status: 'PENDING_PAYMENT',
      amount: baseAmount,
      taxAmount,
      totalAmount,
      currency: plan.currency,
      snapshot: {
        create: {
          planCode: plan.code,
          planName: plan.name,
          price: plan.price,
          currency: plan.currency,
          durationDays: plan.durationDays,
          bookingDiscountPercent: plan.bookingDiscountPercent,
          advanceBookingWindowDays: plan.advanceBookingWindowDays,
          maxRoomsPerBooking: plan.maxRoomsPerBooking,
          allowSpecialBooking: plan.allowSpecialBooking,
          allowEventBooking: plan.allowEventBooking,
          allowEntireProperty: plan.allowEntireProperty,
          benefitsJson: plan.benefits.map((b) => b.label),
        },
      },
    },
    include: { snapshot: true },
  });
}

router.post('/purchase', requireAuth, validateBody(z.object({ planId: z.string().uuid() })), async (req, res, next) => {
  try {
    const purchase = await createPendingMembershipPurchase(req.auth!.userId, req.body.planId, false);
    return sendSuccess(res, purchase, 201);
  } catch (err) {
    return next(err);
  }
});

router.post('/renew', requireAuth, validateBody(z.object({ planId: z.string().uuid() })), async (req, res, next) => {
  try {
    const purchase = await createPendingMembershipPurchase(req.auth!.userId, req.body.planId, true);
    return sendSuccess(res, purchase, 201);
  } catch (err) {
    return next(err);
  }
});

export default router;
