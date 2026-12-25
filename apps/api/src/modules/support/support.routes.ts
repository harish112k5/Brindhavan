import { Router } from 'express';
import { z } from 'zod';
import { callbackRequestSchema } from '@brindhavan/shared-contracts';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { generateCode, sendSuccess } from '../../common/response.js';
import { hasRole, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

const router = Router();

// Public callback enquiry (Visitors permitted!)
router.post('/callbacks', validateBody(callbackRequestSchema), async (req, res, next) => {
  try {
    const cb = await prisma.callbackRequest.create({ data: req.body });
    return sendSuccess(res, cb, 201);
  } catch (err) {
    return next(err);
  }
});

router.get('/callbacks', requireAuth, requireRoles('ADMIN', 'BOOKING_STAFF'), async (_req, res, next) => {
  try {
    const list = await prisma.callbackRequest.findMany({ orderBy: { createdAt: 'desc' } });
    return sendSuccess(res, list);
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/callbacks/:id',
  requireAuth,
  requireRoles('ADMIN', 'BOOKING_STAFF'),
  validateBody(z.object({ status: z.enum(['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED']) })),
  async (req, res, next) => {
    try {
      const updated = await prisma.callbackRequest.update({ where: { id: req.params.id }, data: { status: req.body.status, assignedToId: req.auth!.userId } });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/tickets',
  requireAuth,
  validateBody(
    z.object({
      category: z.enum(['GENERAL', 'BOOKING_COMPLAINT', 'PAYMENT_COMPLAINT', 'REFUND_COMPLAINT', 'PROPERTY_COMPLAINT', 'EVENT_ENQUIRY', 'CALLBACK']).default('GENERAL'),
      subject: z.string().trim().min(4).max(200),
      description: z.string().trim().min(10).max(2000),
      bookingRef: z.string().max(40).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const ticket = await prisma.supportTicket.create({
        data: {
          ticketCode: generateCode('SUP'),
          userId: req.auth!.userId,
          ...req.body,
        },
      });
      return sendSuccess(res, ticket, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/tickets/me', requireAuth, async (req, res, next) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId: req.auth!.userId },
      include: { messages: { where: { isInternal: false }, orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, tickets);
  } catch (err) {
    return next(err);
  }
});

router.get('/tickets', requireAuth, requireRoles('ADMIN', 'BOOKING_STAFF', 'PROPERTY_MANAGER'), async (_req, res, next) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      include: { creator: { select: { fullName: true, email: true } }, messages: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, tickets);
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/tickets/:id/messages',
  requireAuth,
  validateBody(z.object({ body: z.string().trim().min(1).max(2000), isInternal: z.boolean().default(false) })),
  async (req, res, next) => {
    try {
      const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
      if (!ticket) throw Errors.notFound('Support ticket');
      const isStaff = hasRole(req.auth, 'ADMIN') || hasRole(req.auth, 'BOOKING_STAFF');
      if (ticket.userId !== req.auth!.userId && !isStaff) throw Errors.forbidden();

      const msg = await prisma.supportMessage.create({
        data: {
          ticketId: ticket.id,
          senderId: req.auth!.userId,
          body: req.body.body,
          isInternal: isStaff ? req.body.isInternal : false,
        },
      });
      return sendSuccess(res, msg, 201);
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
