import crypto from 'crypto';
import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { registerSchema, loginSchema, refreshTokenSchema, sendOtpSchema, verifyOtpSchema } from '@brindhavan/shared-contracts';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { Errors } from '../../common/errors.js';
import { sendSuccess } from '../../common/response.js';
import { requireAuth, signAccessToken } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { writeAuditLog } from '../../services/audit.js';

const router = Router();

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

async function issueTokens(userId: string, email: string, userAgent?: string, ipAddress?: string, existingSessionId?: string, familyId?: string) {
  const userWithRoles = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      roles: { include: { role: true } },
      owner: { select: { id: true } },
    },
  });
  const roles = userWithRoles.roles.map((ur) => ur.role.code);
  const ownerId = userWithRoles.owner?.id ?? null;

  const session = existingSessionId
    ? await prisma.userSession.update({ where: { id: existingSessionId }, data: { lastSeenAt: new Date() } })
    : await prisma.userSession.create({ data: { userId, userAgent, ipAddress } });

  const rawRefresh = crypto.randomBytes(48).toString('hex');
  const refreshHash = hashToken(rawRefresh);
  const fam = familyId ?? crypto.randomUUID();
  const refreshDays = parseInt(env.JWT_REFRESH_EXPIRES_IN, 10) || 7;

  const refreshRow = await prisma.refreshToken.create({
    data: {
      userId,
      sessionId: session.id,
      tokenHash: refreshHash,
      familyId: fam,
      expiresAt: addDays(new Date(), refreshDays),
    },
  });

  const accessToken = signAccessToken({ sub: userId, sid: session.id, email, roles, ownerId });

  return {
    accessToken,
    refreshToken: rawRefresh,
    refreshTokenId: refreshRow.id,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    user: {
      id: userWithRoles.id,
      email: userWithRoles.email,
      fullName: userWithRoles.fullName,
      phone: userWithRoles.phone,
      roles,
      ownerId,
      emailVerified: !!userWithRoles.emailVerifiedAt,
      phoneVerified: !!userWithRoles.phoneVerifiedAt,
    },
  };
}

router.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const { fullName, email, phone, password } = req.body;
    const normEmail = email.toLowerCase();

    const exists = await prisma.user.findFirst({ where: { OR: [{ email: normEmail }, { phone }] } });
    if (exists) throw Errors.conflict('ACCOUNT_EXISTS', 'An account with this email or mobile number already exists.');

    const memberRole = await prisma.role.findUnique({ where: { code: 'MEMBER' } });
    if (!memberRole) throw new Error('MEMBER role missing; run database seed.');

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const user = await prisma.user.create({
      data: {
        fullName,
        email: normEmail,
        phone,
        passwordHash,
        roles: { create: [{ roleId: memberRole.id }] },
        profile: { create: {} },
      },
    });

    await writeAuditLog({
      actorId: user.id,
      actorRole: 'MEMBER',
      action: 'AUTH_REGISTER',
      entityType: 'user',
      entityId: user.id,
      ipAddress: req.ip,
      requestId: res.locals.requestId,
    });

    const tokens = await issueTokens(user.id, user.email, req.headers['user-agent'], req.ip);
    return sendSuccess(res, tokens, 201);
  } catch (err) {
    return next(err);
  }
});

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const rawIdentifier = String(req.body.identifier ?? req.body.email ?? '').trim();
    const password = String(req.body.password);

    let user = null;
    if (rawIdentifier.includes('@')) {
      user = await prisma.user.findUnique({ where: { email: rawIdentifier.toLowerCase() } });
    } else {
      // 1. Try exact phone or digits-matched phone
      const compactPhone = rawIdentifier.replace(/[\s-]/g, '');
      user = await prisma.user.findFirst({
        where: { OR: [{ phone: rawIdentifier }, { phone: compactPhone }] },
      });
      // 2. Try Membership Number (e.g. BRV-SAMPLE-10001)
      if (!user) {
        const mem = await prisma.membership.findUnique({
          where: { membershipNumber: rawIdentifier.toUpperCase() },
          include: { user: true },
        });
        if (mem) user = mem.user;
      }
      // 3. Try Investor Code (e.g. INV-SAMPLE-0001)
      if (!user) {
        const inv = await prisma.investor.findUnique({
          where: { investorCode: rawIdentifier.toUpperCase() },
          include: { user: true },
        });
        if (inv) user = inv.user;
      }
    }

    if (!user || !user.isActive || user.deletedAt) {
      throw Errors.unauthorized('Invalid login credentials');
    }
    const ok = await argon2.verify(user.passwordHash, password);
    if (!ok) throw Errors.unauthorized('Invalid login credentials');

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await issueTokens(user.id, user.email, req.headers['user-agent'], req.ip);
    return sendSuccess(res, tokens);
  } catch (err) {
    return next(err);
  }
});

