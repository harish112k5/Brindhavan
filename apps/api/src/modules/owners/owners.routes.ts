import crypto from 'crypto';
import argon2 from 'argon2';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError, Errors } from '../../common/errors.js';
import { sendSuccess } from '../../common/response.js';
import { requireAuth, requireRoles, signAccessToken } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { writeAuditLog } from '../../services/audit.js';
import { getSetting } from '../../services/settings.js';

const router = Router();

function encryptAccountNumber(raw: string): string {
  const key = crypto.createHash('sha256').update(env.BANK_ENCRYPTION_KEY).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

// Register authenticated user as a Third-Party Property Owner
router.post(
  '/register',
  requireAuth,
  validateBody(
    z.object({
      ownerType: z.enum(['INDIVIDUAL', 'COMPANY', 'TRUST']),
      businessName: z.string().max(160).optional(),
      address: z.string().trim().min(5).max(300),
      taxIdentifier: z.string().max(40).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const isAdmin = req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN');
      if (!isAdmin) {
        throw new AppError(
          403,
          'ADMIN_ONLY_CREATION',
          'Property Owner accounts can only be created by a Brindhavan Administrator. Please contact support to request partner credentials.',
        );
      }
      const existing = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      if (existing) throw Errors.conflict('OWNER_EXISTS', 'An owner profile already exists for this account.');

      const ownerRole = await prisma.role.findUnique({ where: { code: 'OWNER' } });
      if (!ownerRole) throw new Error('OWNER role missing; run seed.');

      const owner = await prisma.$transaction(async (tx) => {
        const created = await tx.owner.create({
          data: {
            userId: req.auth!.userId,
            ownerType: req.body.ownerType,
            businessName: req.body.businessName,
            address: req.body.address,
            taxIdentifier: req.body.taxIdentifier,
            status: 'PENDING',
          },
        });
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: req.auth!.userId, roleId: ownerRole.id } },
          update: {},
          create: { userId: req.auth!.userId, roleId: ownerRole.id },
        });
        await tx.ownerVerification.create({
          data: {
            ownerId: created.id,
            fromStatus: 'PENDING',
            toStatus: 'PENDING',
            reviewerId: req.auth!.userId,
            notes: 'Owner submitted initial registration',
          },
        });
        return created;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'OWNER',
        action: 'OWNER_REGISTER',
        entityType: 'owner',
        entityId: owner.id,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      // Re-issue accessToken immediately so the user gets OWNER role without logging out
      const refreshedUser = await prisma.user.findUniqueOrThrow({
        where: { id: req.auth!.userId },
        include: { roles: { include: { role: true } } },
      });
      const roles = refreshedUser.roles.map((r) => r.role.code);
      const accessToken = signAccessToken({
        sub: refreshedUser.id,
        sid: req.auth!.sessionId,
        email: refreshedUser.email,
        roles,
        ownerId: owner.id,
      });

      return sendSuccess(res, { ...owner, accessToken, roles }, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({
      where: { userId: req.auth!.userId },
      include: {
        documents: true,
        bankAccounts: {
          select: {
            id: true,
            accountHolderName: true,
            bankName: true,
            accountLast4: true,
            routingCode: true,
            isVerified: true,
            isPrimary: true,
            pendingApproval: true,
          },
        },
        verifications: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
    if (!owner) throw Errors.notFound('Owner profile');
    return sendSuccess(res, owner);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/documents',
  requireAuth,
  requireRoles('OWNER'),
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
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      if (!owner) throw Errors.notFound('Owner profile');

      const doc = await prisma.ownerDocument.create({
        data: { ownerId: owner.id, ...req.body },
      });
      return sendSuccess(res, doc, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner bank account updates ALWAYS require Admin approval (cannot self-approve payout changes)
router.post(
  '/bank-accounts',
  requireAuth,
  requireRoles('OWNER'),
  validateBody(
    z.object({
      accountHolderName: z.string().trim().min(2).max(120),
      bankName: z.string().trim().min(2).max(120),
      accountNumber: z.string().trim().min(6).max(32),
      routingCode: z.string().trim().min(4).max(32),
    }),
  ),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      if (!owner) throw Errors.notFound('Owner profile');

      const account = await prisma.ownerBankAccount.create({
        data: {
          ownerId: owner.id,
          accountHolderName: req.body.accountHolderName,
          bankName: req.body.bankName,
          accountLast4: req.body.accountNumber.slice(-4),
          accountEncrypted: encryptAccountNumber(req.body.accountNumber),
          routingCode: req.body.routingCode.toUpperCase(),
          isVerified: false,
          pendingApproval: true,
        },
        select: {
          id: true,
          accountHolderName: true,
          bankName: true,
          accountLast4: true,
          routingCode: true,
          isVerified: true,
          pendingApproval: true,
        },
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'OWNER',
        action: 'OWNER_BANK_SUBMITTED',
        entityType: 'owner_bank_account',
        entityId: account.id,
        afterJson: { bankName: account.bankName, last4: account.accountLast4 },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, account, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner's own properties strictly isolated
router.get('/properties', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const properties = await prisma.property.findMany({
      where: { ownerId: owner.id, deletedAt: null },
      include: {
        category: true,
        images: true,
        roomTypes: { include: { rooms: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, properties);
  } catch (err) {
    return next(err);
  }
});

// Owner's own bookings strictly isolated
router.get('/bookings', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const bookings = await prisma.booking.findMany({
      where: { property: { ownerId: owner.id } },
      include: {
        property: { select: { id: true, name: true } },
        user: { select: { fullName: true } }, // minimal guest contact; no platform-wide customer dump
        items: { include: { roomType: { select: { name: true } } } },
        priceSnapshot: true,
        commissionSnapshot: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, bookings);
  } catch (err) {
    return next(err);
  }
});

// Owner Dashboard KPIs strictly isolated to own properties
router.get('/dashboard', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);

    const [properties, roomStats, bookings, settlements, pendingSpecials, pendingEvents] = await Promise.all([
      prisma.property.findMany({ where: { ownerId: owner.id, deletedAt: null }, select: { id: true, status: true } }),
      prisma.room.findMany({ where: { property: { ownerId: owner.id }, deletedAt: null, isActive: true }, select: { id: true, operationalStatus: true } }),
      prisma.booking.findMany({
        where: { property: { ownerId: owner.id } },
        include: { commissionSnapshot: true, priceSnapshot: true },
      }),
      prisma.ownerSettlement.findMany({ where: { ownerId: owner.id } }),
      prisma.booking.count({ where: { property: { ownerId: owner.id }, bookingType: 'SPECIAL_REQUEST', status: { in: ['REQUESTED', 'UNDER_REVIEW', 'OWNER_REVIEW'] } } }),
      prisma.eventRequest.count({ where: { property: { ownerId: owner.id }, status: { in: ['REQUESTED', 'UNDER_REVIEW', 'OWNER_REVIEW'] } } }),
    ]);

    const byStatus = (s: string) => properties.filter((p) => p.status === s).length;
    const confirmedBookings = bookings.filter((b) => ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(b.status));
    const grossBookingValue = confirmedBookings.reduce((sum, b) => sum + Number(b.commissionSnapshot?.grossAmount ?? b.priceSnapshot?.totalAmount ?? 0), 0);
    const commissionDeductions = confirmedBookings.reduce((sum, b) => sum + Number(b.commissionSnapshot?.commissionAmount ?? 0), 0);
    const netOwnerEarnings = confirmedBookings.reduce((sum, b) => sum + Number(b.commissionSnapshot?.ownerNetPayable ?? 0), 0);
    const pendingSettlements = settlements.filter((s) => s.status !== 'PAID').reduce((sum, s) => sum + Number(s.netPayable), 0);
    const completedPayouts = settlements.filter((s) => s.status === 'PAID').reduce((sum, s) => sum + Number(s.netPayable), 0);

    return sendSuccess(res, {
      ownerStatus: owner.status,
      rejectionReason: owner.rejectionReason,
      properties: {
        total: properties.length,
        published: byStatus('PUBLISHED'),
        pending: byStatus('PENDING_APPROVAL') + byStatus('UNDER_REVIEW'),
        draft: byStatus('DRAFT'),
        changesRequested: byStatus('CHANGES_REQUESTED'),
        rejected: byStatus('REJECTED'),
        suspended: byStatus('SUSPENDED'),
      },
      rooms: {
        totalPhysicalRooms: roomStats.length,
        availableToday: roomStats.filter((r) => r.operationalStatus === 'AVAILABLE').length,
        occupiedToday: roomStats.filter((r) => r.operationalStatus === 'OCCUPIED').length,
        maintenanceToday: roomStats.filter((r) => r.operationalStatus === 'MAINTENANCE').length,
      },
      bookings: {
        upcoming: bookings.filter((b) => b.status === 'CONFIRMED' && b.checkInDate >= startOfToday).length,
        todaysArrivals: bookings.filter((b) => b.status === 'CONFIRMED' && b.checkInDate.toISOString().slice(0, 10) === startOfToday.toISOString().slice(0, 10)).length,
        todaysDepartures: bookings.filter((b) => b.status === 'CHECKED_IN' && b.checkOutDate.toISOString().slice(0, 10) === startOfToday.toISOString().slice(0, 10)).length,
        pendingSpecialRequests: pendingSpecials,
        pendingEventRequests: pendingEvents,
      },
      earnings: {
        grossBookingValue: Math.round(grossBookingValue * 100) / 100,
        commissionDeductions: Math.round(commissionDeductions * 100) / 100,
        netOwnerEarnings: Math.round(netOwnerEarnings * 100) / 100,
        pendingSettlements: Math.round(pendingSettlements * 100) / 100,
        completedPayouts: Math.round(completedPayouts * 100) / 100,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// Approval history for owner's own property
router.get('/properties/:propertyId/approval-history', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const prop = await prisma.property.findFirst({ where: { id: req.params.propertyId, ownerId: owner.id } });
    if (!prop) throw Errors.notFound('Property');
    const history = await prisma.propertyApprovalHistory.findMany({
      where: { propertyId: prop.id },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, history);
  } catch (err) {
    return next(err);
  }
});

// Revision-based editing workflow for already-published properties
router.post(
  '/properties/:propertyId/revisions',
  requireAuth,
  requireRoles('OWNER'),
  validateBody(z.object({ summary: z.string().max(400).optional(), changes: z.record(z.unknown()) })),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      if (!owner) throw Errors.notFound('Owner profile');
      const prop = await prisma.property.findFirst({ where: { id: req.params.propertyId, ownerId: owner.id } });
      if (!prop) throw Errors.notFound('Property');

      const latest = await prisma.propertyRevision.findFirst({
        where: { propertyId: prop.id },
        orderBy: { revisionNo: 'desc' },
      });
      const rev = await prisma.propertyRevision.create({
        data: {
          propertyId: prop.id,
          revisionNo: (latest?.revisionNo ?? 0) + 1,
          changesJson: req.body.changes as object,
          summary: req.body.summary,
          status: 'PENDING_APPROVAL',
          submittedById: req.auth!.userId,
        },
      });
      return sendSuccess(res, rev, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner availability calendar reservations feed
router.get('/properties/:propertyId/availability', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const prop = await prisma.property.findFirst({ where: { id: req.params.propertyId, ownerId: owner.id } });
    if (!prop) throw Errors.notFound('Property');

    const [rooms, reservations, blocks] = await Promise.all([
      prisma.room.findMany({ where: { propertyId: prop.id, deletedAt: null }, include: { roomType: { select: { name: true } } }, orderBy: { roomNumber: 'asc' } }),
      prisma.inventoryReservation.findMany({
        where: { propertyId: prop.id, status: { in: ['HELD', 'CONFIRMED', 'BLOCKED'] } },
        select: { id: true, roomId: true, stayDate: true, status: true, bookingId: true, blockId: true },
        orderBy: { stayDate: 'asc' },
      }),
      prisma.availabilityBlock.findMany({ where: { propertyId: prop.id }, orderBy: { startDate: 'desc' } }),
    ]);
    return sendSuccess(res, { rooms, reservations, blocks });
  } catch (err) {
    return next(err);
  }
});

// Safe room deactivation: NEVER delete/deactivate a room with future confirmed/held bookings!
router.delete('/rooms/:roomId', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const room = await prisma.room.findFirst({ where: { id: req.params.roomId, property: { ownerId: owner.id } } });
    if (!room) throw Errors.notFound('Room');

    const futureRes = await prisma.inventoryReservation.findFirst({
      where: {
        roomId: room.id,
        stayDate: { gte: new Date(new Date().toISOString().slice(0, 10)) },
        status: { in: ['CONFIRMED', 'HELD'] },
      },
    });
    if (futureRes) {
      throw Errors.conflict('ROOM_HAS_ACTIVE_BOOKINGS', 'Cannot deactivate or remove a room with future confirmed or held bookings.');
    }

    const updated = await prisma.room.update({ where: { id: room.id }, data: { isActive: false, deletedAt: new Date() } });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

// Remove owner-created maintenance/availability block (releases BLOCKED rows cleanly)
router.delete('/availability-blocks/:blockId', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const block = await prisma.availabilityBlock.findFirst({
      where: { id: req.params.blockId, property: { ownerId: owner.id } },
    });
    if (!block) throw Errors.notFound('Availability block');

    await prisma.$transaction([
      prisma.inventoryReservation.updateMany({ where: { blockId: block.id, status: 'BLOCKED' }, data: { status: 'RELEASED' } }),
      prisma.availabilityBlock.delete({ where: { id: block.id } }),
    ]);
    return sendSuccess(res, { removed: true });
  } catch (err) {
    return next(err);
  }
});

// Quick property-level availability pause/reopen toggle
// List Owner's own created staff members + configurable limit (default: 2 per owner)
router.get('/staff', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const maxStaff = await getSetting<number>('MAX_STAFF_PER_OWNER', 2);
    const staff = await prisma.propertyStaff.findMany({
      where: { property: { ownerId: owner.id } },
      include: {
        property: { select: { id: true, name: true } },
        user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true, lastLoginAt: true } },
      },
      orderBy: { assignedAt: 'desc' },
    });
    const activeCount = staff.filter((s) => s.isActive).length;
    return sendSuccess(res, { maxStaff, activeCount, items: staff });
  } catch (err) {
    return next(err);
  }
});

// Owner creates 1 or 2 Staff Member accounts (strictly capped by MAX_STAFF_PER_OWNER, default 2)
router.post(
  '/staff',
  requireAuth,
  requireRoles('OWNER'),
  validateBody(
    z.object({
      propertyId: z.string().uuid(),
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
      title: z.string().trim().max(80).default('Front Desk Staff'),
      canCheckInOut: z.boolean().default(true),
      canUpdateHousekeep: z.boolean().default(true),
      canViewFinancials: z.boolean().default(false),
    }),
  ),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      if (!owner) throw Errors.notFound('Owner profile');
      if (owner.status !== 'APPROVED') {
        throw Errors.forbidden('Your owner account must be APPROVED before adding staff members.');
      }

      const property = await prisma.property.findFirst({
        where: { id: req.body.propertyId, ownerId: owner.id, deletedAt: null },
      });
      if (!property) throw Errors.forbidden('You can only assign staff to your own properties.');

      const maxStaff = await getSetting<number>('MAX_STAFF_PER_OWNER', 2);
      const activeCount = await prisma.propertyStaff.count({
        where: { property: { ownerId: owner.id }, isActive: true },
      });
      if (activeCount >= maxStaff) {
        throw new AppError(
          403,
          'STAFF_LIMIT_REACHED',
          `Each property owner can have up to ${maxStaff} active staff member(s). Deactivate an existing staff account first.`,
        );
      }

      const email = req.body.email.toLowerCase();
      const existingEmail = await prisma.user.findUnique({ where: { email } });
      if (existingEmail) throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists.');
      const existingPhone = await prisma.user.findUnique({ where: { phone: req.body.phone } });
      if (existingPhone) throw Errors.conflict('PHONE_EXISTS', 'An account with this mobile number already exists.');

      const staffRole = await prisma.role.findUnique({ where: { code: 'OWNER_STAFF' } });
      if (!staffRole) throw new Error('OWNER_STAFF role missing; run database seed.');
      const passwordHash = await argon2.hash(req.body.password, { type: argon2.argon2id });

      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: req.body.fullName,
            email,
            phone: req.body.phone,
            passwordHash,
            isActive: true,
          },
          select: { id: true, fullName: true, email: true, phone: true, isActive: true },
        });
        await tx.userRole.create({
          data: { userId: user.id, roleId: staffRole.id, assignedBy: req.auth!.userId },
        });
        const assignment = await tx.propertyStaff.create({
          data: {
            propertyId: property.id,
            userId: user.id,
            title: req.body.title,
            canCheckInOut: req.body.canCheckInOut,
            canUpdateHousekeep: req.body.canUpdateHousekeep,
            canViewFinancials: req.body.canViewFinancials,
            isActive: true,
          },
          include: {
            property: { select: { id: true, name: true } },
            user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
          },
        });
        return assignment;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'OWNER',
        action: 'OWNER_STAFF_CREATED',
        entityType: 'property_staff',
        entityId: created.id,
        afterJson: { propertyId: property.id, staffEmail: email, title: req.body.title },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, created, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner updates own staff member status, permissions, or resets their password
router.patch(
  '/staff/:staffId',
  requireAuth,
  requireRoles('OWNER'),
  validateBody(
    z.object({
      isActive: z.boolean().optional(),
      title: z.string().trim().max(80).optional(),
      canCheckInOut: z.boolean().optional(),
      canUpdateHousekeep: z.boolean().optional(),
      canViewFinancials: z.boolean().optional(),
      newPassword: z
        .string()
        .min(8)
        .max(128)
        .regex(/[A-Z]/, 'Must include an uppercase letter')
        .regex(/[a-z]/, 'Must include a lowercase letter')
        .regex(/[0-9]/, 'Must include a number')
        .optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      if (!owner) throw Errors.notFound('Owner profile');
      const staff = await prisma.propertyStaff.findFirst({
        where: { id: req.params.staffId, property: { ownerId: owner.id } },
      });
      if (!staff) throw Errors.notFound('Staff member');

      if (req.body.isActive === true && !staff.isActive) {
        const maxStaff = await getSetting<number>('MAX_STAFF_PER_OWNER', 2);
        const activeCount = await prisma.propertyStaff.count({
          where: { property: { ownerId: owner.id }, isActive: true },
        });
        if (activeCount >= maxStaff) {
          throw new AppError(403, 'STAFF_LIMIT_REACHED', `Maximum ${maxStaff} active staff members allowed.`);
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (req.body.newPassword) {
          const passwordHash = await argon2.hash(req.body.newPassword, { type: argon2.argon2id });
          await tx.user.update({ where: { id: staff.userId }, data: { passwordHash } });
          await tx.userSession.updateMany({ where: { userId: staff.userId, revokedAt: null }, data: { revokedAt: new Date() } });
          await tx.refreshToken.updateMany({ where: { userId: staff.userId, revokedAt: null }, data: { revokedAt: new Date() } });
        }
        if (req.body.isActive !== undefined) {
          await tx.user.update({ where: { id: staff.userId }, data: { isActive: req.body.isActive } });
        }
        return tx.propertyStaff.update({
          where: { id: staff.id },
          data: {
            ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
            ...(req.body.title !== undefined ? { title: req.body.title } : {}),
            ...(req.body.canCheckInOut !== undefined ? { canCheckInOut: req.body.canCheckInOut } : {}),
            ...(req.body.canUpdateHousekeep !== undefined ? { canUpdateHousekeep: req.body.canUpdateHousekeep } : {}),
            ...(req.body.canViewFinancials !== undefined ? { canViewFinancials: req.body.canViewFinancials } : {}),
          },
          include: {
            property: { select: { id: true, name: true } },
            user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
          },
        });
      });

      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/properties/:propertyId/visibility',
  requireAuth,
  requireRoles('OWNER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(z.object({ isOwnerVisible: z.boolean() })),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      const isAdmin = req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN');
      const prop = await prisma.property.findFirst({
        where: {
          id: req.params.propertyId,
          ...(isAdmin ? {} : { ownerId: owner?.id }),
        },
      });
      if (!prop) throw Errors.notFound('Property');
      if (prop.isAdminLocked && !isAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: 'ADMIN_LOCKED', message: prop.adminLockReason ?? 'This property is locked by Admin and cannot be made visible.' },
          requestId: res.locals.requestId,
        });
      }
      const updated = await prisma.property.update({
        where: { id: prop.id },
        data: { isOwnerVisible: req.body.isOwnerVisible },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/properties/:propertyId/availability-status',
  requireAuth,
  requireRoles('OWNER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      ownerAvailabilityStatus: z.enum(['available', 'partially_available', 'not_available', 'temporarily_closed']),
      availabilityNotes: z.string().max(400).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
      const prop = await prisma.property.findFirst({
        where: {
          id: req.params.propertyId,
          ...(req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN') ? {} : { ownerId: owner?.id }),
        },
      });
      if (!prop) throw Errors.notFound('Property');
      const updated = await prisma.property.update({
        where: { id: prop.id },
        data: {
          ownerAvailabilityStatus: req.body.ownerAvailabilityStatus,
          availabilityNotes: req.body.availabilityNotes ?? null,
        },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner's own settlements & commission statements strictly isolated
router.get('/settlements', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
    if (!owner) throw Errors.notFound('Owner profile');
    const settlements = await prisma.ownerSettlement.findMany({
      where: { ownerId: owner.id },
      include: { items: true, payouts: true },
      orderBy: { periodEnd: 'desc' },
    });
    return sendSuccess(res, settlements);
  } catch (err) {
    return next(err);
  }
});

export default router;
