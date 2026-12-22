import { Router, raw, type Request, type Response, type NextFunction } from 'express';
import { authenticate } from '../middleware/auth.js';
import { handleStripeWebhook, paymentConfig } from '../services/payment.service.js';
import { handler } from '../utils/validate.js';

export const paymentRouter = Router();

/** Which checkout the client should render: Stripe Payment Element, demo, or pay-at-counter. */
paymentRouter.get(
  '/config',
  authenticate,
  handler({}, () => paymentConfig()),
);

/**
 * Stripe → FixTrack. Mounted by app.ts ahead of the JSON body parser, because the
 * signature is computed over the exact raw bytes Stripe sent.
 */
export const stripeWebhook = [
  raw({ type: 'application/json', limit: '1mb' }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await handleStripeWebhook(req.body as Buffer, req.header('stripe-signature')));
    } catch (err) {
      next(err);
    }
  },
];
