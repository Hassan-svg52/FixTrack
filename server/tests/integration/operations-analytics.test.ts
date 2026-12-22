import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRedis } from '../../src/config/redis.js';
import { Invoice, JobCard, Notification, User } from '../../src/models/index.js';
import { flushNotifications } from '../../src/services/notification.service.js';
import { auth, login, startStack, stopStack, type TestContext } from '../helpers.js';

let ctx: TestContext;
let admin: string;
let customer: string;
let luis: string;
let ken: string;

beforeAll(async () => {
  ctx = await startStack();
  [admin, customer, luis, ken] = await Promise.all([login(ctx, 'admin@fixtrack.dev'), login(ctx, 'customer@fixtrack.dev'), login(ctx, 'waqas@fixtrack.dev'), login(ctx, 'kamran@fixtrack.dev')]);
});
afterAll(async () => stopStack(ctx));

describe('FR-7 mechanic assignment & workload', () => {
  it('shows each mechanic with their open-job count (FR-7.3)', async () => {
    const res = await ctx.api.get('/api/users/mechanics').set(auth(admin));
    expect(res.status).toBe(200);
    const luisRow = res.body.mechanics.find((m: { name: string }) => m.name === 'Waqas Butt');
    const expected = await JobCard.countDocuments({ assignedMechanicIds: luisRow._id, status: { $nin: ['closed', 'cancelled'] } });
    expect(luisRow.openJobs).toBe(expected);
    expect(luisRow.completedLast30Days).toBeGreaterThan(0);
  });

  it("lists only a mechanic's own open jobs, ordered by priority then intake (FR-7.2)", async () => {
    const res = await ctx.api.get('/api/jobs').query({ scope: 'open' }).set(auth(luis));
    const luisId = String((await User.findOne({ email: 'waqas@fixtrack.dev' }).lean())!._id);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((j: { assignedMechanicIds: { _id: string }[] }) => j.assignedMechanicIds.some((m) => m._id === luisId))).toBe(true);
    const rank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
    const keys = res.body.items.map((j: { priority: string; intakeDate: string }) => [rank[j.priority], +new Date(j.intakeDate)]);
    const sorted = [...keys].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    expect(keys).toEqual(sorted);
  });

  it('reassigns mechanics, notifies the new one, and refreshes cached workload', async () => {
    await ctx.api.get('/api/users/mechanics').set(auth(admin)); // warm the cache
    const job = (await JobCard.findOne({ status: 'received' }).lean())!;
    const kenId = String((await User.findOne({ email: 'kamran@fixtrack.dev' }).lean())!._id);
    const before = (await ctx.api.get('/api/users/mechanics').set(auth(admin))).body.mechanics.find((m: { _id: string }) => m._id === kenId).openJobs;
    const res = await ctx.api.put(`/api/jobs/${job._id}/mechanics`).set(auth(admin)).send({ mechanicIds: [kenId] });
    expect(res.status).toBe(200);
    const after = (await ctx.api.get('/api/users/mechanics').set(auth(admin))).body.mechanics.find((m: { _id: string }) => m._id === kenId).openJobs;
    expect(after).toBe(before + 1);
    expect(await Notification.exists({ userId: kenId, type: 'job_assigned' })).toBeTruthy();
    expect((await ctx.api.get(`/api/jobs/${job._id}`).set(auth(ken))).status).toBe(200);
    expect((await ctx.api.put(`/api/jobs/${job._id}/mechanics`).set(auth(ken)).send({ mechanicIds: [] })).status).toBe(403);
  });

  it('deactivating a mechanic revokes their sessions immediately', async () => {
    const tech = await ctx.api.post('/api/users/mechanics').set(auth(admin)).send({ name: 'Temp Tech', email: 'temp@fixtrack.dev', phone: '+1 555 333 4444', password: 'TempTech1' });
    const token = await login(ctx, 'temp@fixtrack.dev', 'TempTech1');
    await ctx.api.patch(`/api/users/mechanics/${tech.body.mechanic._id}`).set(auth(admin)).send({ isActive: false }).expect(200);
    expect((await ctx.api.get('/api/auth/me').set(auth(token))).status).toBe(401);
    expect((await ctx.api.post('/api/auth/login').send({ email: 'temp@fixtrack.dev', password: 'TempTech1' })).status).toBe(403);
  });

  it('reports jobs completed per mechanic per week (FR-7.4)', async () => {
    const res = await ctx.api.get('/api/analytics/mechanics').query({ granularity: 'week', from: new Date(Date.now() - 120 * 86_400_000).toISOString() }).set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.mechanics.length).toBeGreaterThan(0);
    const total = res.body.mechanics.reduce((s: number, m: { total: number }) => s + m.total, 0);
    const credited = await JobCard.aggregate([{ $match: { completedAt: { $exists: true } } }, { $unwind: '$completedByIds' }, { $count: 'n' }]);
    expect(total).toBe(credited[0].n);
  });
});

