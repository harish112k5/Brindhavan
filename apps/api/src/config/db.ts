import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

declare global {
  // eslint-disable-next-line no-var
  var __brindhavanPrisma: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  global.__brindhavanPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

global.__brindhavanPrisma = prisma;
