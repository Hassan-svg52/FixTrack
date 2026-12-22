import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes'].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default(''),
  API_URL: z.string().url().default('http://localhost:5000'),

  MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017/fixtrack'),

  REDIS_URL: z.string().default(''),
  REDIS_KEY_PREFIX: z.string().default('fixtrack:'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(30),

  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_AUTH_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  RATE_LIMIT_API_MAX: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_API_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),

  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: bool.default(false),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  MAIL_FROM: z.string().default('FixTrack Garage <no-reply@fixtrack.local>'),

  TWILIO_ACCOUNT_SID: z.string().default(''),
  TWILIO_AUTH_TOKEN: z.string().default(''),
  TWILIO_FROM_NUMBER: z.string().default(''),

  /**
   * Online payments (FR-9.2). With both Stripe keys set, customers pay by card through
   * Stripe (use test-mode keys, sk_test_/pk_test_, per the SRS scope). Without them the
   * checkout runs in demo mode outside production: the whole flow works, no card is charged.
   */
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_PUBLISHABLE_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  // An empty value (as in .env.example) means "not set", so the default above applies.
  PAYMENTS_DEMO_MODE: z.preprocess((v) => (v === '' ? undefined : v), bool.optional()),

  CLOUDINARY_URL: z.string().default(''),
  UPLOAD_MAX_MB: z.coerce.number().positive().default(5),

  /** Serve Swagger UI at /api/docs and the spec at /api/openapi.json. */
  API_DOCS_ENABLED: bool.default(true),

  APPOINTMENT_CONVERSION_INTERVAL_SECONDS: z.coerce.number().int().min(10).default(300),

  SEED_ADMIN_EMAIL: z.string().email().default('admin@fixtrack.dev'),
  SEED_PASSWORD: z.string().min(8).default('FixTrack@2026'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  console.error(`Invalid environment configuration:\n${lines.join('\n')}\nSee server/.env.example`);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

export const allowedOrigins = [env.CLIENT_URL, ...env.CORS_ORIGINS.split(',')]
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);