describe('FR-8 inventory management & reports', () => {
  it('creates parts with validation, prevents duplicate SKUs, hides cost from mechanics', async () => {
    const bad = await ctx.api.post('/api/inventory').set(auth(admin)).send({ name: '', sku: '!', category: '', unitPrice: -1, stockQty: -2, reorderThreshold: 1 });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['name', 'sku', 'category', 'unitPrice', 'stockQty']));
    const ok = await ctx.api.post('/api/inventory').set(auth(admin)).send({ name: 'Cabin Filter HEPA', sku: 'flt-cab-hepa', category: 'Filters', unitPrice: 31, costPrice: 18, stockQty: 3, reorderThreshold: 4 });
    expect(ok.status).toBe(201);
    expect(ok.body.part.sku).toBe('FLT-CAB-HEPA');
    expect((await ctx.api.post('/api/inventory').set(auth(admin)).send({ name: 'Dup', sku: 'FLT-CAB-HEPA', category: 'Filters', unitPrice: 1, stockQty: 1, reorderThreshold: 1 })).status).toBe(409);
    // Opening stock is already below threshold → admin alerted.
    expect(await Notification.exists({ type: 'low_stock', title: /Cabin Filter HEPA/ })).toBeTruthy();

    const asMechanic = await ctx.api.get('/api/inventory').query({ search: 'HEPA' }).set(auth(luis));
    expect(asMechanic.body.items[0].costPrice).toBeUndefined();
    expect((await ctx.api.post('/api/inventory').set(auth(luis)).send({})).status).toBe(403);
  });

  it('filters low stock and reports most-used parts over a range (FR-8.3/8.5)', async () => {
    const low = await ctx.api.get('/api/inventory').query({ lowStock: 'true', limit: 100 }).set(auth(admin));
    expect(low.body.items.every((p: { stockQty: number; reorderThreshold: number }) => p.stockQty <= p.reorderThreshold)).toBe(true);
    const top = await ctx.api.get('/api/inventory/reports/top-used').query({ from: new Date(Date.now() - 100 * 86_400_000).toISOString(), limit: 5 }).set(auth(admin));
    expect(top.status).toBe(200);
    expect(top.body.items[0]).toMatchObject({ sku: 'IGN-PLG-IR', qty: 8, jobs: 2 }); // 4 plugs × 2 seeded jobs
    const qtys = top.body.items.map((i: { qty: number }) => i.qty);
    expect(qtys).toEqual([...qtys].sort((a, b) => b - a));
    const badRange = await ctx.api.get('/api/inventory/reports/top-used').query({ from: '2026-05-01', to: '2026-01-01' }).set(auth(admin));
    expect(badRange.status).toBe(422);
  });
});

describe('FR-10 notifications', () => {
  it('lists, counts and marks in-app notifications per user', async () => {
    const list = await ctx.api.get('/api/notifications').set(auth(customer));
    expect(list.status).toBe(200);
    expect(list.body.unread).toBeGreaterThan(0);
    expect(list.body.items.every((n: { userId: string }) => n.userId === list.body.items[0].userId)).toBe(true);
    const one = list.body.items[0]._id;
    const r1 = await ctx.api.post('/api/notifications/read').set(auth(customer)).send({ ids: [one] });
    expect(r1.body.unread).toBe(list.body.unread - 1);
    const r2 = await ctx.api.post('/api/notifications/read').set(auth(customer)).send({ all: true });
    expect(r2.body.unread).toBe(0);
    // Marking someone else's notification is a no-op.
    const adminList = await ctx.api.get('/api/notifications').set(auth(admin));
    await ctx.api.post('/api/notifications/read').set(auth(customer)).send({ ids: [adminList.body.items[0]._id] });
    expect((await Notification.findById(adminList.body.items[0]._id).lean())!.read).toBe(false);
  });

  it('records email delivery status and skips SMS when no gateway is configured', async () => {
    await flushNotifications();
    const n = await Notification.findOne({ type: 'appointment_confirmed' }).lean();
    if (n) expect(n.channels?.sms).toBe('skipped');
    const sample = await Notification.findOne({ 'channels.email': 'sent' }).lean();
    expect(sample).toBeTruthy();
  });
});

