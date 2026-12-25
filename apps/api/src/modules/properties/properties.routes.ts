import { Router } from 'express';
import { z } from 'zod';
import { isoDateSchema, paginationQuerySchema } from '@brindhavan/shared-contracts';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { expandStayNights } from '../../common/date.js';
import { paginateMeta, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { getPropertyAvailability } from '../../services/inventory.js';
import { writeAuditLog } from '../../services/audit.js';

const router = Router();

async function assertCanManageProperty(propertyId: string, userId: string, roles: string[]) {
  const property = await prisma.property.findFirst({
    where: { id: propertyId, deletedAt: null },
    include: { owner: true, managers: true },
  });
  if (!property) throw Errors.notFound('Property');
  if (roles.includes('ADMIN') || roles.includes('SUPER_ADMIN')) return property;
  if (roles.includes('OWNER') && property.owner?.userId === userId) return property;
  if (roles.includes('PROPERTY_MANAGER') && property.managers.some((m) => m.userId === userId)) return property;
  throw Errors.forbidden('You do not have management access to this property.');
}

// Public: categories & amenities catalog
router.get('/meta/catalog', async (_req, res, next) => {
  try {
    const [categories, amenities] = await Promise.all([
      prisma.propertyCategory.findMany({ orderBy: { name: 'asc' } }),
      prisma.amenity.findMany({ orderBy: { name: 'asc' } }),
    ]);
    return sendSuccess(res, { categories, amenities });
  } catch (err) {
    return next(err);
  }
});

// Public: search published properties ONLY
router.get(
  '/',
  validateQuery(
    paginationQuerySchema.extend({
      city: z.string().max(80).optional(),
      category: z.string().max(60).optional(),
      ownershipType: z.enum(['BRINDHAVAN_OWNED', 'THIRD_PARTY']).optional(),
      guests: z.coerce.number().int().min(1).max(5000).optional(),
      minPrice: z.coerce.number().nonnegative().optional(),
      maxPrice: z.coerce.number().nonnegative().optional(),
      supportsEvents: z.coerce.boolean().optional(),
      featured: z.coerce.boolean().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const q = req.query as Record<string, unknown>;
      const page = Number(q.page ?? 1);
      const limit = Number(q.limit ?? 20);
      const skip = (page - 1) * limit;

      const where: Record<string, unknown> = {
        status: 'PUBLISHED',
        isAdminLocked: false,
        isOwnerVisible: true,
        deletedAt: null,
        OR: [{ ownerId: null }, { owner: { status: 'APPROVED' } }],
      };

      if (q.search) {
        const s = String(q.search);
        where.AND = [
          {
            OR: [
              { name: { contains: s, mode: 'insensitive' } },
              { city: { contains: s, mode: 'insensitive' } },
              { state: { contains: s, mode: 'insensitive' } },
              { description: { contains: s, mode: 'insensitive' } },
            ],
          },
        ];
      }
      if (q.city) where.city = { contains: String(q.city), mode: 'insensitive' };
      if (q.category) where.category = { slug: String(q.category) };
      if (q.ownershipType) where.ownershipType = q.ownershipType;
      if (q.guests) where.maxGuests = { gte: Number(q.guests) };
      if (q.supportsEvents === true) where.supportsEvents = true;
      if (q.featured === true) where.isFeatured = true;
      if (q.minPrice !== undefined || q.maxPrice !== undefined) {
        where.roomTypes = {
          some: {
            isActive: true,
            basePrice: {
              ...(q.minPrice !== undefined ? { gte: Number(q.minPrice) } : {}),
              ...(q.maxPrice !== undefined ? { lte: Number(q.maxPrice) } : {}),
            },
          },
        };
      }

      const [items, total] = await Promise.all([
        prisma.property.findMany({
          where,
          skip,
          take: limit,
          include: {
            category: true,
            images: { orderBy: [{ isCover: 'desc' }, { sortOrder: 'asc' }] },
            amenities: { include: { amenity: true } },
            roomTypes: {
              where: { isActive: true, isAdminLocked: false, deletedAt: null },
              orderBy: { basePrice: 'asc' },
              select: {
                id: true,
                name: true,
                category: true,
                sizeSqFt: true,
                basePrice: true,
                weekendPrice: true,
                maxOccupancy: true,
                currency: true,
                instantBookable: true,
                images: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true, caption: true } },
                _count: { select: { rooms: { where: { isActive: true, isAdminLocked: false, deletedAt: null } } } },
              },
            },
            reviews: { where: { isPublished: true }, select: { rating: true } },
          },
          orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
        }),
        prisma.property.count({ where }),
      ]);

      const formatted = items.map((p) => {
        const avgRating =
          p.reviews.length > 0 ? Math.round((p.reviews.reduce((a, r) => a + r.rating, 0) / p.reviews.length) * 10) / 10 : null;
        return {
          ...p,
          startingPrice: p.roomTypes[0] ? Number(p.roomTypes[0].basePrice) : null,
          avgRating,
          reviewCount: p.reviews.length,
          reviews: undefined,
        };
      });

      return sendSuccess(res, formatted, 200, paginateMeta(page, limit, total));
    } catch (err) {
      return next(err);
    }
  },
);

