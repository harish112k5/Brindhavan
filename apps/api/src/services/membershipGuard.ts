import { prisma } from '../config/db.js';
import { Errors } from '../common/errors.js';

/**
 * STRICT INDIVIDUAL MEMBERSHIP GUARD (Server-side enforced)
 * - Membership MUST belong to the authenticated user.
 * - Membership MUST be ACTIVE and unexpired right now.
 * - Zero sharing, zero transfer permitted.
 */
export async function requireActiveIndividualMembership(userId: string) {
  const now = new Date();
  const membership = await prisma.membership.findFirst({
    where: {
      userId,
      status: 'ACTIVE',
      startsAt: { lte: now },
      expiresAt: { gt: now },
    },
    include: {
      purchase: {
        include: { snapshot: true },
      },
    },
    orderBy: { expiresAt: 'desc' },
  });

  if (!membership || !membership.purchase.snapshot) {
    throw Errors.forbidden('An active individual membership belonging to your account is required before creating bookings or reserving inventory.');
  }

  return {
    membership,
    snapshot: membership.purchase.snapshot,
  };
}
