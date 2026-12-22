import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { env, isProd } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Invoice } from '../models/Invoice.js';
import { User } from '../models/User.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { round2 } from '../utils/money.js';
import { applyPayment, formatMoney } from './invoice.service.js';
import { notify } from './notification.service.js';

/**
 * FR-9.2 — online card payments for invoices.
 *
 *  - stripe:   both Stripe keys are set. The browser collects the card with Stripe's Payment Element;
 *              the server creates the PaymentIntent and only marks the invoice paid after Stripe says
 *              the intent succeeded (via the webhook, or by retrieving it when the browser confirms).
 *  - demo:     no keys, outside production (or PAYMENTS_DEMO_MODE=true). The same flow, but the final
 *              step is simulated and no card details are collected — for demos before Stripe is connected.
 *  - disabled: production without keys. Customers are told to pay at the counter.
 */
export type PaymentProvider = 'stripe' | 'demo' | 'disabled';

export function paymentProvider(): PaymentProvider {
  if (env.STRIPE_SECRET_KEY && env.STRIPE_PUBLISHABLE_KEY) return 'stripe';
  const demo = env.PAYMENTS_DEMO_MODE ?? !isProd;
  return demo ? 'demo' : 'disabled';
}

export function paymentConfig() {
  const provider = paymentProvider();
  return {
    provider,
    publishableKey: provider === 'stripe' ? env.STRIPE_PUBLISHABLE_KEY : null,
    /** Test-mode keys: the checkout shows Stripe's test card numbers. */
    testMode: provider === 'demo' || env.STRIPE_SECRET_KEY.startsWith('sk_test_'),
  };
}

let stripeClient: Stripe | null = null;
/** Tests swap in a fake; everything else gets the real SDK, created on first use. */
export function setStripeClient(client: Stripe | null) {
  stripeClient = client;
}
function stripe(): Stripe {
  if (!stripeClient) {
    if (!env.STRIPE_SECRET_KEY) throw AppError.badRequest('Online payments are not configured.');
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY, { appInfo: { name: 'FixTrack' } });
  }
  return stripeClient;
}

// Stripe amounts are integers in the currency's smallest unit; these currencies have no minor unit.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
export const toMinorUnits = (amount: number, currency: string) => (ZERO_DECIMAL.has(currency.toUpperCase()) ? Math.round(amount) : Math.round(round2(amount) * 100));
export const fromMinorUnits = (amount: number, currency: string) => (ZERO_DECIMAL.has(currency.toUpperCase()) ? amount : round2(amount / 100));
/** Stripe refuses charges below about USD 0.50. */
export const MIN_ONLINE_AMOUNT = 0.5;

async function ownInvoice(user: AuthUser, id: string) {
  const invoice = await Invoice.findOne({ _id: id, shopId: user.shopId, customerId: user._id });
  if (!invoice) throw AppError.notFound('Invoice');
  return invoice;
}

function checkAmount(requested: number | undefined, balance: number, currency: string) {
  const amount = round2(requested ?? balance);
  if (amount <= 0) throw AppError.validation({ amount: 'Enter an amount greater than zero' });
  if (amount > balance + 0.001) throw AppError.validation({ amount: `You can pay at most the balance of ${formatMoney(balance, currency)}` });
  if (amount < MIN_ONLINE_AMOUNT && amount < balance) {
    throw AppError.validation({ amount: `The minimum online payment is ${formatMoney(MIN_ONLINE_AMOUNT, currency)}` });
  }
  if (balance < MIN_ONLINE_AMOUNT) throw AppError.badRequest('This balance is too small to pay online. Please settle it at the counter.');
  return amount;
}

/** Step 1 — the customer chooses an amount; the server prepares the payment. */
export async function startCheckout(user: AuthUser, id: string, requested?: number) {
  const provider = paymentProvider();
  if (provider === 'disabled') throw AppError.badRequest('Online payment is not available yet. Please pay at the workshop counter.');
  const invoice = await ownInvoice(user, id);
  if (invoice.paymentStatus === 'paid') throw AppError.conflict('This invoice is already fully paid.', 'ALREADY_PAID');
  const amount = checkAmount(requested, invoice.balance, invoice.currency);

  if (provider === 'demo') return { provider, amount, currency: invoice.currency, clientSecret: null, paymentIntentId: null };

  const customer = await User.findById(user._id).select('email name').lean();
  try {
    const intent = await stripe().paymentIntents.create({
      amount: toMinorUnits(amount, invoice.currency),
      currency: invoice.currency.toLowerCase(),
      automatic_payment_methods: { enabled: true },
      description: `Invoice ${invoice.invoiceNumber}`,
      receipt_email: customer?.email || undefined,
      metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.invoiceNumber, shopId: String(invoice.shopId), customerId: String(user._id) },
    });
    return { provider, amount, currency: invoice.currency, clientSecret: intent.client_secret, paymentIntentId: intent.id };
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error({ err, invoiceId: id }, 'Stripe PaymentIntent creation failed');
    throw AppError.badRequest('The payment provider could not start this payment. Please try again in a moment.');
  }
}

