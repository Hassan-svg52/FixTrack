import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { Invoice, Notification, User } from '../../src/models/index.js';
import { flushNotifications } from '../../src/services/notification.service.js';
import { fromMinorUnits, setStripeClient, toMinorUnits } from '../../src/services/payment.service.js';
import { auth, login, startStack, stopStack, type TestContext } from '../helpers.js';

let ctx: TestContext;
let admin: string;
let ayesha: string;
let michael: string;

/** The seed gives Ayesha a partially paid invoice and Michael an unpaid one. */
async function openInvoice(email: string) {
  const user = await User.findOne({ email }).lean();
  const invoice = await Invoice.findOne({ customerId: user!._id, paymentStatus: { $ne: 'paid' } }).lean();
  return { id: String(invoice!._id), balance: invoice!.balance, customerId: String(user!._id), shopId: String(invoice!.shopId), invoice: invoice! };
}

beforeAll(async () => {
  ctx = await startStack();
  [admin, ayesha, michael] = await Promise.all([login(ctx, 'admin@fixtrack.dev'), login(ctx, 'customer@fixtrack.dev'), login(ctx, 'ali.raza@example.com')]);
});

afterAll(async () => {
  setStripeClient(null);
  await stopStack(ctx);
});

describe('minor-unit conversion', () => {
  it('handles two-decimal and zero-decimal currencies', () => {
    expect(toMinorUnits(48.06, 'USD')).toBe(4806);
    expect(toMinorUnits(0.1 + 0.2, 'usd')).toBe(30);
    expect(toMinorUnits(1500, 'JPY')).toBe(1500);
    expect(fromMinorUnits(4806, 'usd')).toBe(48.06);
    expect(fromMinorUnits(1500, 'jpy')).toBe(1500);
  });
});

describe('FR-9.2 online payment — demo mode (no Stripe keys)', () => {
  it('reports demo mode to signed-in users only', async () => {
    expect((await ctx.api.get('/api/payments/config')).status).toBe(401);
    const res = await ctx.api.get('/api/payments/config').set(auth(ayesha));
    expect(res.body).toEqual({ provider: 'demo', publishableKey: null, testMode: true });
  });

  it('lets only the owning customer start a checkout', async () => {
    const inv = await openInvoice('customer@fixtrack.dev');
    expect((await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(michael)).send({})).status).toBe(404);
    expect((await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(admin)).send({})).status).toBe(403);
    const res = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(ayesha)).send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ provider: 'demo', amount: inv.balance, clientSecret: null });
  });

  it('validates the amount against the balance and the online minimum', async () => {
    const inv = await openInvoice('customer@fixtrack.dev');
    const over = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(ayesha)).send({ amount: inv.balance + 1 });
    expect(over.status).toBe(422);
    expect(over.body.error.fields.amount).toMatch(/at most the balance/);
    const tiny = await ctx.api.post(`/api/invoices/${inv.id}/checkout/demo`).set(auth(ayesha)).send({ amount: 0.2 });
    expect(tiny.status).toBe(422);
    expect(tiny.body.error.fields.amount).toMatch(/minimum online payment/);
  });

  it('a partial then a final demo payment settles the invoice and tells both sides', async () => {
    const inv = await openInvoice('customer@fixtrack.dev');
    const part = await ctx.api.post(`/api/invoices/${inv.id}/checkout/demo`).set(auth(ayesha)).send({ amount: 10 });
    expect(part.status).toBe(200);
    expect(part.body.reference).toMatch(/^DEMO-[0-9A-F]{12}$/);
    expect(part.body.invoice).toMatchObject({ paymentStatus: 'partially_paid', balance: Math.round((inv.balance - 10) * 100) / 100 });

    const rest = await ctx.api.post(`/api/invoices/${inv.id}/checkout/demo`).set(auth(ayesha)).send({});
    expect(rest.body.invoice).toMatchObject({ paymentStatus: 'paid', balance: 0 });
    const online = rest.body.invoice.payments.filter((p: { source: string }) => p.source === 'demo');
    expect(online).toHaveLength(2);
    expect(online.every((p: { method: string }) => p.method === 'card')).toBe(true);

    await flushNotifications();
    const adminUser = await User.findOne({ email: 'admin@fixtrack.dev' }).lean();
    expect(await Notification.countDocuments({ userId: adminUser!._id, type: 'payment_received' })).toBe(2);
    expect(await Notification.countDocuments({ userId: inv.customerId, type: 'payment_recorded', title: /Payment confirmed/ })).toBe(2);

    const again = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(ayesha)).send({});
    expect(again.status).toBe(409);
  });

  it('refuses the Stripe confirm step while in demo mode', async () => {
    const inv = await openInvoice('ali.raza@example.com');
    const res = await ctx.api.post(`/api/invoices/${inv.id}/checkout/confirm`).set(auth(michael)).send({ paymentIntentId: 'pi_123' });
    expect(res.status).toBe(400);
  });
});

