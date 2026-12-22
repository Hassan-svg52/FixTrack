import path from 'node:path';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { allowedOrigins, env, isProd } from './config/env.js';
import { dbHealth } from './config/db.js';
import { buildOpenApi } from './docs/openapi.js';
import { redisHealth } from './config/redis.js';
import { errorHandler, notFound } from './middleware/error.js';
import { rateLimit } from './middleware/rateLimit.js';
import { requestContext } from './middleware/requestId.js';
import { sanitizeBody } from './middleware/sanitize.js';
import { apiRouter } from './routes/index.js';
import { stripeWebhook } from './routes/payment.routes.js';
import { UPLOAD_DIR } from './services/storage.service.js';

export function createApp() {
  const app = express();

  if (isProd) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(requestContext);
  app.use(
    helmet({
      // Uploaded photos are embedded by the SPA hosted on another origin.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || allowedOrigins.includes(origin.replace(/\/$/, ''))) return cb(null, true);
        cb(null, false);
      },
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'RateLimit-Remaining', 'Retry-After', 'Content-Disposition'],
    }),
  );
  app.use(compression());
  // Needs the raw body for signature verification, so it sits before the JSON parser.
  app.post('/api/payments/stripe/webhook', ...stripeWebhook);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(sanitizeBody);

  app.get('/api/health', (_req, res) => {
    const db = dbHealth();
    const healthy = db.status === 'connected';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      mongo: db,
      redis: redisHealth(),
      time: new Date().toISOString(),
    });
  });

  // Interactive API documentation, generated from the routers and their Zod schemas.
  if (env.API_DOCS_ENABLED) {
    const spec = buildOpenApi();
    app.get('/api/openapi.json', (_req, res) => {
      res.json(spec);
    });
    app.use(
      '/api/docs',
      swaggerUi.serve,
      swaggerUi.setup(spec, {
        customSiteTitle: 'FixTrack API docs',
        swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, docExpansion: 'none', tryItOutEnabled: true },
      }),
    );
  }

  app.use('/uploads', express.static(path.resolve(UPLOAD_DIR), { maxAge: '7d', index: false, dotfiles: 'deny' }));

  app.use(
    '/api',
    rateLimit({ name: 'api', max: env.RATE_LIMIT_API_MAX, windowSeconds: env.RATE_LIMIT_API_WINDOW_SECONDS }),
    apiRouter,
  );

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