describe('FR-11 feedback', () => {
  it('only lets the owner rate a closed job, once', async () => {
    const michael = (await User.findOne({ email: 'ali.raza@example.com' }).lean())!;
    const michaelToken = await login(ctx, 'ali.raza@example.com');
    const open = (await JobCard.findOne({ customerId: michael._id, status: { $ne: 'closed' } }).lean())!;
    expect((await ctx.api.post('/api/feedback').set(auth(michaelToken)).send({ jobCardId: String(open._id), rating: 5 })).body.error.code).toBe('NOT_CLOSED');

    // Seed: Michael's most recent closed job (oil change, 6 days ago) is not rated yet.
    const unrated = (await JobCard.findOne({ customerId: michael._id, status: 'closed' }).sort({ closedAt: -1 }).lean())!;
    expect((await ctx.api.post('/api/feedback').set(auth(customer)).send({ jobCardId: String(unrated._id), rating: 1 })).status).toBe(404);
    expect((await ctx.api.post('/api/feedback').set(auth(michaelToken)).send({ jobCardId: String(unrated._id), rating: 9 })).status).toBe(422);

    const res = await ctx.api.post('/api/feedback').set(auth(michaelToken)).send({ jobCardId: String(unrated._id), rating: 4, comment: 'Great <script>alert(1)</script>work' });
    expect(res.status).toBe(201);
    expect(res.body.feedback.comment).toBe('Great alert(1)work');
    expect((await ctx.api.post('/api/feedback').set(auth(michaelToken)).send({ jobCardId: String(unrated._id), rating: 4 })).body.error.code).toBe('DUPLICATE');
    expect(await Notification.exists({ type: 'feedback_received' })).toBeTruthy();
  });

  it('shows average rating, distribution and recent comments to admins (FR-11.2)', async () => {
    const res = await ctx.api.get('/api/analytics/feedback').set(auth(admin));
    expect(res.body.count).toBeGreaterThanOrEqual(7);
    expect(res.body.average).toBeGreaterThan(3);
    expect(res.body.distribution).toHaveLength(5);
    expect(res.body.recent[0].customerId.name).toBeTruthy();
    expect((await ctx.api.get('/api/analytics/feedback').set(auth(customer))).status).toBe(403);
  });
});

