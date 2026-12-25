import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { RoleCode } from '@prisma/client';
import { env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { prisma } from '../config/db.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  roles: RoleCode[];
  ownerId?: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface AccessPayload {
  sub: string;
  sid: string;
  email: string;
  roles: RoleCode[];
  ownerId?: string | null;
}

export function signAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      return next(Errors.unauthorized('Missing bearer access token'));
    }
    const token = header.slice(7).trim();
    const decoded = verifyAccessToken(token);

    // Ensure session has not been revoked
    const session = await prisma.userSession.findUnique({
      where: { id: decoded.sid },
      select: { id: true, revokedAt: true, user: { select: { isActive: true, deletedAt: true } } },
    });
    if (!session || session.revokedAt || !session.user.isActive || session.user.deletedAt) {
      return next(Errors.unauthorized('Session is invalid or revoked'));
    }

    req.auth = {
      userId: decoded.sub,
      sessionId: decoded.sid,
      email: decoded.email,
      roles: decoded.roles,
      ownerId: decoded.ownerId ?? null,
    };
    return next();
  } catch {
    return next(Errors.unauthorized('Invalid or expired access token'));
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next();
  try {
    const decoded = verifyAccessToken(header.slice(7).trim());
    req.auth = {
      userId: decoded.sub,
      sessionId: decoded.sid,
      email: decoded.email,
      roles: decoded.roles,
      ownerId: decoded.ownerId ?? null,
    };
  } catch {
    // ignore invalid optional token
  }
  return next();
}

export function requireRoles(...allowed: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(Errors.unauthorized());
    const ok = req.auth.roles.some((r) => allowed.includes(r));
    if (!ok) return next(Errors.forbidden(`Requires one of roles: ${allowed.join(', ')}`));
    return next();
  };
}

export function hasRole(auth: AuthContext | undefined, role: RoleCode): boolean {
  return !!auth?.roles.includes(role);
}