/**
 * Applies a succeeded PaymentIntent to its invoice exactly once. A charge that can no longer be
 * applied (the invoice was settled at the counter in the meantime) is flagged to the admins for a refund.
 */
async function applyIntent(intent: Stripe.PaymentIntent) {
  const { invoiceId, shopId, customerId } = intent.metadata ?? {};
  if (!invoiceId || !shopId || !customerId) {
    logger.warn({ intent: intent.id }, 'Stripe PaymentIntent without FixTrack metadata ignored');
    return null;
  }
  const amount = fromMinorUnits(intent.amount_received || intent.amount, intent.currency);
  try {
    const { invoice } = await applyPayment(shopId, invoiceId, { amount, method: 'card', reference: intent.id, source: 'stripe', actorId: customerId });
    return invoice;
  } catch (err) {
    if (!(err instanceof AppError) || err.status >= 500) throw err;
    logger.error({ err, intent: intent.id, invoiceId }, 'Online payment could not be applied — refund needed');
    const admins = await User.find({ shopId, role: 'admin', isActive: true }).select('_id').lean();
    await notify({
      shopId,
      userIds: admins.map((a) => a._id),
      type: 'payment_received',
      title: 'Online payment needs attention',
      message: `Card payment ${intent.id} (${formatMoney(amount, intent.currency.toUpperCase())}) could not be applied: ${err.message} Refund it from the Stripe dashboard.`,
      link: `/app/invoices/${invoiceId}`,
    });
    return Invoice.findById(invoiceId);
  }
}

/** Step 2 (stripe) — the browser reports a finished payment; the server checks with Stripe itself. */
export async function confirmCheckout(user: AuthUser, id: string, paymentIntentId: string) {
  if (paymentProvider() !== 'stripe') throw AppError.badRequest('Online payments are not configured.');
  await ownInvoice(user, id);
  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe().paymentIntents.retrieve(paymentIntentId);
  } catch (err) {
    logger.warn({ err, paymentIntentId }, 'Stripe PaymentIntent lookup failed');
    throw AppError.badRequest('This payment could not be found.');
  }
  if (intent.metadata?.invoiceId !== id || intent.metadata?.customerId !== String(user._id)) throw AppError.badRequest('This payment does not belong to this invoice.');

  if (intent.status === 'succeeded') await applyIntent(intent);
  const invoice = await ownInvoice(user, id);
  return { status: intent.status, invoice };
}

/** Step 2 (demo) — simulates a successful card payment. Never available once Stripe is configured. */
export async function demoCheckout(user: AuthUser, id: string, requested?: number) {
  if (paymentProvider() !== 'demo') throw AppError.forbidden('Demo payments are turned off.');
  const invoice = await ownInvoice(user, id);
  if (invoice.paymentStatus === 'paid') throw AppError.conflict('This invoice is already fully paid.', 'ALREADY_PAID');
  const amount = checkAmount(requested, invoice.balance, invoice.currency);
  const reference = `DEMO-${randomBytes(6).toString('hex').toUpperCase()}`;
  const { invoice: updated } = await applyPayment(user.shopId, id, { amount, method: 'card', reference, source: 'demo', actorId: user._id });
  return { status: 'succeeded' as const, invoice: updated, reference };
}

/** Stripe → server. Signature-verified; the raw request body is required. */
export async function handleStripeWebhook(rawBody: Buffer, signature: string | undefined) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw AppError.badRequest('Stripe webhook is not configured.');
  if (!signature) throw AppError.badRequest('Missing Stripe signature.');
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    throw AppError.badRequest('Invalid Stripe signature.');
  }
  if (event.type === 'payment_intent.succeeded') await applyIntent(event.data.object);
  return { received: true };
}