// Public: property detail (by UUID or slug) — never expose unpublished/suspended properties
router.get('/:idOrSlug', async (req, res, next) => {
  try {
    const param = req.params.idOrSlug;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(param);

    const property = await prisma.property.findFirst({
      where: {
        ...(isUuid ? { id: param } : { slug: param }),
        status: 'PUBLISHED',
        isAdminLocked: false,
        isOwnerVisible: true,
        deletedAt: null,
        OR: [{ ownerId: null }, { owner: { status: 'APPROVED' } }],
      },
      include: {
        category: true,
        images: { orderBy: [{ isCover: 'desc' }, { sortOrder: 'asc' }] },
        amenities: { include: { amenity: true } },
        policies: { include: { policyVersion: true } },
        roomTypes: {
          where: { isActive: true, isAdminLocked: false, deletedAt: null },
          include: {
            images: true,
            amenities: { include: { amenity: true } },
            _count: { select: { rooms: { where: { isActive: true, isAdminLocked: false, deletedAt: null } } } },
          },
          orderBy: { basePrice: 'asc' },
        },
        reviews: {
          where: { isPublished: true },
          include: { user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!property) throw Errors.notFound('Property');
    return sendSuccess(res, property);
  } catch (err) {
    return next(err);
  }
});

// Public availability preview
router.get(
  '/:id/availability',
  validateQuery(z.object({ checkIn: isoDateSchema, checkOut: isoDateSchema })),
  async (req, res, next) => {
    try {
      const property = await prisma.property.findFirst({
        where: { id: req.params.id, status: 'PUBLISHED', isAdminLocked: false, isOwnerVisible: true, deletedAt: null },
        select: { id: true },
      });
      if (!property) throw Errors.notFound('Property');
      const availability = await getPropertyAvailability(property.id, String(req.query.checkIn), String(req.query.checkOut));
      return sendSuccess(res, availability);
    } catch (err) {
      return next(err);
    }
  },
);

// Public BookMyShow-style 1-month slot availability calendar (green=available, amber=limited, red=full)
router.get(
  '/:id/availability-calendar',
  validateQuery(
    z.object({
      month: z.string().regex(/^\d{4}-\d{2}$/, 'month must be YYYY-MM'),
      roomTypeId: z.string().uuid().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const property = await prisma.property.findFirst({
        where: { id: req.params.id, status: 'PUBLISHED', isAdminLocked: false, isOwnerVisible: true, deletedAt: null },
        select: { id: true },
      });
      if (!property) throw Errors.notFound('Property');

      const monthStr = String(req.query.month);
      const roomTypeId = req.query.roomTypeId ? String(req.query.roomTypeId) : undefined;
      const [yearStr, monStr] = monthStr.split('-');
      const year = Number(yearStr);
      const monthIdx = Number(monStr) - 1; // 0-indexed
      const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
      const firstDay = new Date(Date.UTC(year, monthIdx, 1));
      const lastDay = new Date(Date.UTC(year, monthIdx, daysInMonth));
      const todayIso = new Date().toISOString().slice(0, 10);
      const now = new Date();

      const activeRooms = await prisma.room.findMany({
        where: {
          propertyId: property.id,
          ...(roomTypeId ? { roomTypeId } : {}),
          isActive: true,
          isAdminLocked: false,
          deletedAt: null,
          operationalStatus: { not: 'MAINTENANCE' },
          roomType: { isActive: true, isAdminLocked: false, deletedAt: null },
        },
        select: { id: true, roomTypeId: true },
      });

      const activeRoomIds = new Set(activeRooms.map((r) => r.id));
      const totalUnits = activeRooms.length;

      const reservations = totalUnits > 0
        ? await prisma.inventoryReservation.findMany({
            where: {
              propertyId: property.id,
              roomId: { in: Array.from(activeRoomIds) },
              stayDate: { gte: firstDay, lte: lastDay },
              OR: [
                { status: { in: ['CONFIRMED', 'BLOCKED'] } },
                { status: 'HELD', holdExpiresAt: { gt: now } },
              ],
            },
            select: { roomId: true, stayDate: true },
          })
        : [];

      const bookedByDate = new Map<string, Set<string>>();
      for (const r of reservations) {
        const dIso = r.stayDate.toISOString().slice(0, 10);
        if (!bookedByDate.has(dIso)) bookedByDate.set(dIso, new Set());
        bookedByDate.get(dIso)!.add(r.roomId);
      }

      const days = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const dateIso = `${yearStr}-${monStr}-${String(d).padStart(2, '0')}`;
        const bookedUnits = bookedByDate.get(dateIso)?.size ?? 0;
        const availableUnits = Math.max(0, totalUnits - bookedUnits);
        let status: 'PAST' | 'FULL' | 'LIMITED' | 'AVAILABLE';
        if (dateIso < todayIso) status = 'PAST';
        else if (totalUnits === 0 || availableUnits === 0) status = 'FULL';
        else if (bookedUnits > 0) status = 'LIMITED';
        else status = 'AVAILABLE';
        days.push({
          date: dateIso,
          day: d,
          totalUnits,
          bookedUnits,
          availableUnits,
          status,
        });
      }

      return sendSuccess(res, {
        month: monthStr,
        roomTypeId: roomTypeId ?? null,
        totalUnits,
        firstDayOfWeek: firstDay.getUTCDay(), // 0=Sun..6=Sat
        days,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/:id/rooms', async (req, res, next) => {
  try {
    const roomTypes = await prisma.roomType.findMany({
      where: {
        propertyId: req.params.id,
        isActive: true,
        isAdminLocked: false,
        deletedAt: null,
        property: { status: 'PUBLISHED', isAdminLocked: false, isOwnerVisible: true },
      },
      include: { images: true, amenities: { include: { amenity: true } } },
    });
    return sendSuccess(res, roomTypes);
  } catch (err) {
    return next(err);
  }
});

// Create property (Admin for BRINDHAVAN_OWNED; approved Owner for THIRD_PARTY)
const createPropertySchema = z.object({
  name: z.string().trim().min(3).max(160),
  categoryId: z.string().uuid(),
  ownershipType: z.enum(['BRINDHAVAN_OWNED', 'THIRD_PARTY']).default('THIRD_PARTY'),
  shortDescription: z.string().max(320).optional(),
  description: z.string().trim().min(20).max(5000),
  addressLine1: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  postalCode: z.string().max(20).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  checkInTime: z.string().default('14:00'),
  checkOutTime: z.string().default('11:00'),
  maxGuests: z.number().int().min(1).max(10000),
  houseRules: z.string().max(3000).optional(),
  supportsEvents: z.boolean().default(false),
  supportsEntireProperty: z.boolean().default(false),
  entirePropertyRequiresApproval: z.boolean().default(true),
  villaInstantBookable: z.boolean().default(true),
});

router.post(
  '/',
  requireAuth,
  requireRoles('OWNER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(createPropertySchema),
  async (req, res, next) => {
    try {
      const isAdmin = hasRole(req.auth, 'ADMIN') || hasRole(req.auth, 'SUPER_ADMIN');
      let ownershipType = req.body.ownershipType;
      let ownerId: string | null = null;

      if (!isAdmin) {
        ownershipType = 'THIRD_PARTY';
        const owner = await prisma.owner.findUnique({ where: { userId: req.auth!.userId } });
        if (!owner || owner.status !== 'APPROVED') {
          throw Errors.forbidden('Your owner account must be approved by Admin before creating property listings.');
        }
        ownerId = owner.id;
      } else if (ownershipType === 'THIRD_PARTY') {
        throw Errors.badRequest('OWNER_REQUIRED', 'Admin must assign a verified owner for third-party properties.');
      }

      const slug = `${req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
      const property = await prisma.property.create({
        data: {
          ...req.body,
          slug,
          ownershipType,
          ownerId,
          status: isAdmin && ownershipType === 'BRINDHAVAN_OWNED' ? 'APPROVED' : 'DRAFT',
        },
      });

      await writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: isAdmin ? 'ADMIN' : 'OWNER',
        action: 'PROPERTY_CREATE',
        entityType: 'property',
        entityId: property.id,
        afterJson: { name: property.name, ownershipType: property.ownershipType, status: property.status },
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });

      return sendSuccess(res, property, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch('/:id', requireAuth, requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN'), async (req, res, next) => {
  try {
    await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
    const allowed = createPropertySchema.partial().omit({ ownershipType: true }).safeParse(req.body);
    if (!allowed.success) throw Errors.validation(allowed.error.flatten());
    const updated = await prisma.property.update({ where: { id: req.params.id }, data: allowed.data });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

// Owner submits draft property for Admin approval
router.post('/:id/submit-approval', requireAuth, requireRoles('OWNER'), async (req, res, next) => {
  try {
    const property = await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
    if (!['DRAFT', 'REJECTED'].includes(property.status)) {
      throw Errors.conflict('INVALID_STATUS', `Cannot submit property from status ${property.status}`);
    }
    const updated = await prisma.property.update({
      where: { id: property.id },
      data: { status: 'PENDING_APPROVAL' },
    });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
});

// Add room type
router.post(
  '/:id/room-types',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(120),
      category: z.enum(['ROOM', 'SUITE', 'VILLA', 'COTTAGE']).default('ROOM'),
      description: z.string().trim().min(5).max(2000),
      bedConfiguration: z.string().trim().min(2).max(120),
      maxAdults: z.number().int().min(1).max(50),
      maxChildren: z.number().int().min(0).max(50).default(0),
      maxOccupancy: z.number().int().min(1).max(100),
      sizeSqFt: z.number().int().positive().optional(),
      basePrice: z.number().positive(),
      weekendPrice: z.number().positive().optional(),
      extraBedSupported: z.boolean().default(false),
      extraBedPrice: z.number().nonnegative().optional(),
      minStayNights: z.number().int().min(1).max(30).default(1),
      instantBookable: z.boolean().default(true),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const roomType = await prisma.roomType.create({
        data: { propertyId: req.params.id, ...req.body },
      });
      return sendSuccess(res, roomType, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Add physical room unit
router.post(
  '/:id/rooms',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      roomTypeId: z.string().uuid(),
      roomNumber: z.string().trim().min(1).max(40),
      floor: z.string().max(20).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const room = await prisma.room.create({
        data: { propertyId: req.params.id, ...req.body },
      });
      return sendSuccess(res, room, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Maintenance / Owner block (expands to inventory_reservations BLOCKED rows)
router.post(
  '/:id/blocks',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN'),
  validateBody(
    z.object({
      scope: z.enum(['ROOM', 'PROPERTY']),
      roomId: z.string().uuid().optional(),
      startDate: isoDateSchema,
      endDate: isoDateSchema,
      reason: z.string().trim().min(3).max(300),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const nights = expandStayNights(req.body.startDate, req.body.endDate);

      const block = await prisma.$transaction(async (tx) => {
        const rooms =
          req.body.scope === 'PROPERTY'
            ? await tx.room.findMany({ where: { propertyId: req.params.id, isActive: true, deletedAt: null }, select: { id: true } })
            : await tx.room.findMany({ where: { id: req.body.roomId, propertyId: req.params.id }, select: { id: true } });

        if (rooms.length === 0) throw Errors.notFound('Target room(s)');

        const conflict = await tx.inventoryReservation.findFirst({
          where: {
            roomId: { in: rooms.map((r) => r.id) },
            stayDate: { in: nights },
            status: { in: ['CONFIRMED', 'HELD'] },
          },
        });
        if (conflict) {
          throw Errors.conflict('BLOCK_CONFLICT', 'Cannot block dates overlapping an existing confirmed booking or active hold.');
        }

        const created = await tx.availabilityBlock.create({
          data: {
            propertyId: req.params.id,
            roomId: req.body.scope === 'ROOM' ? req.body.roomId : null,
            scope: req.body.scope,
            startDate: nights[0],
            endDate: new Date(`${req.body.endDate}T00:00:00.000Z`),
            reason: req.body.reason,
            createdById: req.auth!.userId,
          },
        });

        await tx.inventoryReservation.createMany({
          data: rooms.flatMap((r) =>
            nights.map((stayDate) => ({
              propertyId: req.params.id,
              roomId: r.id,
              blockId: created.id,
              stayDate,
              status: 'BLOCKED' as const,
            })),
          ),
        });
        return created;
      });

      return sendSuccess(res, block, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Add seasonal pricing rule for a room type
router.post(
  '/:id/room-types/:roomTypeId/seasonal-rates',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN'),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(100),
      startDate: isoDateSchema,
      endDate: isoDateSchema,
      nightlyPrice: z.number().positive(),
      priority: z.number().int().min(1).max(100).default(1),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const start = new Date(`${req.body.startDate}T00:00:00.000Z`);
      const end = new Date(`${req.body.endDate}T00:00:00.000Z`);
      if (end < start) throw Errors.badRequest('INVALID_DATE_RANGE', 'End date must be on or after start date.');
      const rate = await prisma.seasonalRate.create({
        data: {
          roomTypeId: req.params.roomTypeId,
          name: req.body.name,
          startDate: start,
          endDate: end,
          nightlyPrice: req.body.nightlyPrice,
          priority: req.body.priority,
        },
      });
      return sendSuccess(res, rate, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Add property image metadata (accepts both relative /api/v1/uploads/images/... and HTTPS URLs)
const safeImageUrl = z
  .string()
  .trim()
  .min(3)
  .max(1000)
  .refine(
    (v) => v.startsWith('/api/v1/uploads/images/') || /^https?:\/\//i.test(v),
    'Image URL must be an uploaded Brindhavan image path or http(s) URL.',
  );

router.post(
  '/:id/images',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      url: safeImageUrl,
      caption: z.string().max(180).optional(),
      isCover: z.boolean().default(false),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const image = await prisma.$transaction(async (tx) => {
        if (req.body.isCover) {
          await tx.propertyImage.updateMany({ where: { propertyId: req.params.id }, data: { isCover: false } });
        }
        return tx.propertyImage.create({
          data: { propertyId: req.params.id, url: req.body.url, caption: req.body.caption, isCover: req.body.isCover },
        });
      });
      return sendSuccess(res, image, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Attach photo(s) to a specific room type (so every room shows its own real photo!)
router.post(
  '/:id/room-types/:roomTypeId/images',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      url: safeImageUrl,
      caption: z.string().max(180).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const rt = await prisma.roomType.findFirst({ where: { id: req.params.roomTypeId, propertyId: req.params.id } });
      if (!rt) throw Errors.notFound('Room type');
      const count = await prisma.roomImage.count({ where: { roomTypeId: rt.id } });
      const img = await prisma.roomImage.create({
        data: { roomTypeId: rt.id, url: req.body.url, caption: req.body.caption, sortOrder: count },
      });
      return sendSuccess(res, img, 201);
    } catch (err) {
      return next(err);
    }
  },
);

// Edit room type (size sq.ft, rate, occupancy, bed config)
router.patch(
  '/:id/room-types/:roomTypeId',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(120).optional(),
      category: z.enum(['ROOM', 'SUITE', 'VILLA', 'COTTAGE']).optional(),
      description: z.string().trim().min(5).max(2000).optional(),
      bedConfiguration: z.string().trim().min(2).max(120).optional(),
      maxAdults: z.number().int().min(1).max(50).optional(),
      maxChildren: z.number().int().min(0).max(50).optional(),
      maxOccupancy: z.number().int().min(1).max(100).optional(),
      sizeSqFt: z.number().int().positive().optional(),
      basePrice: z.number().positive().optional(),
      weekendPrice: z.number().positive().optional().nullable(),
      extraBedSupported: z.boolean().optional(),
      extraBedPrice: z.number().nonnegative().optional().nullable(),
      instantBookable: z.boolean().optional(),
      isActive: z.boolean().optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const prop = await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const isAdmin = req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN');
      if (prop.isAdminLocked && !isAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: 'ADMIN_LOCKED', message: prop.adminLockReason ?? 'This property is locked by Admin and cannot be modified.' },
          requestId: res.locals.requestId,
        });
      }
      const rt = await prisma.roomType.findFirst({ where: { id: req.params.roomTypeId, propertyId: req.params.id } });
      if (!rt) throw Errors.notFound('Room type');
      if (rt.isAdminLocked && !isAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: 'ADMIN_LOCKED', message: rt.adminLockReason ?? 'This room type is locked by Admin and cannot be changed.' },
          requestId: res.locals.requestId,
        });
      }
      const updated = await prisma.roomType.update({ where: { id: rt.id }, data: req.body });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

// Owner / Manager / Admin toggle physical room visibility (isActive) or operational status
router.patch(
  '/:id/rooms/:roomId',
  requireAuth,
  requireRoles('OWNER', 'PROPERTY_MANAGER', 'ADMIN', 'SUPER_ADMIN'),
  validateBody(
    z.object({
      isActive: z.boolean().optional(),
      operationalStatus: z.enum(['AVAILABLE', 'OCCUPIED', 'RESERVED', 'HELD', 'CLEANING', 'MAINTENANCE', 'BLOCKED']).optional(),
      notes: z.string().max(400).optional().nullable(),
    }),
  ),
  async (req, res, next) => {
    try {
      const prop = await assertCanManageProperty(req.params.id, req.auth!.userId, req.auth!.roles);
      const isAdmin = req.auth!.roles.includes('ADMIN') || req.auth!.roles.includes('SUPER_ADMIN');
      if (prop.isAdminLocked && !isAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: 'ADMIN_LOCKED', message: prop.adminLockReason ?? 'This property is locked by Admin.' },
          requestId: res.locals.requestId,
        });
      }
      const room = await prisma.room.findFirst({ where: { id: req.params.roomId, propertyId: req.params.id } });
      if (!room) throw Errors.notFound('Room');
      if (room.isAdminLocked && !isAdmin) {
        return res.status(403).json({
          success: false,
          error: { code: 'ADMIN_LOCKED', message: room.adminLockReason ?? 'This room is locked by Admin.' },
          requestId: res.locals.requestId,
        });
      }
      const updated = await prisma.room.update({ where: { id: room.id }, data: req.body });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
