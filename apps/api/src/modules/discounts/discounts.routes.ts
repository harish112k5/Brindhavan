import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { parseIsoDate } from '../../common/date.js';
import { sendSuccess } from '../../common/response.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { writeAuditLog } from '../../services/audit.js';

const router = Router();

// Public non-PII active seasonal offers
router.get('/active', async (_req, res, next) => {
  try {
    const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
    const rows = await prisma.seasonalDiscountCampaign.findMany({
      where: {
        status: 'ACTIVE',
        stayDateTo: { gte: today },
        bookingDateTo: { gte: today },
      },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        discountType: true,
        discountValue: true,
        maxDiscountAmount: true,
        minNights: true,
        propertyId: true,
        stayDateFrom: true,
        stayDateTo: true,
        bookingDateFrom: true,
        bookingDateTo: true,
        stackableWithMembership: true,
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    });
    return sendSuccess(res, rows);
  } catch (err) {
    return next(err);
  }
});

const campaignSchema = z.object({
  code: z.string().trim().min(2).max(40).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(150),
  description: z.string().max(500).optional(),
  discountType: z.enum(['PERCENT', 'FLAT']),
  discountValue: z.number().positive(),
  maxDiscountAmount: z.number().positive().optional().nullable(),
  minNights: z.number().int().min(1).default(1),
  propertyId: z.string().uuid().optional().nullable(),
  stayDateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  stayDateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  bookingDateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  bookingDateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  priority: z.number().int().min(1).max(100).default(10),
  stackableWithMembership: z.boolean().default(false),
  usageLimit: z.number().int().positive().optional().nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED']).default('ACTIVE'),
});

router.use(requireAuth, requireRoles('ADMIN', 'SUPER_ADMIN'));

router.get('/', async (_req, res, next) => {
  try {
    const list = await prisma.seasonalDiscountCampaign.findMany({ orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }] });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

router.post('/', validateBody(campaignSchema), async (req, res, next) => {
  try {
    if (req.body.discountType === 'PERCENT' && req.body.discountValue > 100) {
      throw Errors.badRequest('INVALID_PERCENT', 'Percentage discount cannot exceed 100%.');
    }
    const stayFrom = parseIsoDate(req.body.stayDateFrom);
    const stayTo = parseIsoDate(req.body.stayDateTo);
    const bookFrom = parseIsoDate(req.body.bookingDateFrom ?? new Date().toISOString().slice(0, 10));
    const bookTo = parseIsoDate(req.body.bookingDateTo);
    if (stayTo < stayFrom) throw Errors.badRequest('INVALID_DATES', 'Stay end date must be on or after start date.');
    if (bookTo < bookFrom) throw Errors.badRequest('INVALID_DATES', 'Booking end date must be on or after start date.');

    const created = await prisma.seasonalDiscountCampaign.create({
      data: {
        code: req.body.code,
        name: req.body.name,
        description: req.body.description,
        discountType: req.body.discountType,
        discountValue: req.body.discountValue,
        maxDiscountAmount: req.body.maxDiscountAmount ?? null,
        minNights: req.body.minNights,
        propertyId: req.body.propertyId ?? null,
        stayDateFrom: stayFrom,
        stayDateTo: stayTo,
        bookingDateFrom: bookFrom,
        bookingDateTo: bookTo,
        priority: req.body.priority,
        stackableWithMembership: req.body.stackableWithMembership,
        usageLimit: req.body.usageLimit ?? null,
        status: req.body.status,
        createdById: req.auth!.userId,
      },
    });
    await writeAuditLog({
      actorId: req.auth!.userId,
      actorRole: req.auth!.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'ADMIN',
      action: 'DISCOUNT_CAMPAIGN_CREATED',
      entityType: 'seasonal_discount_campaign',
      entityId: created.id,
      afterJson: { code: created.code, status: created.status },
      ipAddress: req.ip,
      requestId: res.locals.requestId,
    });
    return sendSuccess(res, created, 201);
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/:id',
  validateBody(z.object({ status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED']) })),
  async (req, res, next) => {
    try {
      const updated = await prisma.seasonalDiscountCampaign.update({
        where: { id: req.params.id },
        data: { status: req.body.status },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
