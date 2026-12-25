import type { Request, Response, NextFunction } from 'express';
import type { ZodSchema } from 'zod';
import { Errors } from '../common/errors.js';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(Errors.validation(result.error.flatten()));
    }
    req.body = result.data;
    return next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(Errors.validation(result.error.flatten()));
    }
    req.query = result.data as Request['query'];
    return next();
  };
}
