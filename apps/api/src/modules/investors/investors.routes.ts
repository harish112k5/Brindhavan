import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError, Errors } from '../../common/errors.js';
import { computeSimpleInterest, generateInterestSchedule, type InterestFrequencyType } from '../../common/interest.js';
import { roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { requireAuth, requireRoles, signAccessToken } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { getSetting } from '../../services/settings.js';
import { writeAuditLog } from '../../services/audit.js';
import { recordSecurityEvent } from '../../services/securityEvents.js';

const router = Router();

function encryptBankAccount(raw: string): string {
  const key = crypto.createHash('sha256').update(env.BANK_ENCRYPTION_KEY).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

async function assertInvestmentModuleEnabled(roles?: string[]) {
  const isAdmin = roles?.includes('ADMIN') || roles?.includes('SUPER_ADMIN');
  if (isAdmin) return;
  const enabled = await getSetting<boolean>('investment_module_enabled', true);
  if (!enabled) throw Errors.forbidden('The Investor Portal is currently paused by platform administrators.');
}

async function requireApprovedInvestorAccess(userId: string, roles: string[]) {
  await assertInvestmentModuleEnabled(roles);
  const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
  if (isAdmin) {
    return null;
  }
  const investor = await prisma.investor.findUnique({ where: { userId } });
  if (!investor) throw Errors.forbidden('Investor profile not found. Please submit your KYC registration first.');
  if (investor.status !== 'APPROVED') {
    throw new AppError(
      403,
      'INVESTOR_NOT_APPROVED',
      investor.status === 'SUSPENDED' || investor.status === 'REJECTED'
        ? `Your investor portal access is locked (${investor.status}). ${investor.rejectionReason ?? 'Please contact Admin.'}`
        : `Your investor KYC status is ${investor.status}. Access unlocks once Admin approves your account.`,
    );
  }
  return investor;
}

// Approved Investor or Admin: Browse ACTIVE investment opportunities (locked/unapproved investors blocked)
router.get('/plans', requireAuth, requireRoles('INVESTOR', 'ADMIN', 'SUPER_ADMIN'), async (req, res, next) => {
  try {
    await requireApprovedInvestorAccess(req.auth!.userId, req.auth!.roles);
    const collectionEnabled = await getSetting<boolean>('investment_collection_enabled', false);
    const plans = await prisma.investmentPlan.findMany({
      where: {
        ...(req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN')
          ? {}
          : { status: 'ACTIVE' }),
      },
      include: { property: { select: { id: true, name: true, city: true } } },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return sendSuccess(res, { collectionEnabled, plans });
  } catch (err) {
    return next(err);
  }
});

// Live server-authoritative Investment Amount -> Interest Dates & Payout Schedule Calculator (for BOTH Investor & Admin)
router.post(
  '/calculator',
  requireAuth,
  requireRoles('INVESTOR', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      planId: z.string().uuid().optional(),
      principalAmount: z.number().positive().max(1000000000),
      annualRatePercent: z.number().nonnegative().max(100).optional(),
      durationMonths: z.number().int().min(1).max(240).optional(),
      paymentFrequency: z.enum(['MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'AT_MATURITY']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      await requireApprovedInvestorAccess(req.auth!.userId, req.auth!.roles);

      let annualRatePercent = req.body.annualRatePercent ?? 0;
      let durationMonths = req.body.durationMonths ?? 12;
      let paymentFrequency: InterestFrequencyType = req.body.paymentFrequency ?? 'MONTHLY';
      let planMeta: { id: string; name: string; minAmount: number; maxAmount: number; currency: string; status: string } | null = null;
      let outOfRange = false;

      if (req.body.planId) {
        const plan = await prisma.investmentPlan.findUnique({ where: { id: req.body.planId } });
        if (!plan) throw Errors.notFound('Investment plan');
        annualRatePercent = Number(plan.annualRatePercent);
        durationMonths = plan.durationMonths;
        paymentFrequency = plan.paymentFrequency as InterestFrequencyType;
        planMeta = {
          id: plan.id,
          name: plan.name,
          minAmount: Number(plan.minAmount),
          maxAmount: Number(plan.maxAmount),
          currency: plan.currency,
          status: plan.status,
        };
        outOfRange = req.body.principalAmount < planMeta.minAmount || req.body.principalAmount > planMeta.maxAmount;
      }

      const startIso = req.body.startDate ?? new Date().toISOString().slice(0, 10);
      const startsAt = new Date(`${startIso}T00:00:00.000Z`);
      const { totalInterest, maturityDate, installments } = generateInterestSchedule({
        principal: roundMoney(req.body.principalAmount),
        annualRatePercent,
        durationMonths,
        frequency: paymentFrequency,
        startsAt,
      });

      return sendSuccess(res, {
        plan: planMeta,
        outOfRange,
        principalAmount: roundMoney(req.body.principalAmount),
        annualRatePercent,
        durationMonths,
        paymentFrequency,
        calculationMethod: 'SIMPLE',
        startDate: startIso,
        maturityDate: maturityDate.toISOString().slice(0, 10),
        totalInterest,
        totalMaturityAmount: roundMoney(req.body.principalAmount + totalInterest),
        schedule: installments.map((inst) => ({
          installmentNo: inst.installmentNo,
          dueDate: inst.dueDate.toISOString().slice(0, 10),
          scheduledAmount: inst.scheduledAmount,
        })),
      });
    } catch (err) {
      return next(err);
    }
  },
);

// Investor Registration (assigns INVESTOR role & returns refreshed JWT immediately)
router.post(
  '/register',
  requireAuth,
  validateBody(
    z.object({
      address: z.string().trim().min(5).max(300),
      taxIdentifier: z.string().max(40).optional(),
      nomineeName: z.string().max(120).optional(),
      nomineeRelation: z.string().max(60).optional(),
      bankAccountHolder: z.string().max(120).optional(),
      bankName: z.string().max(120).optional(),
      bankAccountNumber: z.string().min(6).max(32).optional(),
      bankRoutingCode: z.string().max(32).optional(),
      acceptAgreement: z.boolean().refine((v) => v === true, 'You must accept the investor agreement terms'),
    }),
  ),
  async (req, res, next) => {
    try {
      const isAdmin = req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN');
      if (!isAdmin) {
        throw new AppError(
          403,
          'ADMIN_ONLY_CREATION',
          'Investor accounts can only be created by a Brindhavan Administrator. Please contact support to request investor credentials.',
        );
      }
      await assertInvestmentModuleEnabled();
      const onboardingEnabled = await getSetting<boolean>('investor_onboarding_enabled', true);
      if (!onboardingEnabled) throw Errors.forbidden('Investor onboarding is currently paused.');

      const existing = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
      if (existing) throw Errors.conflict('INVESTOR_EXISTS', 'An investor profile already exists for this account.');

      const investorRole = await prisma.role.findUnique({ where: { code: 'INVESTOR' } });
      if (!investorRole) throw new Error('INVESTOR role missing; run database seed.');

      const investor = await prisma.$transaction(async (tx) => {
        const created = await tx.investor.create({
          data: {
            userId: req.auth!.userId,
            investorCode: generateCode('INV'),
            address: req.body.address,
            taxIdentifier: req.body.taxIdentifier,
            nomineeName: req.body.nomineeName,
            nomineeRelation: req.body.nomineeRelation,
            bankAccountHolder: req.body.bankAccountHolder,
            bankName: req.body.bankName,
            bankAccountLast4: req.body.bankAccountNumber ? String(req.body.bankAccountNumber).slice(-4) : null,
            bankAccountEnc: req.body.bankAccountNumber ? encryptBankAccount(String(req.body.bankAccountNumber)) : null,
            bankRoutingCode: req.body.bankRoutingCode ? String(req.body.bankRoutingCode).toUpperCase() : null,
            agreementVersion: 'v1.0',
            agreementAcceptedAt: new Date(),
            status: 'KYC_PENDING',
          },
          select: {
            id: true,
            investorCode: true,
            status: true,
            address: true,
            bankName: true,
            bankAccountLast4: true,
            createdAt: true,
          },
        });
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: req.auth!.userId, roleId: investorRole.id } },
          update: {},
          create: { userId: req.auth!.userId, roleId: investorRole.id },
        });
        await tx.investorVerification.create({
          data: {
            investorId: created.id,
            fromStatus: 'KYC_PENDING',
            toStatus: 'KYC_PENDING',
            reviewerId: req.auth!.userId,
            notes: 'Investor registration submitted',
          },
        });
        return created;
      });

      const refreshedUser = await prisma.user.findUniqueOrThrow({
        where: { id: req.auth!.userId },
        include: { roles: { include: { role: true } }, owner: { select: { id: true } } },
      });
      const roles = refreshedUser.roles.map((r) => r.role.code);
      const accessToken = signAccessToken({
        sub: refreshedUser.id,
        sid: req.auth!.sessionId,
        email: refreshedUser.email,
        roles,
        ownerId: refreshedUser.owner?.id ?? null,
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'INVESTOR',
        action: 'INVESTOR_REGISTER',
        entityType: 'investor',
        entityId: investor.id,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, { ...investor, accessToken, roles }, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/documents',
  requireAuth,
  requireRoles('INVESTOR'),
  validateBody(
    z.object({
      documentType: z.string().trim().min(2).max(60),
      storageKey: z.string().trim().min(3).max(300),
      fileName: z.string().trim().min(1).max(200),
      mimeType: z.string().trim().min(3).max(100),
      fileSize: z.number().int().positive().max(15 * 1024 * 1024),
    }),
  ),
  async (req, res, next) => {
    try {
      const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
      if (!investor) throw Errors.notFound('Investor profile');
      const doc = await prisma.investorDocument.create({ data: { investorId: investor.id, ...req.body } });
      return sendSuccess(res, doc, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Investor Dashboard (strictly gated by global module switch AND Admin APPROVED status)
router.get('/dashboard', requireAuth, requireRoles('INVESTOR'), async (req, res, next) => {
  try {
    await requireApprovedInvestorAccess(req.auth!.userId, req.auth!.roles);
    const investor = await prisma.investor.findUnique({
      where: { userId: req.auth!.userId },
      select: {
        id: true,
        investorCode: true,
        status: true,
        rejectionReason: true,
        bankName: true,
        bankAccountLast4: true,
        agreementVersion: true,
        nomineeName: true,
        verifications: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    if (!investor) throw Errors.notFound('Investor profile');

    const [investments, collectionEnabled] = await Promise.all([
      prisma.investment.findMany({
        where: { investorId: investor.id },
        include: {
          plan: { select: { name: true, investmentModel: true } },
          interestSchedules: { orderBy: { dueDate: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      getSetting<boolean>('investment_collection_enabled', false),
    ]);

    const summary = investments.reduce(
      (acc, inv) => {
        const principal = Number(inv.principalAmount);
        const repaid = Number(inv.principalRepaidAmt);
        const interestProj = Number(inv.totalInterestProj);
        const interestPaid = Number(inv.interestPaidTotal);
        if (['ACTIVE', 'MATURED'].includes(inv.status)) acc.activeInvestments += 1;
        if (inv.status === 'PENDING_APPROVAL' || inv.status === 'PENDING_PAYMENT') acc.pendingInvestments += 1;
        if (inv.status === 'COMPLETED') acc.completedInvestments += 1;
        acc.totalInvestedPrincipal += principal;
        acc.outstandingPrincipal += Math.max(0, principal - repaid);
        acc.projectedInterest += interestProj;
        acc.interestReceived += interestPaid;
        acc.outstandingInterest += Math.max(0, interestProj - interestPaid);
        return acc;
      },
      {
        activeInvestments: 0,
        pendingInvestments: 0,
        completedInvestments: 0,
        totalInvestedPrincipal: 0,
        outstandingPrincipal: 0,
        projectedInterest: 0,
        interestReceived: 0,
        outstandingInterest: 0,
      },
    );

    const upcomingInterest = investments
      .flatMap((i) => i.interestSchedules.map((s) => ({ ...s, investmentCode: i.investmentCode })))
      .filter((s) => ['SCHEDULED', 'DUE', 'OVERDUE'].includes(s.status))
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
      .slice(0, 5);

    return sendSuccess(res, {
      investor,
      collectionEnabled,
      summary: {
        ...summary,
        totalInvestedPrincipal: roundMoney(summary.totalInvestedPrincipal),
        outstandingPrincipal: roundMoney(summary.outstandingPrincipal),
        projectedInterest: roundMoney(summary.projectedInterest),
        interestReceived: roundMoney(summary.interestReceived),
        outstandingInterest: roundMoney(summary.outstandingInterest),
      },
      upcomingInterest,
      investments,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/investments', requireAuth, requireRoles('INVESTOR'), async (req, res, next) => {
  try {
    await requireApprovedInvestorAccess(req.auth!.userId, req.auth!.roles);
    const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
    if (!investor) throw Errors.notFound('Investor profile');
    const list = await prisma.investment.findMany({
      where: { investorId: investor.id },
      include: { plan: true, agreement: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

// Create investment application (blocked when investment_collection_enabled=false unless DEV sandbox!)
router.post(
  '/investments',
  requireAuth,
  requireRoles('INVESTOR'),
  validateBody(
    z.object({
      planId: z.string().uuid(),
      principalAmount: z.number().positive(),
      acceptAgreement: z.boolean().refine((v) => v === true, 'You must accept the investment agreement snapshot'),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertInvestmentModuleEnabled();
      const collectionEnabled = await getSetting<boolean>('investment_collection_enabled', false);
      if (!collectionEnabled) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'INVESTMENT_COLLECTION_DISABLED',
            message: 'Live investment collection is currently disabled pending legal approval.',
          },
          requestId: res.locals.requestId,
        });
      }

      const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
      if (!investor || investor.status !== 'APPROVED') {
        throw Errors.forbidden('Your investor KYC must be APPROVED before applying for an investment.');
      }

      const plan = await prisma.investmentPlan.findFirst({ where: { id: req.body.planId, status: 'ACTIVE' } });
      if (!plan) throw Errors.notFound('Active investment plan');

      const principal = roundMoney(req.body.principalAmount);
      if (principal < Number(plan.minAmount) || principal > Number(plan.maxAmount)) {
        throw Errors.badRequest(
          'AMOUNT_OUT_OF_RANGE',
          `Investment amount must be between ${plan.currency} ${plan.minAmount} and ${plan.currency} ${plan.maxAmount}.`,
        );
      }

      const totalInterestProj = computeSimpleInterest({
        principal,
        annualRatePercent: Number(plan.annualRatePercent),
        durationMonths: plan.durationMonths,
      });

      const created = await prisma.investment.create({
        data: {
          investmentCode: generateCode('INVT'),
          investorId: investor.id,
          planId: plan.id,
          principalAmount: principal,
          currency: plan.currency,
          totalInterestProj,
          status: 'PENDING_APPROVAL',
          agreement: {
            create: {
              planName: plan.name,
              investmentModel: plan.investmentModel,
              agreementVersion: plan.agreementVersion,
              principalAmount: principal,
              annualRatePercent: plan.annualRatePercent,
              durationMonths: plan.durationMonths,
              calculationMethod: plan.calculationMethod,
              paymentFrequency: plan.paymentFrequency,
              earlyWithdrawalTerms: plan.earlyWithdrawalTerms,
              applicableDeductions: plan.applicableDeductions,
              termsSummary: `Simple interest at ${plan.annualRatePercent}% p.a. for ${plan.durationMonths} months. Principal tracked separately from Brindhavan operating revenue.`,
            },
          },
        },
        include: { agreement: true, plan: true },
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'INVESTOR',
        action: 'INVESTMENT_APPLICATION_CREATED',
        entityType: 'investment',
        entityId: created.id,
        afterJson: { principal, planId: plan.id },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, created, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/investments/:id', requireAuth, requireRoles('INVESTOR'), async (req, res, next) => {
  try {
    const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
    if (!investor) throw Errors.notFound('Investor profile');
    const inv = await prisma.investment.findUnique({
      where: { id: req.params.id },
      include: { plan: true, agreement: true, interestSchedules: { orderBy: { installmentNo: 'asc' } }, interestPayments: true, principalRepayments: true },
    });
    if (!inv) throw Errors.notFound('Investment');
    if (inv.investorId !== investor.id) {
      await recordSecurityEvent({
        eventType: 'IDOR_INVESTMENT_ACCESS_ATTEMPT',
        severity: 'HIGH',
        actorUserId: req.auth!.userId,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
        description: `Investor ${investor.id} attempted to access investment ${inv.id} belonging to another investor`,
      });
      throw Errors.forbidden('You cannot access another investor’s investment.');
    }
    return sendSuccess(res, inv);
  } catch (err) {
    return next(err);
  }
});

router.get('/investments/:id/schedule', requireAuth, requireRoles('INVESTOR'), async (req, res, next) => {
  try {
    const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
    if (!investor) throw Errors.notFound('Investor profile');
    const inv = await prisma.investment.findFirst({ where: { id: req.params.id, investorId: investor.id } });
    if (!inv) throw Errors.notFound('Investment');
    const schedules = await prisma.investmentInterestSchedule.findMany({
      where: { investmentId: inv.id },
      orderBy: { installmentNo: 'asc' },
    });
    return sendSuccess(res, schedules);
  } catch (err) {
    return next(err);
  }
});

router.get('/transactions', requireAuth, requireRoles('INVESTOR'), async (req, res, next) => {
  try {
    const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
    if (!investor) throw Errors.notFound('Investor profile');
    const [interestPayments, principalRepayments] = await Promise.all([
      prisma.investmentInterestPayment.findMany({
        where: { investment: { investorId: investor.id } },
        include: { investment: { select: { investmentCode: true } } },
        orderBy: { paidAt: 'desc' },
      }),
      prisma.investmentPrincipalRepayment.findMany({
        where: { investment: { investorId: investor.id } },
        include: { investment: { select: { investmentCode: true } } },
        orderBy: { repaidAt: 'desc' },
      }),
    ]);
    return sendSuccess(res, { interestPayments, principalRepayments });
  } catch (err) {
    return next(err);
  }
});

router.get('/agreements', requireAuth, requireRoles('INVESTOR'), async (req, res, next) => {
  try {
    const investor = await prisma.investor.findUnique({ where: { userId: req.auth!.userId } });
    if (!investor) throw Errors.notFound('Investor profile');
    const agreements = await prisma.investmentAgreement.findMany({
      where: { investment: { investorId: investor.id } },
      include: { investment: { select: { investmentCode: true, status: true, createdAt: true } } },
      orderBy: { acceptedAt: 'desc' },
    });
    return sendSuccess(res, agreements);
  } catch (err) {
    return next(err);
  }
});

export default router;
