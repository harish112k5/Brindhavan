import argon2 from 'argon2';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { roundMoney } from '../../common/pricing.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { writeAuditLog } from '../../services/audit.js';
import { postLedgerEntry } from '../../services/ledger.js';
import { sendNotification } from '../../services/notify/adapter.js';

const router = Router();
router.use(requireAuth, requireRoles('ADMIN', 'SUPER_ADMIN'));

// Executive Admin Dashboard Overview KPIs
router.get('/dashboard', async (_req, res, next) => {
  try {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);

    const [
      totalUsers,
      activeMembers,
      expiredMemberships,
      totalProperties,
      ownedProperties,
      thirdPartyProperties,
      pendingOwners,
      pendingProperties,
      todaysBookings,
      upcomingBookings,
      pendingSpecialRequests,
      pendingEvents,
      ledgerAgg,
      pendingSettlements,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.membership.count({ where: { status: 'ACTIVE' } }),
      prisma.membership.count({ where: { status: 'EXPIRED' } }),
      prisma.property.count({ where: { deletedAt: null } }),
      prisma.property.count({ where: { ownershipType: 'BRINDHAVAN_OWNED', deletedAt: null } }),
      prisma.property.count({ where: { ownershipType: 'THIRD_PARTY', deletedAt: null } }),
      prisma.owner.count({ where: { status: { in: ['PENDING', 'UNDER_REVIEW'] } } }),
      prisma.property.count({ where: { status: { in: ['PENDING_APPROVAL', 'UNDER_REVIEW'] }, deletedAt: null } }),
      prisma.booking.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.booking.count({ where: { status: 'CONFIRMED', checkInDate: { gte: startOfToday } } }),
      prisma.booking.count({ where: { bookingType: 'SPECIAL_REQUEST', status: { in: ['REQUESTED', 'UNDER_REVIEW', 'OWNER_REVIEW'] } } }),
      prisma.eventRequest.count({ where: { status: { in: ['REQUESTED', 'UNDER_REVIEW', 'OWNER_REVIEW'] } } }),
      prisma.financialLedgerEntry.groupBy({ by: ['entryType'], _sum: { amount: true } }),
      prisma.ownerSettlement.count({ where: { status: { in: ['DRAFT', 'PENDING_APPROVAL'] } } }),
    ]);

    const sums = Object.fromEntries(ledgerAgg.map((g) => [g.entryType, Number(g._sum.amount ?? 0)]));

    return sendSuccess(res, {
      users: { total: totalUsers, activeMembers, expiredMemberships },
      properties: {
        total: totalProperties,
        brindhavanOwned: ownedProperties,
        thirdParty: thirdPartyProperties,
        pendingApprovals: pendingProperties,
      },
      owners: { pendingApprovals: pendingOwners },
      bookings: {
        today: todaysBookings,
        upcoming: upcomingBookings,
        pendingSpecialRequests,
        pendingEvents,
      },
      finance: {
        membershipRevenue: roundMoney(sums.MEMBERSHIP_FEE ?? 0),
        bookingGrossRevenue: roundMoney(sums.GROSS_BOOKING ?? 0),
        commissionRevenue: roundMoney(sums.COMMISSION ?? 0),
        refunds: roundMoney(Math.abs(sums.REFUND ?? 0)),
        ownerPayables: roundMoney(sums.OWNER_PAYABLE ?? 0),
        pendingSettlements,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/users', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        roles: { select: { role: { select: { code: true } } } },
        memberships: { where: { status: 'ACTIVE' }, select: { membershipNumber: true, expiresAt: true }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return sendSuccess(
      res,
      users.map((u) => ({ ...u, roles: u.roles.map((r) => r.role.code) })),
    );
  } catch (err) {
    return next(err);
  }
});

// Admin-ONLY: Create a Property Owner account with login credentials (Name, Email, Phone, Password)
router.post(
  '/owners/create',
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
      ownerType: z.enum(['INDIVIDUAL', 'COMPANY', 'TRUST']).default('INDIVIDUAL'),
      businessName: z.string().trim().max(160).optional(),
      address: z.string().trim().min(5).max(300),
      taxIdentifier: z.string().trim().max(40).optional(),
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

      const ownerRole = await prisma.role.findUnique({ where: { code: 'OWNER' } });
      if (!ownerRole) throw new Error('OWNER role missing; run database seed.');
      const passwordHash = await argon2.hash(req.body.password, { type: argon2.argon2id });
      const initialStatus = req.body.approveImmediately ? 'APPROVED' : 'PENDING';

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
          data: { userId: user.id, roleId: ownerRole.id, assignedBy: req.auth!.userId },
        });
        const owner = await tx.owner.create({
          data: {
            userId: user.id,
            ownerType: req.body.ownerType,
            businessName: req.body.businessName,
            address: req.body.address,
            taxIdentifier: req.body.taxIdentifier,
            status: initialStatus,
            verifiedAt: req.body.approveImmediately ? new Date() : null,
            verifiedById: req.body.approveImmediately ? req.auth!.userId : null,
          },
          include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        });
        await tx.ownerVerification.create({
          data: {
            ownerId: owner.id,
            fromStatus: 'PENDING',
            toStatus: initialStatus,
            reviewerId: req.auth!.userId,
            notes: 'Credentials created directly by Admin',
          },
        });
        return owner;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: 'ADMIN_OWNER_CREATED',
        entityType: 'owner',
        entityId: created.id,
        afterJson: { email, phone: req.body.phone, status: initialStatus },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, created, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/owners', async (_req, res, next) => {
  try {
    const owners = await prisma.owner.findMany({
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            memberships: { where: { status: 'ACTIVE' }, select: { membershipNumber: true, expiresAt: true }, take: 1 },
          },
        },
        documents: true,
        bankAccounts: { select: { id: true, bankName: true, accountLast4: true, isVerified: true, pendingApproval: true } },
        _count: { select: { properties: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, owners);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/owners/:id/verify',
  validateBody(z.object({ status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED']), reason: z.string().max(500).optional() })),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { id: req.params.id } });
      if (!owner) throw Errors.notFound('Owner');

      const updated = await prisma.$transaction(async (tx) => {
        const o = await tx.owner.update({
          where: { id: owner.id },
          data: {
            status: req.body.status,
            rejectionReason: req.body.status === 'REJECTED' || req.body.status === 'SUSPENDED' ? req.body.reason : null,
            verifiedAt: req.body.status === 'APPROVED' ? new Date() : owner.verifiedAt,
            verifiedById: req.auth!.userId,
          },
        });
        await tx.ownerVerification.create({
          data: {
            ownerId: owner.id,
            fromStatus: owner.status,
            toStatus: req.body.status,
            reviewerId: req.auth!.userId,
            notes: req.body.reason,
          },
        });
        return o;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        action: `OWNER_${req.body.status}`,
        entityType: 'owner',
        entityId: owner.id,
        beforeJson: { status: owner.status },
        afterJson: { status: req.body.status, reason: req.body.reason },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      await sendNotification({
        userId: owner.userId,
        eventType: 'OWNER_STATUS_CHANGED',
        title: `Owner Verification: ${req.body.status}`,
        body: req.body.reason ?? `Your owner profile status is now ${req.body.status}.`,
        linkUrl: '/owner',
      });

      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/properties', async (_req, res, next) => {
  try {
    const props = await prisma.property.findMany({
      where: { deletedAt: null },
      include: {
        category: true,
        owner: { select: { businessName: true, status: true, user: { select: { fullName: true } } } },
        roomTypes: {
          where: { deletedAt: null },
          orderBy: { basePrice: 'asc' },
          include: {
            rooms: {
              where: { deletedAt: null },
              orderBy: { roomNumber: 'asc' },
              select: { id: true, roomNumber: true, floor: true, operationalStatus: true, isActive: true, isAdminLocked: true, adminLockReason: true },
            },
          },
        },
        _count: { select: { roomTypes: true, rooms: true, bookings: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, props);
  } catch (err) {
    return next(err);
  }
});

// Admin Master Lock / Unlock Property (overrides Owner visibility)
router.patch(
  '/properties/:id/lock',
  validateBody(z.object({ isAdminLocked: z.boolean(), reason: z.string().max(500).optional() })),
  async (req, res, next) => {
    try {
      const prop = await prisma.property.findUnique({ where: { id: req.params.id }, include: { owner: true } });
      if (!prop) throw Errors.notFound('Property');
      const updated = await prisma.property.update({
        where: { id: prop.id },
        data: {
          isAdminLocked: req.body.isAdminLocked,
          adminLockReason: req.body.isAdminLocked ? req.body.reason ?? 'Locked by Administrator' : null,
        },
      });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: req.body.isAdminLocked ? 'PROPERTY_ADMIN_LOCKED' : 'PROPERTY_ADMIN_UNLOCKED',
        entityType: 'property',
        entityId: prop.id,
        afterJson: { isAdminLocked: req.body.isAdminLocked, reason: req.body.reason },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      if (prop.owner?.userId) {
        await sendNotification({
          userId: prop.owner.userId,
          eventType: 'PROPERTY_LOCK_CHANGED',
          title: `Property "${prop.name}" ${req.body.isAdminLocked ? 'Locked' : 'Unlocked'} by Admin`,
          body: req.body.isAdminLocked
            ? req.body.reason ?? 'Your property has been temporarily locked and hidden from guests by platform Admin.'
            : 'Your property has been unlocked by platform Admin.',
          linkUrl: '/owner',
        });
      }
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Admin Visibility ON / OFF toggle for any property
router.patch(
  '/properties/:id/visibility',
  validateBody(z.object({ isOwnerVisible: z.boolean() })),
  async (req, res, next) => {
    try {
      const updated = await prisma.property.update({
        where: { id: req.params.id },
        data: { isOwnerVisible: req.body.isOwnerVisible },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Admin Lock / Unlock a Room Type
router.patch(
  '/room-types/:roomTypeId/lock',
  validateBody(z.object({ isAdminLocked: z.boolean(), reason: z.string().max(500).optional() })),
  async (req, res, next) => {
    try {
      const rt = await prisma.roomType.findUnique({ where: { id: req.params.roomTypeId } });
      if (!rt) throw Errors.notFound('Room type');
      const updated = await prisma.roomType.update({
        where: { id: rt.id },
        data: {
          isAdminLocked: req.body.isAdminLocked,
          adminLockReason: req.body.isAdminLocked ? req.body.reason ?? 'Locked by Administrator' : null,
        },
      });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: req.body.isAdminLocked ? 'ROOM_TYPE_ADMIN_LOCKED' : 'ROOM_TYPE_ADMIN_UNLOCKED',
        entityType: 'room_type',
        entityId: rt.id,
        afterJson: { isAdminLocked: req.body.isAdminLocked, reason: req.body.reason },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Admin Lock / Unlock a specific Physical Room Door
router.patch(
  '/rooms/:roomId/lock',
  validateBody(z.object({ isAdminLocked: z.boolean(), reason: z.string().max(500).optional() })),
  async (req, res, next) => {
    try {
      const room = await prisma.room.findUnique({ where: { id: req.params.roomId } });
      if (!room) throw Errors.notFound('Room');
      const updated = await prisma.room.update({
        where: { id: room.id },
        data: {
          isAdminLocked: req.body.isAdminLocked,
          adminLockReason: req.body.isAdminLocked ? req.body.reason ?? 'Locked by Administrator' : null,
        },
      });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: req.body.isAdminLocked ? 'ROOM_ADMIN_LOCKED' : 'ROOM_ADMIN_UNLOCKED',
        entityType: 'room',
        entityId: room.id,
        afterJson: { isAdminLocked: req.body.isAdminLocked, reason: req.body.reason },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/property-approvals', async (_req, res, next) => {
  try {
    const [pendingProperties, pendingRevisions] = await Promise.all([
      prisma.property.findMany({
        where: { status: { in: ['PENDING_APPROVAL', 'UNDER_REVIEW', 'CHANGES_REQUESTED'] }, deletedAt: null },
        include: {
          category: true,
          owner: { select: { businessName: true, status: true, user: { select: { fullName: true, email: true } } } },
          _count: { select: { roomTypes: true, rooms: true, images: true } },
        },
        orderBy: { updatedAt: 'asc' },
      }),
      prisma.propertyRevision.findMany({
        where: { status: 'PENDING_APPROVAL' },
        include: { property: { select: { id: true, name: true, city: true } } },
        orderBy: { submittedAt: 'asc' },
      }),
    ]);
    return sendSuccess(res, { pendingProperties, pendingRevisions });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/properties/:id/approve',
  validateBody(
    z.object({
      status: z.enum(['UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'REJECTED', 'SUSPENDED', 'UNPUBLISHED', 'ARCHIVED']),
      reason: z.string().max(500).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const prop = await prisma.property.findUnique({ where: { id: req.params.id }, include: { owner: true } });
      if (!prop) throw Errors.notFound('Property');

      if (req.body.status === 'PUBLISHED' && prop.ownershipType === 'THIRD_PARTY' && prop.owner?.status !== 'APPROVED') {
        throw Errors.conflict('OWNER_NOT_APPROVED', 'Cannot publish a third-party property whose owner is not APPROVED.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const p = await tx.property.update({
          where: { id: prop.id },
          data: {
            status: req.body.status,
            rejectionReason: ['REJECTED', 'CHANGES_REQUESTED', 'SUSPENDED'].includes(req.body.status) ? req.body.reason : null,
            approvedAt: ['APPROVED', 'PUBLISHED'].includes(req.body.status) ? new Date() : prop.approvedAt,
            publishedAt: req.body.status === 'PUBLISHED' ? new Date() : prop.publishedAt,
          },
        });
        await tx.propertyApprovalHistory.create({
          data: {
            propertyId: prop.id,
            fromStatus: prop.status,
            toStatus: req.body.status,
            actorUserId: req.auth!.userId,
            reason: req.body.reason,
          },
        });
        return p;
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: `PROPERTY_${req.body.status}`,
        entityType: 'property',
        entityId: prop.id,
        beforeJson: { status: prop.status },
        afterJson: { status: req.body.status, reason: req.body.reason },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      if (prop.owner?.userId) {
        await sendNotification({
          userId: prop.owner.userId,
          eventType: 'PROPERTY_STATUS_CHANGED',
          title: `Property "${prop.name}": ${req.body.status.replace(/_/g, ' ')}`,
          body: req.body.reason ?? `Your property listing status is now ${req.body.status}.`,
          linkUrl: '/owner',
        });
      }

      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/properties/:id/revisions/:revId/decide',
  validateBody(z.object({ decision: z.enum(['APPROVED', 'REJECTED']), reason: z.string().max(400).optional() })),
  async (req, res, next) => {
    try {
      const rev = await prisma.propertyRevision.findFirst({ where: { id: req.params.revId, propertyId: req.params.id } });
      if (!rev) throw Errors.notFound('Property revision');

      const result = await prisma.$transaction(async (tx) => {
        const updatedRev = await tx.propertyRevision.update({
          where: { id: rev.id },
          data: { status: req.body.decision, reviewedById: req.auth!.userId, reviewedAt: new Date(), rejectionReason: req.body.reason },
        });
        if (req.body.decision === 'APPROVED') {
          const allowedFields = ['name', 'description', 'shortDescription', 'houseRules', 'checkInTime', 'checkOutTime', 'childPolicy', 'petPolicy', 'smokingPolicy', 'guestIdPolicy', 'eventRestrictions', 'maxGuests'];
          const changes = (rev.changesJson ?? {}) as Record<string, unknown>;
          const safePatch: Record<string, unknown> = {};
          for (const k of allowedFields) {
            if (k in changes) safePatch[k] = changes[k];
          }
          if (Object.keys(safePatch).length > 0) {
            await tx.property.update({ where: { id: req.params.id }, data: safePatch });
          }
        }
        return updatedRev;
      });
      return sendSuccess(res, result);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/bookings', async (_req, res, next) => {
  try {
    const bookings = await prisma.booking.findMany({
      include: {
        user: { select: { fullName: true, email: true } },
        property: { select: { name: true, ownershipType: true } },
        priceSnapshot: true,
        commissionSnapshot: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return sendSuccess(res, bookings);
  } catch (err) {
    return next(err);
  }
});

router.get('/payments', async (_req, res, next) => {
  try {
    const payments = await prisma.payment.findMany({
      include: { user: { select: { fullName: true, email: true } }, refunds: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return sendSuccess(res, payments);
  } catch (err) {
    return next(err);
  }
});

// Configurable Membership Plans (Admin edits never retroactively change active memberships due to snapshots!)
router.get('/membership-plans', async (_req, res, next) => {
  try {
    const plans = await prisma.membershipPlan.findMany({
      where: { deletedAt: null },
      include: { benefits: { orderBy: { sortOrder: 'asc' } }, _count: { select: { purchases: true } } },
      orderBy: { sortOrder: 'asc' },
    });
    return sendSuccess(res, plans);
  } catch (err) {
    return next(err);
  }
});

// Dynamic membership plan creation (no code changes required!)
router.post(
  '/membership-plans',
  validateBody(
    z.object({
      code: z.string().trim().min(2).max(40),
      name: z.string().trim().min(2).max(100),
      description: z.string().trim().min(5).max(1000),
      price: z.number().nonnegative(),
      registrationFee: z.number().nonnegative().default(0),
      renewalPrice: z.number().nonnegative().optional(),
      durationDays: z.number().int().positive(),
      bookingDiscountPercent: z.number().min(0).max(100).default(0),
      advanceBookingWindowDays: z.number().int().positive().default(60),
      maxRoomsPerBooking: z.number().int().positive().default(2),
      maxRoomsPerNight: z.number().int().positive().optional(),
      maxGuests: z.number().int().positive().optional(),
      badge: z.string().max(40).optional(),
      isRecommended: z.boolean().default(false),
      allowSpecialBooking: z.boolean().default(false),
      allowEventBooking: z.boolean().default(false),
      allowEntireProperty: z.boolean().default(false),
      isActive: z.boolean().default(true),
      benefits: z.array(z.string().min(2).max(200)).default([]),
    }),
  ),
  async (req, res, next) => {
    try {
      const { benefits, ...planData } = req.body;
      const created = await prisma.membershipPlan.create({
        data: {
          ...planData,
          code: planData.code.toUpperCase(),
          isSampleData: false,
          benefits: { create: benefits.map((label: string, idx: number) => ({ label, sortOrder: idx })) },
        },
        include: { benefits: true },
      });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: 'MEMBERSHIP_PLAN_CREATED',
        entityType: 'membership_plan',
        entityId: created.id,
        afterJson: created,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, created, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Assign / Grant an individual membership plan directly to ANY user (e.g., Property Owner, Investor, or Member)
// Snapshots plan terms, grants MEMBER role automatically (preserving OWNER / INVESTOR roles), and generates QR token.
router.post(
  '/memberships/assign',
  validateBody(
    z.object({
      userId: z.string().uuid(),
      planId: z.string().uuid(),
      durationDays: z.number().int().positive().max(3650).optional(),
      isComplimentary: z.boolean().default(true),
      reason: z.string().trim().min(3).max(400),
    }),
  ),
  async (req, res, next) => {
    try {
      const targetUser = await prisma.user.findUnique({ where: { id: req.body.userId } });
      if (!targetUser || targetUser.deletedAt) throw Errors.notFound('User');

      const plan = await prisma.membershipPlan.findFirst({
        where: { id: req.body.planId, deletedAt: null },
        include: { benefits: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!plan) throw Errors.notFound('Membership plan');

      const memberRole = await prisma.role.findUnique({ where: { code: 'MEMBER' } });
      if (!memberRole) throw new Error('MEMBER role missing; run database seed.');

      const durationDays = req.body.durationDays ?? plan.durationDays;
      const chargeAmount = req.body.isComplimentary ? 0 : Number(plan.price);
      const startsAt = new Date();
      const expiresAt = new Date(startsAt.getTime() + durationDays * 24 * 60 * 60 * 1000);

      const created = await prisma.$transaction(async (tx) => {
        // Ensure target user also carries MEMBER role without removing OWNER / INVESTOR roles
        await tx.userRole.upsert({
          where: { userId_roleId: { userId: targetUser.id, roleId: memberRole.id } },
          update: {},
          create: { userId: targetUser.id, roleId: memberRole.id, assignedBy: req.auth!.userId },
        });

        const purchase = await tx.membershipPurchase.create({
          data: {
            purchaseCode: generateCode('MP-ADM'),
            userId: targetUser.id,
            planId: plan.id,
            isRenewal: false,
            status: 'ACTIVE',
            amount: chargeAmount,
            taxAmount: 0,
            totalAmount: chargeAmount,
            currency: plan.currency,
            snapshot: {
              create: {
                planCode: plan.code,
                planName: plan.name,
                price: plan.price,
                currency: plan.currency,
                durationDays,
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
        });

        const membership = await tx.membership.create({
          data: {
            membershipNumber: generateCode('BRV-M'),
            qrVerificationToken: generateCode('QR') + Math.random().toString(36).slice(2, 10).toUpperCase(),
            userId: targetUser.id,
            purchaseId: purchase.id,
            status: 'ACTIVE',
            startsAt,
            expiresAt,
          },
        });

        await tx.membershipHistory.create({
          data: {
            membershipId: membership.id,
            toStatus: 'ACTIVE',
            reason: `Admin assigned (${req.body.isComplimentary ? 'Complimentary' : 'Paid'}): ${req.body.reason}`,
            actorUserId: req.auth!.userId,
          },
        });

        return { membership, purchase };
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
        action: 'ADMIN_MEMBERSHIP_ASSIGNED',
        entityType: 'membership',
        entityId: created.membership.id,
        afterJson: {
          userId: targetUser.id,
          planCode: plan.code,
          durationDays,
          isComplimentary: req.body.isComplimentary,
          reason: req.body.reason,
        },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      await sendNotification({
        userId: targetUser.id,
        eventType: 'MEMBERSHIP_ASSIGNED',
        title: `Membership Assigned: ${plan.name}`,
        body: `You now have individual membership ${created.membership.membershipNumber} (${plan.bookingDiscountPercent}% discount) valid until ${expiresAt.toISOString().slice(0, 10)}. You can book rooms at any eligible location!`,
        linkUrl: '/properties',
      });

      return sendSuccess(res, created.membership, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/membership-plans/:id/status',
  validateBody(z.object({ isActive: z.boolean() })),
  async (req, res, next) => {
    try {
      const updated = await prisma.membershipPlan.update({ where: { id: req.params.id }, data: { isActive: req.body.isActive } });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/membership-plans/:id/benefits',
  validateBody(z.object({ label: z.string().min(2).max(200), description: z.string().max(400).optional(), benefitType: z.string().default('GENERAL'), benefitValue: z.string().max(80).optional() })),
  async (req, res, next) => {
    try {
      const count = await prisma.membershipPlanBenefit.count({ where: { planId: req.params.id } });
      const benefit = await prisma.membershipPlanBenefit.create({
        data: { planId: req.params.id, ...req.body, sortOrder: count },
      });
      return sendSuccess(res, benefit, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/membership-benefits/:benefitId',
  validateBody(z.object({ label: z.string().min(2).max(200).optional(), isActive: z.boolean().optional(), sortOrder: z.number().int().optional() })),
  async (req, res, next) => {
    try {
      const updated = await prisma.membershipPlanBenefit.update({ where: { id: req.params.benefitId }, data: req.body });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/membership-plans/:id',
  validateBody(
    z.object({
      name: z.string().min(2).max(100).optional(),
      description: z.string().max(1000).optional(),
      price: z.number().nonnegative().optional(),
      durationDays: z.number().int().positive().optional(),
      bookingDiscountPercent: z.number().min(0).max(100).optional(),
      advanceBookingWindowDays: z.number().int().positive().optional(),
      maxRoomsPerBooking: z.number().int().positive().optional(),
      allowSpecialBooking: z.boolean().optional(),
      allowEventBooking: z.boolean().optional(),
      allowEntireProperty: z.boolean().optional(),
      isActive: z.boolean().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const before = await prisma.membershipPlan.findUnique({ where: { id: req.params.id } });
      if (!before) throw Errors.notFound('Membership plan');
      const updated = await prisma.membershipPlan.update({ where: { id: req.params.id }, data: { ...req.body, isSampleData: false } });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        action: 'MEMBERSHIP_PLAN_UPDATED',
        entityType: 'membership_plan',
        entityId: updated.id,
        beforeJson: before,
        afterJson: updated,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Commission rules (never hard-coded!)
router.get('/commission-rules', async (_req, res, next) => {
  try {
    const rules = await prisma.commissionRule.findMany({
      include: { property: { select: { name: true } }, owner: { select: { businessName: true } } },
      orderBy: { effectiveFrom: 'desc' },
    });
    return sendSuccess(res, rules);
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/commission-rules/:id',
  validateBody(
    z.object({
      commissionType: z.enum(['PERCENTAGE', 'FIXED']).optional(),
      rateValue: z.number().nonnegative().optional(),
      basis: z.enum(['PRE_TAX_AFTER_DISCOUNT', 'GROSS_PRE_TAX', 'TAX_INCLUSIVE']).optional(),
      applyToEventExtras: z.boolean().optional(),
      gatewayFeeBearer: z.enum(['BRINDHAVAN', 'OWNER', 'SPLIT']).optional(),
      isActive: z.boolean().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const before = await prisma.commissionRule.findUnique({ where: { id: req.params.id } });
      if (!before) throw Errors.notFound('Commission rule');
      const updated = await prisma.commissionRule.update({ where: { id: req.params.id }, data: { ...req.body, isSampleData: false } });
      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        action: 'COMMISSION_RULE_UPDATED',
        entityType: 'commission_rule',
        entityId: updated.id,
        beforeJson: before,
        afterJson: updated,
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner Settlements (ONLY THIRD_PARTY bookings — Brindhavan-owned NEVER generate payouts)
router.get('/settlements', async (_req, res, next) => {
  try {
    const settlements = await prisma.ownerSettlement.findMany({
      include: { owner: { select: { businessName: true, user: { select: { fullName: true } } } }, items: true, payouts: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, settlements);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/settlements/generate',
  validateBody(z.object({ ownerId: z.string().uuid(), periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })),
  async (req, res, next) => {
    try {
      const owner = await prisma.owner.findUnique({ where: { id: req.body.ownerId } });
      if (!owner) throw Errors.notFound('Owner');

      const snapshots = await prisma.commissionSnapshot.findMany({
        where: {
          ownershipType: 'THIRD_PARTY',
          booking: {
            property: { ownerId: owner.id },
            status: { in: ['CONFIRMED', 'COMPLETED'] },
            createdAt: { gte: new Date(`${req.body.periodStart}T00:00:00.000Z`), lte: new Date(`${req.body.periodEnd}T23:59:59.999Z`) },
            settlementItems: { none: {} },
          },
        },
        include: { booking: true },
      });

      if (snapshots.length === 0) {
        throw Errors.conflict('NO_ELIGIBLE_BOOKINGS', 'No unsettled third-party bookings found in the selected period.');
      }

      const totals = snapshots.reduce(
        (acc, s) => ({
          gross: acc.gross + Number(s.grossAmount),
          discount: acc.discount + Number(s.discountAmount),
          tax: acc.tax + Number(s.taxAmount),
          commission: acc.commission + Number(s.commissionAmount),
          gatewayFee: acc.gatewayFee + Number(s.gatewayFeeAmount),
          net: acc.net + Number(s.ownerNetPayable),
        }),
        { gross: 0, discount: 0, tax: 0, commission: 0, gatewayFee: 0, net: 0 },
      );

      const settlement = await prisma.ownerSettlement.create({
        data: {
          settlementReference: generateCode('STL'),
          ownerId: owner.id,
          periodStart: new Date(`${req.body.periodStart}T00:00:00.000Z`),
          periodEnd: new Date(`${req.body.periodEnd}T00:00:00.000Z`),
          grossAmount: roundMoney(totals.gross),
          discountAmount: roundMoney(totals.discount),
          taxAmount: roundMoney(totals.tax),
          commissionAmount: roundMoney(totals.commission),
          gatewayFeeAmount: roundMoney(totals.gatewayFee),
          netPayable: roundMoney(totals.net),
          status: 'PENDING_APPROVAL',
          items: {
            create: snapshots.map((s) => ({
              bookingId: s.bookingId,
              grossAmount: s.grossAmount,
              commission: s.commissionAmount,
              netPayable: s.ownerNetPayable,
            })),
          },
        },
        include: { items: true },
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        action: 'SETTLEMENT_GENERATED',
        entityType: 'owner_settlement',
        entityId: settlement.id,
        afterJson: { netPayable: settlement.netPayable, bookingsCount: snapshots.length },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, settlement, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.post('/settlements/:id/mark-paid', validateBody(z.object({ providerRef: z.string().min(3).max(120) })), async (req, res, next) => {
  try {
    const settlement = await prisma.ownerSettlement.findUnique({ where: { id: req.params.id } });
    if (!settlement) throw Errors.notFound('Settlement');
    if (settlement.status === 'PAID') throw Errors.conflict('ALREADY_PAID', 'Settlement is already marked PAID.');

    const updated = await prisma.$transaction(async (tx) => {
      const s = await tx.ownerSettlement.update({
        where: { id: settlement.id },
        data: { status: 'PAID', approvedById: req.auth!.userId, paidAt: new Date() },
      });
      await tx.settlementPayout.create({
        data: {
          settlementId: s.id,
          provider: 'manual-bank-transfer',
          providerRef: req.body.providerRef,
          amount: s.netPayable,
          status: 'PAID',
        },
      });
      await postLedgerEntry(tx, {
        accountScope: 'THIRD_PARTY',
        entryType: 'SETTLEMENT_PAYOUT',
        amount: -Number(s.netPayable),
        currency: s.currency,
        description: `Owner settlement payout ${s.settlementReference}`,
        ownerId: s.ownerId,
        settlementId: s.id,
        createdById: req.auth!.userId,
      });
      return s;
    });

    await writeAuditLog({
      actorId: req.auth!.userId,
      actorRole: 'ADMIN',
      action: 'SETTLEMENT_PAID',
      entityType: 'owner_settlement',
      entityId: settlement.id,
      afterJson: { providerRef: req.body.providerRef },
      ipAddress: req.ip,
      requestId: res.locals.requestId,
    });

    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

// System Settings & Ledger & Audit Logs
router.get('/settings', async (_req, res, next) => {
  try {
    const settings = await prisma.systemSetting.findMany({ orderBy: [{ category: 'asc' }, { key: 'asc' }] });
    return sendSuccess(res, settings);
  } catch (err) {
    return next(err);
  }
});

router.patch('/settings/:key', validateBody(z.object({ valueJson: z.unknown() })), async (req, res, next) => {
  try {
    const updated = await prisma.systemSetting.update({
      where: { key: req.params.key },
      data: { valueJson: req.body.valueJson as object, isSampleData: false, updatedById: req.auth!.userId },
    });
    await writeAuditLog({
      actorId: req.auth!.userId,
      actorRole: 'ADMIN',
      action: 'SETTING_UPDATED',
      entityType: 'system_setting',
      entityId: req.params.key,
      afterJson: { valueJson: req.body.valueJson },
      ipAddress: req.ip,
      requestId: res.locals.requestId,
    });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

router.get('/refunds', async (_req, res, next) => {
  try {
    const refunds = await prisma.refund.findMany({
      include: { payment: { select: { paymentReference: true, amount: true, purpose: true, user: { select: { fullName: true, email: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return sendSuccess(res, refunds);
  } catch (err) {
    return next(err);
  }
});

router.get('/reports/ledger.csv', async (_req, res, next) => {
  try {
    const rows = await prisma.financialLedgerEntry.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 });
    const header = 'entryNumber,accountScope,entryType,amount,currency,description,bookingId,ownerId,createdAt\n';
    const body = rows
      .map((r) =>
        [
          r.entryNumber,
          r.accountScope,
          r.entryType,
          r.amount.toString(),
          r.currency,
          `"${String(r.description).replace(/"/g, '""')}"`,
          r.bookingId ?? '',
          r.ownerId ?? '',
          r.createdAt.toISOString(),
        ].join(','),
      )
      .join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="brindhavan-ledger.csv"');
    return res.send(header + body);
  } catch (err) {
    return next(err);
  }
});

router.get('/ledger', async (_req, res, next) => {
  try {
    const entries = await prisma.financialLedgerEntry.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return sendSuccess(res, entries);
  } catch (err) {
    return next(err);
  }
});

router.get('/alerts', async (_req, res, next) => {
  try {
    const [alerts, securityEvents] = await Promise.all([
      prisma.systemAlert.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.securityEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    return sendSuccess(res, { alerts, securityEvents });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/alerts/:id/resolve',
  validateBody(z.object({ status: z.enum(['ACKNOWLEDGED', 'RESOLVED']) })),
  async (req, res, next) => {
    try {
      const updated = await prisma.systemAlert.update({
        where: { id: req.params.id },
        data: { status: req.body.status, resolvedById: req.auth!.userId, resolvedAt: new Date() },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/audit-logs', async (_req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return sendSuccess(res, logs);
  } catch (err) {
    return next(err);
  }
});

export default router;
