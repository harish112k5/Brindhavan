import { Router } from 'express';
import { prisma } from '../../config/db.js';
import { sendSuccess } from '../../common/response.js';
import { requireAuth } from '../../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({ where: { userId: req.auth!.userId }, orderBy: { sentAt: 'desc' }, take: 50 }),
      prisma.notification.count({ where: { userId: req.auth!.userId, isRead: false } }),
    ]);
    return sendSuccess(res, { items, unreadCount });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/read', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.auth!.userId },
      data: { isRead: true, readAt: new Date() },
    });
    return sendSuccess(res, { read: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.auth!.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return sendSuccess(res, { readAll: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
