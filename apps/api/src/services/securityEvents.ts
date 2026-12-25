import { Prisma, SecurityEventSeverity } from '@prisma/client';
import { prisma } from '../config/db.js';

export async function recordSecurityEvent(input: {
  eventType: string;
  severity?: SecurityEventSeverity;
  actorUserId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  description: string;
  metaJson?: unknown;
}) {
  try {
    await prisma.securityEvent.create({
      data: {
        eventType: input.eventType,
        severity: input.severity ?? 'MEDIUM',
        actorUserId: input.actorUserId ?? null,
        ipAddress: input.ipAddress ?? null,
        requestId: input.requestId ?? null,
        description: input.description,
        metaJson: input.metaJson !== undefined ? (input.metaJson as Prisma.InputJsonValue) : undefined,
      },
    });
  } catch (err) {
    console.error('SecurityEvent write failed:', err);
  }
}