describe('FR-12 analytics (aggregations + Redis cache with invalidation)', () => {
  const range = { from: new Date(Date.now() - 120 * 86_400_000).toISOString(), to: new Date().toISOString() };

  it('computes revenue from paid invoices only, bucketed by period (FR-12.1)', async () => {
    const res = await ctx.api.get('/api/analytics/revenue').query({ ...range, granularity: 'month' }).set(auth(admin));
    expect(res.status).toBe(200);
    const paid = await Invoice.aggregate([{ $match: { paymentStatus: 'paid' } }, { $group: { _id: null, t: { $sum: '$total' } } }]);
    expect(res.body.total).toBeCloseTo(paid[0].t, 2);
    expect(res.body.series.reduce((s: number, p: { revenue: number }) => s + p.revenue, 0)).toBeCloseTo(res.body.total, 2);
    expect(res.body.outstanding).toBeGreaterThan(0);
    const weekly = await ctx.api.get('/api/analytics/revenue').query({ ...range, granularity: 'week' }).set(auth(admin));
    expect(weekly.body.series.length).toBeGreaterThanOrEqual(res.body.series.length);
  });

  it('returns every bucket in range, zero-filled, so charts keep a true time axis', async () => {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - 29);
    const res = await ctx.api.get('/api/analytics/revenue').query({ from: from.toISOString(), to: to.toISOString(), granularity: 'day' }).set(auth(admin));
    expect(res.status).toBe(200);
    const series = res.body.series as { period: string; revenue: number }[];
    expect(series.length).toBe(30);
    const times = series.map((p) => +new Date(p.period));
    expect(times.every((t, i) => i === 0 || t > times[i - 1]!)).toBe(true);
    expect(series.some((p) => p.revenue === 0)).toBe(true);
    expect(series.reduce((s, p) => s + p.revenue, 0)).toBeCloseTo(res.body.total, 2);
  });

  it('returns a live status snapshot (FR-12.2) and reflects transitions immediately', async () => {
    const before = (await ctx.api.get('/api/analytics/status').set(auth(admin))).body;
    expect(before.counts).toMatchObject({ received: 1, diagnosed: 1, estimate_sent: 1, approved: 1, in_repair: 1, quality_check: 1, ready_for_pickup: 1 });
    const job = (await JobCard.findOne({ status: 'ready_for_pickup' }).lean())!;
    await ctx.api.post(`/api/jobs/${job._id}/transition`).set(auth(admin)).send({ to: 'closed' }).expect(200);
    const after = (await ctx.api.get('/api/analytics/status').set(auth(admin))).body;
    expect(after.counts.ready_for_pickup).toBe(0);
    expect(after.closedToday).toBe(before.closedToday + 1);
  });

  it('invalidates cached revenue after a payment', async () => {
    const q = { ...range, granularity: 'day' };
    const first = (await ctx.api.get('/api/analytics/revenue').query(q).set(auth(admin))).body.total;
    expect((await getRedis()!.keys('*c:analytics:*revenue*')).length).toBeGreaterThan(0);
    const unpaid = (await Invoice.findOne({ paymentStatus: 'unpaid' }).lean())!;
    await ctx.api.post(`/api/invoices/${unpaid._id}/payments`).set(auth(admin)).send({ amount: unpaid.balance, method: 'cash' }).expect(200);
    const second = (await ctx.api.get('/api/analytics/revenue').query(q).set(auth(admin))).body.total;
    expect(second).toBeCloseTo(first + unpaid.total, 2);
  });

  it('ranks top services and computes turnaround (FR-12.3/12.4)', async () => {
    const services = await ctx.api.get('/api/analytics/services').query(range).set(auth(admin));
    const jobs = services.body.items.map((s: { jobs: number }) => s.jobs);
    expect(jobs).toEqual([...jobs].sort((a, b) => b - a));
    const tat = await ctx.api.get('/api/analytics/turnaround').query(range).set(auth(admin));
    expect(tat.body.closedJobs).toBeGreaterThanOrEqual(8);
    expect(tat.body.averageHours).toBeGreaterThan(0);
    expect(tat.body.fastestHours).toBeLessThanOrEqual(tat.body.averageHours);
  });

  it('serves the whole dashboard in one call and is admin-only', async () => {
    const res = await ctx.api.get('/api/analytics/dashboard').query({ ...range, granularity: 'week' }).set(auth(admin));
    expect(Object.keys(res.body).sort()).toEqual(['feedback', 'lowStock', 'revenue', 'snapshot', 'topParts', 'topServices', 'turnaround', 'workload']);
    expect((await ctx.api.get('/api/analytics/dashboard').set(auth(luis))).status).toBe(403);
  });
});

describe('Public & hardening', () => {
  it('exposes garage info publicly without any personal data (NFR 5.7)', async () => {
    const res = await ctx.api.get('/api/public/shop');
    expect(res.status).toBe(200);
    expect(res.body.categories.length).toBe(8);
    expect(JSON.stringify(res.body)).not.toMatch(/@example\.com|customer@|passwordHash/);
  });

  it('strips Mongo operators from bodies (NoSQL injection)', async () => {
    const res = await ctx.api.post('/api/auth/login').send({ email: { $gt: '' }, password: { $ne: null } });
    expect(res.status).toBe(422);
  });

  it('reports health and returns JSON 404s', async () => {
    const health = await ctx.api.get('/api/health');
    expect(health.body).toMatchObject({ status: 'ok', mongo: { status: 'connected', transactions: true }, redis: { status: 'memory-mock' } });
    const missing = await ctx.api.get('/api/nope');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('ROUTE_NOT_FOUND');
    const bad = await ctx.api.post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/Malformed JSON/);
  });

  it('sets security headers', async () => {
    const res = await ctx.api.get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});
