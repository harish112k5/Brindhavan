import crypto from 'crypto';
import express, { type Request } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { corsOrigins, env } from './config/env.js';
import { prisma } from './config/db.js';
import { openApiSpec } from './config/swagger.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './modules/auth/auth.routes.js';
import membershipRoutes from './modules/memberships/memberships.routes.js';
import ownerRoutes from './modules/owners/owners.routes.js';
import propertyRoutes from './modules/properties/properties.routes.js';
import bookingRoutes from './modules/bookings/bookings.routes.js';
import specialRequestRoutes from './modules/special-requests/specialRequests.routes.js';
import eventRoutes from './modules/events/events.routes.js';
import paymentRoutes from './modules/payments/payments.routes.js';
import operationsRoutes from './modules/operations/operations.routes.js';
import supportRoutes from './modules/support/support.routes.js';
import reviewRoutes from './modules/reviews/reviews.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import uploadsRoutes from './modules/uploads/uploads.routes.js';
import investorRoutes from './modules/investors/investors.routes.js';
import adminInvestorRoutes from './modules/investors/adminInvestors.routes.js';
import discountsRoutes from './modules/discounts/discounts.routes.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigins,
      credentials: true,
    }),
  );

  // Request ID & safe rawBody capture for HMAC webhook signature verification
  app.use((req, res, next) => {
    res.locals.requestId = (req.headers['x-request-id'] as string) ?? crypto.randomUUID();
    res.setHeader('x-request-id', res.locals.requestId);
    next();
  });

  app.use(
    express.json({
      limit: '2mb',
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        if (req.originalUrl.includes('/payments/webhooks/')) {
          req.rawBody = buf;
        }
      },
    }),
  );

  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: true,
      legacyHeaders: false,
    }) as unknown as express.RequestHandler,
  );

  // OpenAPI / Swagger Docs
  app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use(
    '/api/docs',
    swaggerUi.serve as unknown as express.RequestHandler[],
    swaggerUi.setup(openApiSpec) as unknown as express.RequestHandler,
  );

  // Safe Cache-Control privacy boundaries: ONLY non-PII public catalog GETs may cache briefly.
  app.use(env.API_PREFIX, (req, res, next) => {
    const isPublicCatalog =
      req.method === 'GET' &&
      (req.path === '/properties' || req.path === '/membership/plans' || req.path === '/discounts/active');
    if (isPublicCatalog) {
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    } else if (req.path !== '/health') {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    next();
  });

  const api = express.Router();

  api.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return res.json({ success: true, data: { status: 'ok', database: 'connected', service: 'brindhavan-api' } });
    } catch {
      return res.status(503).json({ success: false, error: { code: 'DB_UNAVAILABLE', message: 'Database connection unavailable' } });
    }
  });

  api.use('/auth', authRoutes);
  api.use('/membership', membershipRoutes);
  api.use('/owners', ownerRoutes);
  api.use('/properties', propertyRoutes);
  api.use('/bookings', bookingRoutes);
  api.use('/special-requests', specialRequestRoutes);
  api.use('/events', eventRoutes);
  api.use('/payments', paymentRoutes);
  api.use('/operations', operationsRoutes);
  api.use('/support', supportRoutes);
  api.use('/reviews', reviewRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/uploads', uploadsRoutes);
  api.use('/discounts', discountsRoutes);
  api.use('/investors', investorRoutes);
  api.use('/admin', adminInvestorRoutes);
  api.use('/admin', adminRoutes);

  app.use(env.API_PREFIX, api);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: 'API endpoint not found.' },
      requestId: res.locals.requestId,
    });
  });

  app.use(errorHandler);
  return app;
}
