import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { Errors } from '../../common/errors.js';
import { sendSuccess } from '../../common/response.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

const router = Router();

router.get('/properties/:propertyId', async (req, res, next) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { propertyId: req.params.propertyId, isPublished: true },
      include: { user: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, reviews);
  } catch (err) {
    return next(err);
  }
});

// Only members with a COMPLETED stay can post a verified review
router.post(
  '/bookings/:bookingId',
  requireAuth,
  validateBody(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().min(5).max(1500) })),
  async (req, res, next) => {
    try {
      const booking = await prisma.booking.findUnique({ where: { id: req.params.bookingId } });
      if (!booking || booking.userId !== req.auth!.userId) throw Errors.notFound('Booking');
      if (booking.status !== 'COMPLETED') {
        throw Errors.forbidden('Reviews can only be submitted after completing your stay.');
      }

      const review = await prisma.review.create({
        data: {
          bookingId: booking.id,
          propertyId: booking.propertyId,
          userId: req.auth!.userId,
          rating: req.body.rating,
          comment: req.body.comment,
          isVerifiedStay: true,
        },
      });
      return sendSuccess(res, review, 201);
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/:id/moderate',
  requireAuth,
  requireRoles('ADMIN'),
  validateBody(z.object({ isPublished: z.boolean(), moderationNote: z.string().max(400).optional() })),
  async (req, res, next) => {
    try {
      const updated = await prisma.review.update({
        where: { id: req.params.id },
        data: { isPublished: req.body.isPublished, moderationNote: req.body.moderationNote, moderatedById: req.auth!.userId },
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
