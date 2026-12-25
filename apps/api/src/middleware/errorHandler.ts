import type { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../common/errors.js';
import { env } from '../config/env.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const requestId = res.locals.requestId as string | undefined;

  if (err instanceof AppError) {
    let message = err.message;
    if (err.code === 'VALIDATION_ERROR' && err.details && typeof err.details === 'object' && 'fieldErrors' in (err.details as object)) {
      const fields = (err.details as { fieldErrors: Record<string, string[]> }).fieldErrors;
      const summary = Object.entries(fields)
        .flatMap(([k, msgs]) => (msgs ?? []).map((m) => `${k}: ${m}`))
        .slice(0, 4)
        .join(' | ');
      if (summary) message = summary;
    }
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      requestId,
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten(),
      },
      requestId,
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: { code: 'DUPLICATE_CONFLICT', message: 'A record with this unique value already exists.' },
        requestId,
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Requested resource was not found.' },
        requestId,
      });
    }
    console.error(`[${requestId}] Prisma error ${err.code}:`, err.message);
    return res.status(400).json({
      success: false,
      error: { code: 'DATABASE_CONSTRAINT', message: 'The request could not be completed due to a data constraint.' },
      requestId,
    });
  }

  console.error(`[${requestId}] Unhandled error:`, err);
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: env.NODE_ENV === 'production' ? 'An unexpected error occurred.' : err instanceof Error ? err.message : 'Unexpected error',
    },
    requestId,
  });
}
