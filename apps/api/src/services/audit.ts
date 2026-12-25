import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress?: string | null;
  requestId?: string | null;
}

export async function writeAuditLog(input: AuditInput, tx?: Prisma.TransactionClient) {
  const db = tx ?? prisma;
  try {
    await db.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        beforeJson: input.beforeJson !== undefined ? (input.beforeJson as Prisma.InputJsonValue) : undefined,
        afterJson: input.afterJson !== undefined ? (input.afterJson as Prisma.InputJsonValue) : undefined,
        ipAddress: input.ipAddress ?? null,
        requestId: input.requestId ?? null,
      },
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}
