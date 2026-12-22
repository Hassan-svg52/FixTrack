import { z } from 'zod';
import { PAYMENT_METHODS, PAYMENT_STATUSES } from '../utils/constants.js';
import { isoDate, pagination, text } from './common.js';

export const listInvoicesQuery = pagination.extend({
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  search: z.string().trim().max(40).optional(),
});

export const paymentSchema = z.object({
  amount: z.coerce.number({ error: 'Enter the amount received' }).positive('Enter an amount greater than zero').max(10_000_000),
  method: z.enum(PAYMENT_METHODS, { error: 'Choose a payment method' }),
  reference: text(80).default(''),
  paidAt: isoDate.optional(),
});

/** Online checkout: omit amount to pay the full balance. */
export const checkoutSchema = z.object({
  amount: z.coerce.number({ error: 'Enter the amount to pay' }).positive('Enter an amount greater than zero').max(10_000_000).optional(),
});

export const confirmCheckoutSchema = z.object({
  paymentIntentId: z.string({ error: 'Missing payment reference' }).regex(/^pi_[A-Za-z0-9]+$/, 'Invalid payment reference'),
});