router.post('/refresh', validateBody(refreshTokenSchema), async (req, res, next) => {
  try {
    const tokenHash = hashToken(req.body.refreshToken);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true, session: true },
    });

    if (!stored || stored.expiresAt < new Date() || stored.session.revokedAt || !stored.user.isActive) {
      throw Errors.unauthorized('Refresh token is invalid or expired');
    }

    // Reuse detection: if already revoked, revoke entire family/session!
    if (stored.revokedAt) {
      await prisma.refreshToken.updateMany({ where: { familyId: stored.familyId }, data: { revokedAt: new Date() } });
      await prisma.userSession.update({ where: { id: stored.sessionId }, data: { revokedAt: new Date() } });
      throw Errors.unauthorized('Refresh token reuse detected. Please log in again.');
    }

    const rotated = await issueTokens(stored.userId, stored.user.email, req.headers['user-agent'], req.ip, stored.sessionId, stored.familyId);
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date(), replacedById: rotated.refreshTokenId },
    });

    return sendSuccess(res, rotated);
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await prisma.userSession.update({ where: { id: req.auth!.sessionId }, data: { revokedAt: new Date() } });
    await prisma.refreshToken.updateMany({ where: { sessionId: req.auth!.sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    return sendSuccess(res, { loggedOut: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/send-otp', validateBody(sendOtpSchema), async (req, res, next) => {
  try {
    const { channel, destination, purpose } = req.body;
    const code = env.NODE_ENV === 'production' ? crypto.randomInt(100000, 999999).toString() : '123456';
    const expiresAt = new Date(Date.now() + env.OTP_EXPIRES_MINUTES * 60 * 1000);

    await prisma.otpVerification.create({
      data: { channel, destination, purpose, codeHash: hashToken(code), expiresAt },
    });

    // External SMS/Email provider adapter hook
    console.log(`[OTP:${channel}] destination=${destination} purpose=${purpose}${env.NODE_ENV !== 'production' ? ` devCode=${code}` : ''}`);
    return sendSuccess(res, { sent: true, expiresInMinutes: env.OTP_EXPIRES_MINUTES });
  } catch (err) {
    return next(err);
  }
});

router.post('/verify-otp', validateBody(verifyOtpSchema), async (req, res, next) => {
  try {
    const { channel, destination, purpose, code } = req.body;
    const otp = await prisma.otpVerification.findFirst({
      where: { channel, destination, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.expiresAt < new Date()) throw Errors.badRequest('OTP_EXPIRED', 'OTP is invalid or expired');
    if (otp.attempts >= otp.maxAttempts) throw Errors.badRequest('OTP_LOCKED', 'Maximum OTP attempts exceeded');

    if (otp.codeHash !== hashToken(code)) {
      await prisma.otpVerification.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw Errors.badRequest('OTP_INVALID', 'Incorrect OTP code');
    }

    await prisma.otpVerification.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    if (purpose === 'VERIFY_EMAIL') {
      await prisma.user.updateMany({ where: { email: destination.toLowerCase() }, data: { emailVerifiedAt: new Date() } });
    } else if (purpose === 'VERIFY_PHONE') {
      await prisma.user.updateMany({ where: { phone: destination }, data: { phoneVerifiedAt: new Date() } });
    }

    return sendSuccess(res, { verified: true });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/forgot-password',
  validateBody(z.object({ email: z.string().trim().email() })),
  async (req, res, next) => {
    try {
      const email = req.body.email.toLowerCase();
      const user = await prisma.user.findUnique({ where: { email } });
      // Always respond with success to prevent email enumeration
      if (user && user.isActive && !user.deletedAt) {
        const code = env.NODE_ENV === 'production' ? crypto.randomInt(100000, 999999).toString() : '123456';
        await prisma.otpVerification.create({
          data: {
            channel: 'EMAIL',
            destination: email,
            purpose: 'RESET_PASSWORD',
            codeHash: hashToken(code),
            expiresAt: new Date(Date.now() + env.OTP_EXPIRES_MINUTES * 60 * 1000),
          },
        });
        console.log(`[OTP:EMAIL] reset destination=${email}${env.NODE_ENV !== 'production' ? ` devCode=${code}` : ''}`);
      }
      return sendSuccess(res, {
        sent: true,
        message: 'If an account exists for that email, a 6-digit password reset code has been sent.',
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/reset-password',
  validateBody(
    z.object({
      email: z.string().trim().email(),
      code: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
      newPassword: z
        .string()
        .min(8)
        .max(128)
        .regex(/[A-Z]/, 'Must include an uppercase letter')
        .regex(/[a-z]/, 'Must include a lowercase letter')
        .regex(/[0-9]/, 'Must include a number'),
    }),
  ),
  async (req, res, next) => {
    try {
      const email = req.body.email.toLowerCase();
      const otp = await prisma.otpVerification.findFirst({
        where: { channel: 'EMAIL', destination: email, purpose: 'RESET_PASSWORD', consumedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      if (!otp || otp.expiresAt < new Date()) throw Errors.badRequest('OTP_EXPIRED', 'Reset code is invalid or expired');
      if (otp.codeHash !== hashToken(req.body.code)) {
        await prisma.otpVerification.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
        throw Errors.badRequest('OTP_INVALID', 'Incorrect reset code');
      }

      const passwordHash = await argon2.hash(req.body.newPassword, { type: argon2.argon2id });
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) throw Errors.notFound('User');

      await prisma.$transaction([
        prisma.otpVerification.update({ where: { id: otp.id }, data: { consumedAt: new Date() } }),
        prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
        prisma.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
        prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
      ]);

      return sendSuccess(res, { reset: true, message: 'Password updated. Please sign in with your new password.' });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        createdAt: true,
        profile: true,
        roles: { select: { role: { select: { code: true, name: true } } } },
        owner: { select: { id: true, status: true, businessName: true } },
      },
    });
    if (!user) throw Errors.notFound('User');
    return sendSuccess(res, {
      ...user,
      roles: user.roles.map((r) => r.role.code),
    });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/me',
  requireAuth,
  validateBody(
    z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().min(7).max(20).optional(),
      addressLine1: z.string().max(200).optional(),
      city: z.string().max(80).optional(),
      state: z.string().max(80).optional(),
      postalCode: z.string().max(20).optional(),
      emergencyContact: z.string().max(80).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const { fullName, phone, ...profileData } = req.body;
      if (phone) {
        const conflict = await prisma.user.findFirst({
          where: { phone, NOT: { id: req.auth!.userId } },
          select: { id: true },
        });
        if (conflict) throw Errors.conflict('PHONE_EXISTS', 'This mobile number is already used by another account.');
      }
      const updated = await prisma.user.update({
        where: { id: req.auth!.userId },
        data: {
          ...(fullName ? { fullName } : {}),
          ...(phone ? { phone } : {}),
          profile: {
            upsert: {
              create: profileData,
              update: profileData,
            },
          },
        },
        select: { id: true, email: true, fullName: true, phone: true, profile: true },
      });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles[0] ?? 'MEMBER',
        action: 'PROFILE_UPDATED',
        entityType: 'user',
        entityId: req.auth!.userId,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Authenticated user changes their own password (e.g. Owner / Investor changing Admin-issued temp password)
router.post(
  '/change-password',
  requireAuth,
  validateBody(
    z.object({
      currentPassword: z.string().min(1),
      newPassword: z
        .string()
        .min(8)
        .max(128)
        .regex(/[A-Z]/, 'Must include an uppercase letter')
        .regex(/[a-z]/, 'Must include a lowercase letter')
        .regex(/[0-9]/, 'Must include a number'),
    }),
  ),
  async (req, res, next) => {
    try {
      const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
      if (!user || user.deletedAt) throw Errors.notFound('User');

      const ok = await argon2.verify(user.passwordHash, req.body.currentPassword);
      if (!ok) {
        throw Errors.badRequest('INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
      }

      const passwordHash = await argon2.hash(req.body.newPassword, { type: argon2.argon2id });
      await prisma.$transaction([
        prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
        prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
      ]);

      await writeAuditLog({
        actorId: user.id,
        actorRole: req.auth!.roles[0] ?? 'MEMBER',
        action: 'PASSWORD_CHANGED',
        entityType: 'user',
        entityId: user.id,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, { changed: true, message: 'Password updated successfully.' });
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
