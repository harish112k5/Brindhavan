import argon2 from 'argon2';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { generateInterestSchedule } from '../../common/interest.js';
import { roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { postLedgerEntry } from '../../services/ledger.js';
import { writeAuditLog } from '../../services/audit.js';
import { sendNotification } from '../../services/notify/adapter.js';
import { getSetting } from '../../services/settings.js';

const router = Router();
router.use(requireAuth, requireRoles('ADMIN', 'SUPER_ADMIN'));

// Admin: Investor summary KPIs
router.get('/investors/summary', async (_req, res, next) => {
  try {
    const [totalInvestors, pendingKyc, approvedInvestors, activePlans, investments, portalEnabled, collectionEnabled] = await Promise.all([
      prisma.investor.count(),
      prisma.investor.count({ where: { status: { in: ['KYC_PENDING', 'PENDING', 'UNDER_REVIEW'] } } }),
      prisma.investor.count({ where: { status: 'APPROVED' } }),
      prisma.investmentPlan.count({ where: { status: 'ACTIVE' } }),
      prisma.investment.findMany(),
      getSetting<boolean>('investment_module_enabled', true),
      getSetting<boolean>('investment_collection_enabled', false),
    ]);

    const totals = investments.reduce(
      (acc, i) => {
        acc.totalPrincipal += Number(i.principalAmount);
        acc.interestPaid += Number(i.interestPaidTotal);
        acc.principalRepaid += Number(i.principalRepaidAmt);
        acc.interestDue += Math.max(0, Number(i.totalInterestProj) - Number(i.interestPaidTotal));
        if (i.status === 'COMPLETED') acc.completed += 1;
        return acc;
      },
      { totalPrincipal: 0, interestPaid: 0, principalRepaid: 0, interestDue: 0, completed: 0 },
    );

    return sendSuccess(res, {
      totalInvestors,
      pendingKyc,
      approvedInvestors,
      activePlans,
      totalPrincipal: roundMoney(totals.totalPrincipal),
      outstandingPrincipal: roundMoney(totals.totalPrincipal - totals.principalRepaid),
      interestPaid: roundMoney(totals.interestPaid),
      interestDue: roundMoney(totals.interestDue),
      completedInvestments: totals.completed,
      portalEnabled,
      collectionEnabled,
    });
  } catch (err) {
    return next(err);
  }
});

// Admin Master Switch: Pause / Resume Investor Portal, live collection, or onboarding
router.post(
  '/investors/portal-status',
  validateBody(
    z.object({
      investmentModuleEnabled: z.boolean(),
      investmentCollectionEnabled: z.boolean().optional(),
      investorOnboardingEnabled: z.boolean().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const updates: { key: string; value: boolean }[] = [
        { key: 'investment_module_enabled', value: req.body.investmentModuleEnabled },
      ];
      if (req.body.investmentCollectionEnabled !== undefined) {
        updates.push({ key: 'investment_collection_enabled', value: req.body.investmentCollectionEnabled });
      }
      if (req.body.investorOnboardingEnabled !== undefined) {
        updates.push({ key: 'investor_onboarding_enabled', value: req.body.investorOnboardingEnabled });
      }
      for (const u of updates) {
        await prisma.systemSetting.upsert({
          where: { key: u.key },
          update: { valueJson: u.value },
          create: { key: u.key, valueJson: u.value, category: 'investment', description: `Managed via Admin Investor Portal switch` },
        });
      }
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: 'INVESTOR_PORTAL_SWITCH_UPDATED',
        entityType: 'system_setting',
        entityId: 'investment_module_enabled',
        afterJson: req.body,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, { updated: true, ...req.body });
    } catch (err) {
      return next(err);
    }
  },
);

// Admin-ONLY: Create an Investor account with login credentials (Name, Email, Phone, Password)
router.post(
  '/investors/create',
  validateBody(
    z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      phone: z.string().trim().min(7).max(20),
      password: z
        .string()
        .min(8)
        .max(128)
        .regex(/[A-Z]/, 'Must include an uppercase letter')
        .regex(/[a-z]/, 'Must include a lowercase letter')
        .regex(/[0-9]/, 'Must include a number'),
      address: z.string().trim().min(5).max(300),
      taxIdentifier: z.string().trim().max(40).optional(),
      nomineeName: z.string().trim().max(120).optional(),
      nomineeRelation: z.string().trim().max(60).optional(),
      bankName: z.string().trim().max(120).optional(),
      approveImmediately: z.boolean().default(true),
    }),
  ),
  async (req, res, next) => {
    try {
      const email = req.body.email.toLowerCase();
      const existingEmail = await prisma.user.findUnique({ where: { email } });
      if (existingEmail) throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists.');
      const existingPhone = await prisma.user.findUnique({ where: { phone: req.body.phone } });
      if (existingPhone) throw Errors.conflict('PHONE_EXISTS', 'An account with this mobile number already exists.');

      const investorRole = await prisma.role.findUnique({ where: { code: 'INVESTOR' } });
      if (!investorRole) throw new Error('INVESTOR role missing; run database seed.');
      const passwordHash = await argon2.hash(req.body.password, { type: argon2.argon2id });
      const initialStatus = req.body.approveImmediately ? 'APPROVED' : 'KYC_PENDING';

      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: req.body.fullName,
            email,
            phone: req.body.phone,
            passwordHash,
            emailVerifiedAt: new Date(),
            phoneVerifiedAt: new Date(),
            isActive: true,
          },
          select: { id: true, fullName: true, email: true, phone: true },
        });
        await tx.userRole.create({
          data: { userId: user.id, roleId: investorRole.id, assignedBy: req.auth!.userId },
        });
        const investor = await tx.investor.create({
          data: {
            userId: user.id,
            investorCode: generateCode('INV'),
            address: req.body.address,
            taxIdentifier: req.body.taxIdentifier,
            nomineeName: req.body.nomineeName,
            nomineeRelation: req.body.nomineeRelation,
            bankName: req.body.bankName,
            status: initialStatus,
            verifiedAt: req.body.approveImmediately ? new Date() : null,
            verifiedById: req.body.approveImmediately ? req.auth!.userId : null,
            agreementVersion: 'v1.0',
            agreementAcceptedAt: new Date(),
          },
          include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        });
        await tx.investorVerification.create({
          data: {
            investorId: investor.id,
            fromStatus: initialStatus,
            toStatus: initialStatus,
            reviewerId: req.auth!.userId,
            notes: 'Credentials created directly by Admin',
          },
        });
        return investor;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: 'ADMIN_INVESTOR_CREATED',
        entityType: 'investor',
        entityId: created.id,
        afterJson: { email, phone: req.body.phone, investorCode: created.investorCode, status: initialStatus },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, created, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/investors', async (_req, res, next) => {
  try {
    const list = await prisma.investor.findMany({
      select: {
        id: true,
        investorCode: true,
        status: true,
        address: true,
        bankName: true,
        bankAccountLast4: true,
        rejectionReason: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            memberships: { where: { status: 'ACTIVE' }, select: { membershipNumber: true, expiresAt: true }, take: 1 },
          },
        },
        _count: { select: { investments: true, documents: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/investors/:id/verify',
  validateBody(
    z.object({
      status: z.enum(['UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED']),
      reason: z.string().max(500).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const investor = await prisma.investor.findUnique({ where: { id: req.params.id } });
      if (!investor) throw Errors.notFound('Investor');

      const updated = await prisma.$transaction(async (tx) => {
        const inv = await tx.investor.update({
          where: { id: investor.id },
          data: {
            status: req.body.status,
            rejectionReason: ['REJECTED', 'CHANGES_REQUESTED', 'SUSPENDED'].includes(req.body.status) ? req.body.reason : null,
            verifiedById: req.auth!.userId,
            verifiedAt: req.body.status === 'APPROVED' ? new Date() : investor.verifiedAt,
          },
        });
        await tx.investorVerification.create({
          data: {
            investorId: investor.id,
            fromStatus: investor.status,
            toStatus: req.body.status,
            reviewerId: req.auth!.userId,
            notes: req.body.reason,
          },
        });
        return inv;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: `INVESTOR_${req.body.status}`,
        entityType: 'investor',
        entityId: investor.id,
        afterJson: { status: req.body.status, reason: req.body.reason },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      await sendNotification({
        userId: investor.userId,
        eventType: 'INVESTOR_KYC_UPDATED',
        title: `Investor KYC Status: ${req.body.status}`,
        body: req.body.reason ?? `Your investor verification status is now ${req.body.status}.`,
        linkUrl: '/investor',
      });

      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/investment-plans', async (_req, res, next) => {
  try {
    const plans = await prisma.investmentPlan.findMany({
      include: { property: { select: { name: true } }, _count: { select: { investments: true } } },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return sendSuccess(res, plans);
  } catch (err) {
    return next(err);
  }
});

const planSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().min(5).max(1500),
  investmentModel: z.string().default('BUSINESS_DEBT'),
  propertyId: z.string().uuid().optional().nullable(),
  minAmount: z.number().positive(),
  maxAmount: z.number().positive(),
  durationMonths: z.number().int().min(1).max(240),
  annualRatePercent: z.number().nonnegative().max(100),
  paymentFrequency: z.enum(['MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'AT_MATURITY']).default('MONTHLY'),
  earlyWithdrawalTerms: z.string().max(1000).optional(),
  applicableDeductions: z.string().max(1000).optional(),
  agreementVersion: z.string().default('v1.0'),
  status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'CLOSED', 'ARCHIVED']).default('DRAFT'),
});

router.post('/investment-plans', validateBody(planSchema), async (req, res, next) => {
  try {
    if (req.body.maxAmount < req.body.minAmount) {
      throw Errors.badRequest('INVALID_RANGE', 'maxAmount must be greater than or equal to minAmount.');
    }
    const plan = await prisma.investmentPlan.create({ data: req.body });
    await writeAuditLog({
      actorId: req.auth!.userId,
      actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
      action: 'INVESTMENT_PLAN_CREATED',
      entityType: 'investment_plan',
      entityId: plan.id,
      afterJson: plan,
      ipAddress: req.ip,
      requestId: res.locals.requestId,
    });
    return sendSuccess(res, plan, 201);
  } catch (err) {
    return next(err);
  }
});

router.patch('/investment-plans/:id', validateBody(planSchema.partial()), async (req, res, next) => {
  try {
    const updated = await prisma.investmentPlan.update({
      where: { id: req.params.id },
      data: { ...req.body, isSampleData: false },
    });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

router.get('/investments', async (_req, res, next) => {
  try {
    const list = await prisma.investment.findMany({
      include: {
        investor: { select: { investorCode: true, user: { select: { fullName: true, email: true } } } },
        plan: { select: { name: true, investmentModel: true } },
        agreement: true,
        interestSchedules: { orderBy: { installmentNo: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

// Approve & Activate Investment -> generates immutable simple interest schedule + INVESTMENT_CAPITAL ledger entry
router.post('/investments/:id/approve', async (req, res, next) => {
  try {
    const inv = await prisma.investment.findUnique({ where: { id: req.params.id }, include: { agreement: true, investor: true } });
    if (!inv || !inv.agreement) throw Errors.notFound('Investment');
    if (inv.status === 'ACTIVE') throw Errors.conflict('ALREADY_ACTIVE', 'Investment is already active.');

    const startsAt = new Date();
    const sched = generateInterestSchedule({
      principal: Number(inv.principalAmount),
      annualRatePercent: Number(inv.agreement.annualRatePercent),
      durationMonths: inv.agreement.durationMonths,
      frequency: inv.agreement.paymentFrequency,
      startsAt,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const a = await tx.investment.update({
        where: { id: inv.id },
        data: {
          status: 'ACTIVE',
          startsAt,
          maturityDate: sched.maturityDate,
          totalInterestProj: sched.totalInterest,
          approvedById: req.auth!.userId,
          approvedAt: new Date(),
        },
      });
      await tx.investmentInterestSchedule.createMany({
        data: sched.installments.map((inst) => ({
          investmentId: inv.id,
          installmentNo: inst.installmentNo,
          dueDate: inst.dueDate,
          scheduledAmount: inst.scheduledAmount,
          status: 'SCHEDULED',
        })),
      });
      // CRITICAL: Investment principal is NEVER posted as operating revenue!
      await postLedgerEntry(tx, {
        accountScope: 'INVESTMENT_CAPITAL',
        entryType: 'INVESTMENT_PRINCIPAL_IN',
        amount: Number(inv.principalAmount),
        currency: inv.currency,
        description: `Investment principal received (NOT operating revenue): ${inv.investmentCode}`,
        createdById: req.auth!.userId,
      });
      return a;
    });

    await sendNotification({
      userId: inv.investor.userId,
      eventType: 'INVESTMENT_ACTIVATED',
      title: `Investment ${inv.investmentCode} Activated`,
      body: `Your interest schedule (${sched.installments.length} installments) is now available in your Investor Dashboard.`,
      linkUrl: '/investor',
    });

    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/investments/:id/reject',
  validateBody(z.object({ reason: z.string().trim().min(3).max(500) })),
  async (req, res, next) => {
    try {
      const updated = await prisma.investment.update({
        where: { id: req.params.id },
        data: { status: 'REJECTED', rejectionReason: req.body.reason },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Idempotent interest payment recording (NEVER auto-paid on due date!)
router.post(
  '/investments/:id/interest-payments',
  validateBody(
    z.object({
      scheduleId: z.string().uuid().optional(),
      amount: z.number().positive(),
      paymentRef: z.string().trim().min(3).max(80),
      idempotencyKey: z.string().trim().min(4).max(100),
      notes: z.string().max(400).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const existing = await prisma.investmentInterestPayment.findUnique({ where: { idempotencyKey: req.body.idempotencyKey } });
      if (existing) return sendSuccess(res, { idempotentDuplicate: true, payment: existing });

      const inv = await prisma.investment.findUnique({ where: { id: req.params.id }, include: { investor: true } });
      if (!inv) throw Errors.notFound('Investment');

      const payment = await prisma.$transaction(async (tx) => {
        const created = await tx.investmentInterestPayment.create({
          data: {
            investmentId: inv.id,
            scheduleId: req.body.scheduleId ?? null,
            idempotencyKey: req.body.idempotencyKey,
            amount: req.body.amount,
            currency: inv.currency,
            paymentRef: req.body.paymentRef,
            recordedById: req.auth!.userId,
            notes: req.body.notes,
          },
        });
        await tx.investment.update({
          where: { id: inv.id },
          data: { interestPaidTotal: { increment: req.body.amount } },
        });
        if (req.body.scheduleId) {
          const s = await tx.investmentInterestSchedule.findUnique({ where: { id: req.body.scheduleId } });
          if (s) {
            const newPaid = roundMoney(Number(s.paidAmount) + req.body.amount);
            await tx.investmentInterestSchedule.update({
              where: { id: s.id },
              data: {
                paidAmount: newPaid,
                status: newPaid >= Number(s.scheduledAmount) ? 'PAID' : 'PARTIALLY_PAID',
                paymentRef: req.body.paymentRef,
                paidAt: new Date(),
              },
            });
          }
        }
        await postLedgerEntry(tx, {
          accountScope: 'INVESTMENT_CAPITAL',
          entryType: 'INVESTMENT_INTEREST_OUT',
          amount: -req.body.amount,
          currency: inv.currency,
          description: `Interest paid on ${inv.investmentCode} (ref: ${req.body.paymentRef})`,
          createdById: req.auth!.userId,
        });
        return created;
      });

      await sendNotification({
        userId: inv.investor.userId,
        eventType: 'INTEREST_PAID',
        title: `Interest Payment Recorded (${inv.investmentCode})`,
        body: `Amount ${inv.currency} ${req.body.amount} paid (ref: ${req.body.paymentRef}).`,
        linkUrl: '/investor',
      });

      return sendSuccess(res, payment, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Idempotent principal repayment recording
router.post(
  '/investments/:id/principal-repayments',
  validateBody(
    z.object({
      amount: z.number().positive(),
      paymentRef: z.string().trim().min(3).max(80),
      idempotencyKey: z.string().trim().min(4).max(100),
      notes: z.string().max(400).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const existing = await prisma.investmentPrincipalRepayment.findUnique({ where: { idempotencyKey: req.body.idempotencyKey } });
      if (existing) return sendSuccess(res, { idempotentDuplicate: true, repayment: existing });

      const inv = await prisma.investment.findUnique({ where: { id: req.params.id }, include: { investor: true } });
      if (!inv) throw Errors.notFound('Investment');
      if (Number(inv.principalRepaidAmt) + req.body.amount > Number(inv.principalAmount)) {
        throw Errors.badRequest('EXCEEDS_PRINCIPAL', 'Repayment exceeds outstanding principal balance.');
      }

      const repayment = await prisma.$transaction(async (tx) => {
        const created = await tx.investmentPrincipalRepayment.create({
          data: {
            investmentId: inv.id,
            idempotencyKey: req.body.idempotencyKey,
            amount: req.body.amount,
            currency: inv.currency,
            paymentRef: req.body.paymentRef,
            recordedById: req.auth!.userId,
            notes: req.body.notes,
          },
        });
        const newRepaid = roundMoney(Number(inv.principalRepaidAmt) + req.body.amount);
        const completed = newRepaid >= Number(inv.principalAmount);
        await tx.investment.update({
          where: { id: inv.id },
          data: {
            principalRepaidAmt: newRepaid,
            ...(completed ? { status: 'COMPLETED', completedAt: new Date() } : {}),
          },
        });
        await postLedgerEntry(tx, {
          accountScope: 'INVESTMENT_CAPITAL',
          entryType: 'INVESTMENT_PRINCIPAL_REPAID',
          amount: -req.body.amount,
          currency: inv.currency,
          description: `Principal repaid on ${inv.investmentCode} (ref: ${req.body.paymentRef})`,
          createdById: req.auth!.userId,
        });
        return created;
      });

      return sendSuccess(res, repayment, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/security-events', async (_req, res, next) => {
  try {
    const events = await prisma.securityEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return sendSuccess(res, events);
  } catch (err) {
    return next(err);
  }
});

export default router;
