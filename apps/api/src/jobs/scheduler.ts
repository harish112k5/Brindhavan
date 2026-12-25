import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { releaseExpiredHolds } from '../services/inventory.js';

let intervalHandle: NodeJS.Timeout | null = null;

async function sweepExpiredMemberships() {
  const now = new Date();
  const expired = await prisma.membership.findMany({
    where: { status: 'ACTIVE', expiresAt: { lte: now } },
    select: { id: true },
  });
  for (const m of expired) {
    await prisma.$transaction([
      prisma.membership.update({ where: { id: m.id }, data: { status: 'EXPIRED' } }),
      prisma.membershipHistory.create({
        data: {
          membershipId: m.id,
          fromStatus: 'ACTIVE',
          toStatus: 'EXPIRED',
          reason: 'Membership validity period elapsed',
        },
      }),
    ]);
  }
}

export function startBackgroundJobs() {
  const ms = env.HOLD_CLEANUP_INTERVAL_SECONDS * 1000;
  intervalHandle = setInterval(async () => {
    try {
      const released = await releaseExpiredHolds();
      if (released > 0) console.log(`[JOB] Released ${released} expired inventory holds`);
      await sweepExpiredMemberships();
    } catch (err) {
      console.error('[JOB] Background sweep failed:', err);
    }
  }, ms);
}

export function stopBackgroundJobs() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