describe('FR-9.2 online payment — Stripe mode', () => {
  const intents = new Map<string, Stripe.PaymentIntent>();
  let created = 0;
  const fake = {
    paymentIntents: {
      create: async (params: Stripe.PaymentIntentCreateParams) => {
        created += 1;
        const id = `pi_test${created}`;
        const intent = { id, object: 'payment_intent', client_secret: `${id}_secret_abc`, status: 'requires_payment_method', amount: params.amount, amount_received: 0, currency: params.currency, metadata: params.metadata } as unknown as Stripe.PaymentIntent;
        intents.set(id, intent);
        return intent;
      },
      retrieve: async (id: string) => {
        const i = intents.get(id);
        if (!i) throw new Error('No such payment_intent');
        return i;
      },
    },
    webhooks: {
      constructEvent: (raw: Buffer, sig: string) => {
        if (sig !== 'valid-signature') throw new Error('bad signature');
        return JSON.parse(raw.toString('utf8')) as Stripe.Event;
      },
    },
  } as unknown as Stripe;

  const succeed = (id: string) => {
    const i = intents.get(id)!;
    Object.assign(i, { status: 'succeeded', amount_received: i.amount });
    return i;
  };
  const webhook = (body: unknown, signature = 'valid-signature') =>
    ctx.api.post('/api/payments/stripe/webhook').set('stripe-signature', signature).set('Content-Type', 'application/json').send(JSON.stringify(body));

  beforeAll(() => {
    env.STRIPE_SECRET_KEY = 'sk_test_fake';
    env.STRIPE_PUBLISHABLE_KEY = 'pk_test_fake';
    env.STRIPE_WEBHOOK_SECRET = 'whsec_fake';
    setStripeClient(fake);
  });
  afterAll(() => {
    env.STRIPE_SECRET_KEY = '';
    env.STRIPE_PUBLISHABLE_KEY = '';
    env.STRIPE_WEBHOOK_SECRET = '';
  });

  it('exposes the publishable key and turns demo payments off', async () => {
    const cfg = await ctx.api.get('/api/payments/config').set(auth(michael));
    expect(cfg.body).toEqual({ provider: 'stripe', publishableKey: 'pk_test_fake', testMode: true });
    const inv = await openInvoice('ali.raza@example.com');
    expect((await ctx.api.post(`/api/invoices/${inv.id}/checkout/demo`).set(auth(michael)).send({})).status).toBe(403);
  });

  it('creates a PaymentIntent in minor units, tagged with the invoice', async () => {
    const inv = await openInvoice('ali.raza@example.com');
    const res = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(michael)).send({ amount: 50 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ provider: 'stripe', amount: 50, clientSecret: expect.stringMatching(/^pi_test\d+_secret_/) });
    const intent = intents.get(res.body.paymentIntentId)!;
    expect(intent.amount).toBe(5000);
    expect(intent.metadata).toMatchObject({ invoiceId: inv.id, customerId: inv.customerId });
  });

  it('does not mark anything paid until Stripe says the intent succeeded', async () => {
    const inv = await openInvoice('ali.raza@example.com');
    const start = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(michael)).send({ amount: 20 });
    const pending = await ctx.api.post(`/api/invoices/${inv.id}/checkout/confirm`).set(auth(michael)).send({ paymentIntentId: start.body.paymentIntentId });
    expect(pending.body.status).toBe('requires_payment_method');
    expect(pending.body.invoice.balance).toBe(inv.balance);
  });

  it('applies a succeeded intent exactly once, whether confirm or webhook arrives first', async () => {
    const inv = await openInvoice('ali.raza@example.com');
    const start = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(michael)).send({ amount: 30 });
    const intent = succeed(start.body.paymentIntentId);

    const hook = await webhook({ type: 'payment_intent.succeeded', data: { object: intent } });
    expect(hook.status).toBe(200);
    const confirm = await ctx.api.post(`/api/invoices/${inv.id}/checkout/confirm`).set(auth(michael)).send({ paymentIntentId: intent.id });
    expect(confirm.body.status).toBe('succeeded');
    await webhook({ type: 'payment_intent.succeeded', data: { object: intent } });

    const after = await Invoice.findById(inv.id).lean();
    expect(after!.payments.filter((p) => p.reference === intent.id)).toHaveLength(1);
    expect(after!.balance).toBe(Math.round((inv.balance - 30) * 100) / 100);
    expect(after!.payments.at(-1)).toMatchObject({ source: 'stripe', method: 'card' });
  });

  it('refuses intents from another invoice or customer, and unsigned webhooks', async () => {
    const mine = await openInvoice('ali.raza@example.com');
    const start = await ctx.api.post(`/api/invoices/${mine.id}/checkout`).set(auth(michael)).send({ amount: 5 });
    const ayeshaInvoice = await Invoice.findOne({ customerId: (await User.findOne({ email: 'customer@fixtrack.dev' }))!._id }).lean();
    expect((await ctx.api.post(`/api/invoices/${ayeshaInvoice!._id}/checkout/confirm`).set(auth(ayesha)).send({ paymentIntentId: start.body.paymentIntentId })).status).toBe(400);
    expect((await ctx.api.post(`/api/invoices/${mine.id}/checkout/confirm`).set(auth(michael)).send({ paymentIntentId: 'not-an-intent' })).status).toBe(422);
    expect((await webhook({ type: 'payment_intent.succeeded' }, 'forged')).status).toBe(400);
  });

  it('flags a charge that arrives after the invoice was settled at the counter, instead of double-charging the record', async () => {
    const inv = await openInvoice('ali.raza@example.com');
    const start = await ctx.api.post(`/api/invoices/${inv.id}/checkout`).set(auth(michael)).send({});
    const fresh = await Invoice.findById(inv.id).lean();
    await ctx.api.post(`/api/invoices/${inv.id}/payments`).set(auth(admin)).send({ amount: fresh!.balance, method: 'cash' });

    const intent = succeed(start.body.paymentIntentId);
    expect((await webhook({ type: 'payment_intent.succeeded', data: { object: intent } })).status).toBe(200);
    await flushNotifications();
    const after = await Invoice.findById(inv.id).lean();
    expect(after!.paymentStatus).toBe('paid');
    expect(after!.payments.some((p) => p.reference === intent.id)).toBe(false);
    expect(await Notification.countDocuments({ type: 'payment_received', title: 'Online payment needs attention' })).toBeGreaterThan(0);
  });
});
