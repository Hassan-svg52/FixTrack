import { Router } from 'express';
import { env } from '../config/env.js';
import * as c from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';

export const authRouter = Router();

const emailKey = (req: { ip?: string; body?: { email?: unknown } }) =>
  `${req.ip ?? 'ip'}:${typeof req.body?.email === 'string' ? req.body.email.toLowerCase().slice(0, 120) : ''}`;

const authLimiter = (name: string, key?: typeof emailKey) =>
  rateLimit({ name, max: env.RATE_LIMIT_AUTH_MAX, windowSeconds: env.RATE_LIMIT_AUTH_WINDOW_SECONDS, key });

authRouter.post('/register', authLimiter('register'), c.register);
authRouter.post('/login', authLimiter('login', emailKey), c.login);
authRouter.post('/forgot-password', authLimiter('forgot', emailKey), c.forgotPassword);
authRouter.post('/reset-password', authLimiter('reset'), c.resetPassword);

authRouter.get('/me', authenticate, c.me);
authRouter.patch('/me', authenticate, c.updateProfile);
authRouter.post('/change-password', authenticate, authLimiter('change-password'), c.changePassword);
authRouter.post('/logout', authenticate, c.logout);
