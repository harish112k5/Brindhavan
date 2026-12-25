import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('Brindhavan'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z.string().default('/api/v1'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  DEFAULT_CURRENCY: z.string().length(3).default('INR'),
  DATABASE_URL: z.string().min(1).default('postgresql://brindhavan:brindhavan_dev_password@localhost:5432/brindhavan?schema=public'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-insecure-access-secret-change-in-production-0001'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-insecure-refresh-secret-change-in-production-0002'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  OTP_EXPIRES_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  INVENTORY_HOLD_DURATION_MINUTES: z.coerce.number().int().min(1).max(120).default(10),
  HOLD_CLEANUP_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  PAYMENT_PROVIDER: z.enum(['sandbox', 'razorpay', 'stripe']).default('sandbox'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(8).default('dev-webhook-hmac-secret-change-me'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  EMAIL_PROVIDER: z.enum(['console', 'smtp', 'sendgrid']).default('console'),
  SMS_PROVIDER: z.enum(['console', 'twilio', 'msg91']).default('console'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('brindhavan-media'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.string().default('true'),
  S3_PUBLIC_BASE_URL: z.string().optional(),
  MAX_UPLOAD_FILE_SIZE_MB: z.coerce.number().int().min(1).max(50).default(10),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().default(300),
  BANK_ENCRYPTION_KEY: z.string().default('0123456789abcdef0123456789abcdef'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const corsOrigins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);

// Production fail-fast security guard: never boot in production with dev placeholders or sandbox payments.
if (env.NODE_ENV === 'production') {
  const weakSecrets = [
    ['JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET, 'dev-insecure'],
    ['JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET, 'dev-insecure'],
    ['PAYMENT_WEBHOOK_SECRET', env.PAYMENT_WEBHOOK_SECRET, 'dev-webhook'],
    ['BANK_ENCRYPTION_KEY', env.BANK_ENCRYPTION_KEY, '0123456789abcdef'],
  ].filter(([, val, marker]) => val.includes(marker) || val.includes('replace-with'));

  if (weakSecrets.length > 0) {
    console.error(
      'SECURITY ERROR: Refusing to start in production with placeholder secrets:',
      weakSecrets.map(([k]) => k).join(', '),
    );
    process.exit(1);
  }
  if (env.PAYMENT_PROVIDER === 'sandbox') {
    console.error('SECURITY ERROR: PAYMENT_PROVIDER=sandbox is forbidden in production.');
    process.exit(1);
  }
}
