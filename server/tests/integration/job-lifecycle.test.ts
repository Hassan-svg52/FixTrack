import { io as ioClient, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Estimate, InventoryPart, JobCard, Notification, StatusLog, StockMovement, User } from '../../src/models/index.js';
import { sentMailLog } from '../../src/services/email.service.js';
import { flushNotifications } from '../../src/services/notification.service.js';
import { auth, login, startStack, stopStack, type TestContext } from '../helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let ctx: TestContext;
let admin: string;
let customer: string;
let imran: string;
let luis: string;
let otherCustomer: string;
let jobId: string;
let vehicleId: string;
const sockets: Socket[] = [];

function connect(token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = ioClient(ctx.baseUrl, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

function nextEvent<T = Record<string, unknown>>(s: Socket, event: string, predicate: (p: T) => boolean = () => true, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
    const fn = (p: T) => {
      if (!predicate(p)) return;
      clearTimeout(t);
      s.off(event, fn);
      resolve(p);
    };
    s.on(event, fn);
  });
}

const transition = (token: string, to: string, note = '') => ctx.api.post(`/api/jobs/${jobId}/transition`).set(auth(token)).send({ to, note });
const part = (sku: string) => InventoryPart.findOne({ sku }).lean();

beforeAll(async () => {
  ctx = await startStack();
  [admin, customer, imran, luis, otherCustomer] = await Promise.all([
    login(ctx, 'admin@fixtrack.dev'),
    login(ctx, 'customer@fixtrack.dev'),
    login(ctx, 'imran@fixtrack.dev'),
    login(ctx, 'waqas@fixtrack.dev'),
    login(ctx, 'ali.raza@example.com'),
  ]);
  const v = await ctx.api.post('/api/vehicles').set(auth(customer)).send({ plateNumber: 'JOB-777', make: 'Nissan', model: 'Sunny', year: 2015, mileage: 120000 });
  vehicleId = v.body.vehicle._id;
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await stopStack(ctx);
});

describe('FR-4 job card creation & state machine', () => {
  it('creates a job card with RO number, DVI template and an initial audit entry', async () => {
    const imranId = (await User.findOne({ email: 'imran@fixtrack.dev' }).lean())!._id;
    const res = await ctx.api
      .post('/api/jobs')
      .set(auth(admin))
      .send({ vehicleId, reportedIssues: ['Brakes grinding', 'Timing belt noise'], odometer: 120450, mechanicIds: [String(imranId)], advanceAmount: 5000, advanceMethod: 'cash', priority: 'high' });
    expect(res.status).toBe(201);
    jobId = res.body.job._id;
    expect(res.body.job).toMatchObject({ status: 'received', advanceAmount: 5000 });
    expect(res.body.job.dviChecklist.length).toBeGreaterThan(5);
    expect(await StatusLog.countDocuments({ jobCardId: jobId })).toBe(1);

    const dup = await ctx.api.post('/api/jobs').set(auth(admin)).send({ vehicleId, reportedIssues: ['again'], odometer: 120450 });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('OPEN_JOB_EXISTS');
  });

  it('only admins create job cards; advance requires a method', async () => {
    expect((await ctx.api.post('/api/jobs').set(auth(imran)).send({ vehicleId, reportedIssues: ['x'], odometer: 1 })).status).toBe(403);
    const v = await ctx.api.post('/api/vehicles').set(auth(customer)).send({ plateNumber: 'ADV-1', make: 'Kia', model: 'Rio', year: 2020, mileage: 100 });
    const res = await ctx.api.post('/api/jobs').set(auth(admin)).send({ vehicleId: v.body.vehicle._id, reportedIssues: ['x'], odometer: 100, advanceAmount: 20 });
    expect(res.status).toBe(422);
    expect(res.body.error.fields.advanceMethod).toBeTruthy();
  });

  it('scopes jobs: unassigned mechanics and other customers get 404', async () => {
    expect((await ctx.api.get(`/api/jobs/${jobId}`).set(auth(luis))).status).toBe(404);
    expect((await ctx.api.get(`/api/jobs/${jobId}`).set(auth(otherCustomer))).status).toBe(404);
    expect((await transition(luis, 'diagnosed')).status).toBe(404);
    const mine = await ctx.api.get('/api/jobs').set(auth(customer));
    expect(mine.body.items.every((j: { customerId: { _id: string } }) => j.customerId._id === mine.body.items[0].customerId._id)).toBe(true);
  });

  it('refuses to skip stages, server-side (FR-4.4)', async () => {
    const skip = await transition(imran, 'ready_for_pickup');
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe('INVALID_TRANSITION');
    expect(skip.body.error.message).toMatch(/next allowed: Diagnosed/);
    expect((await transition(admin, 'in_repair')).body.error.code).toBe('INVALID_TRANSITION');
    expect((await transition(customer, 'diagnosed')).status).toBe(403);
  });

  it('pushes status changes to the customer over Socket.io within 2 s (FR-5.1, NFR-1.2)', async () => {
    const cust = await connect(customer);
    const sub = await cust.emitWithAck('job:subscribe', jobId);
    expect(sub).toEqual({ ok: true });

    const intruder = await connect(otherCustomer);
    expect(await intruder.emitWithAck('job:subscribe', jobId)).toMatchObject({ ok: false });

    const started = Date.now();
    const evt = nextEvent<{ _id: string; status: string; fromStatus: string }>(cust, 'job:updated', (p) => p._id === jobId && p.status === 'diagnosed');
    expect((await transition(imran, 'diagnosed', 'Pads worn, timing belt cracked')).status).toBe(200);
    const payload = await evt;
    expect(Date.now() - started).toBeLessThan(2000);
    expect(payload.fromStatus).toBe('received');
  });

  it('rejects unauthenticated socket connections', async () => {
    await expect(connect('bogus')).rejects.toThrow();
  });

  it('records DVI results, notes (internal vs shared) and validated photos (FR-4.5/4.6)', async () => {
    const detail = await ctx.api.get(`/api/jobs/${jobId}`).set(auth(imran));
    const items = detail.body.job.dviChecklist.map((i: { category: string; item: string }, n: number) => ({ category: i.category, item: i.item, result: n === 0 ? 'fail' : 'pass', note: n === 0 ? 'Pads at 2 mm' : '' }));
    const dvi = await ctx.api.put(`/api/jobs/${jobId}/dvi`).set(auth(imran)).send({ items });
    expect(dvi.status).toBe(200);
    expect(dvi.body.dviChecklist[0]).toMatchObject({ result: 'fail', note: 'Pads at 2 mm' });
    expect((await ctx.api.put(`/api/jobs/${jobId}/dvi`).set(auth(imran)).send({ items: [{ category: 'x', item: 'y', result: 'maybe' }] })).status).toBe(422);

    await ctx.api.post(`/api/jobs/${jobId}/notes`).set(auth(imran)).send({ body: 'Internal: supplier ETA 2 days', internal: true }).expect(201);
    await ctx.api.post(`/api/jobs/${jobId}/notes`).set(auth(imran)).send({ body: 'We found worn brake pads.', internal: false }).expect(201);
    const asCustomer = await ctx.api.get(`/api/jobs/${jobId}`).set(auth(customer));
    expect(asCustomer.body.job.notes.map((n: { body: string }) => n.body)).toEqual(['We found worn brake pads.']);

    const fake = await ctx.api.post(`/api/jobs/${jobId}/photos`).set(auth(imran)).attach('photos', Buffer.from('not really an image at all'), { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(422);
    const wrongType = await ctx.api.post(`/api/jobs/${jobId}/photos`).set(auth(imran)).attach('photos', Buffer.from('%PDF-1.4'), { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(wrongType.status).toBe(422);
    const ok = await ctx.api.post(`/api/jobs/${jobId}/photos`).set(auth(imran)).field('caption', 'Worn pad').attach('photos', PNG, { filename: 'pad.png', contentType: 'image/png' });
    expect(ok.status).toBe(201);
    const photoId = ok.body.photos[0]._id;
    const img = await ctx.api.get(new URL(ok.body.photos[0].url).pathname);
    expect(img.status).toBe(200);
    await ctx.api.delete(`/api/jobs/${jobId}/photos/${photoId}`).set(auth(imran)).expect(200);
  });
});

describe('FR-6 estimates & approval gate', () => {
  let estimateId: string;

  it('builds a priced estimate from inventory and blocks manual "Estimate Sent"', async () => {
    const [pads, rotor, belt] = await Promise.all([part('BRK-PAD-FR'), part('BRK-ROT-FR'), part('ENG-TBK-01')]);
    const res = await ctx.api
      .post(`/api/jobs/${jobId}/estimates`)
      .set(auth(imran))
      .send({
        kind: 'primary',
        lineItems: [
          { type: 'labor', description: 'Brake service & timing belt', qty: 3, unitPrice: 2500 },
          { type: 'part', partId: String(pads!._id), qty: 1 },
          { type: 'part', partId: String(rotor!._id), qty: 1 },
          { type: 'part', partId: String(belt!._id), qty: 1 },
        ],
      });
    expect(res.status).toBe(201);
    estimateId = res.body.estimate._id;
    // Rs 7,500 labour + 8,500 + 12,000 + 45,000 parts = 73,000; 16 % tax = 11,680
    expect(res.body.estimate).toMatchObject({ status: 'draft', subtotalLabor: 7500, subtotalParts: 65500, tax: 11680, total: 84680 });
    expect((await transition(admin, 'estimate_sent')).body.error.code).toBe('ESTIMATE_DRIVEN');

    const asCustomer = await ctx.api.get(`/api/jobs/${jobId}/estimates`).set(auth(customer));
    expect(asCustomer.body.estimates).toHaveLength(0); // drafts are hidden from customers
  });

  it('sending notifies the customer and moves the job to Estimate Sent (FR-6.2)', async () => {
    const res = await ctx.api.post(`/api/estimates/${estimateId}/send`).set(auth(admin));
    expect(res.status).toBe(200);
    expect((await JobCard.findById(jobId).lean())!.status).toBe('estimate_sent');
    await flushNotifications();
    expect(sentMailLog.some((m) => m.to === 'customer@fixtrack.dev' && /Estimate for RO-/.test(m.subject))).toBe(true);
    expect(await Notification.exists({ type: 'estimate_ready', link: `/app/jobs/${jobId}` })).toBeTruthy();
  });

  it('rejection keeps work blocked until the admin revises and resubmits (FR-6.3/6.4)', async () => {
    expect((await ctx.api.post(`/api/estimates/${estimateId}/decision`).set(auth(imran)).send({ decision: 'approve' })).status).toBe(403);
    expect((await ctx.api.post(`/api/estimates/${estimateId}/decision`).set(auth(otherCustomer)).send({ decision: 'approve' })).status).toBe(404);
    expect((await ctx.api.post(`/api/estimates/${estimateId}/decision`).set(auth(customer)).send({ decision: 'reject' })).status).toBe(422);

    const rej = await ctx.api.post(`/api/estimates/${estimateId}/decision`).set(auth(customer)).send({ decision: 'reject', note: 'Rotor too expensive' });
    expect(rej.body.estimate.status).toBe('rejected');
    expect((await transition(imran, 'in_repair')).body.error.code).toBe('INVALID_TRANSITION');

    const est = (await Estimate.findById(estimateId).lean())!;
    const lines = est.lineItems.map((l) => (l.type === 'labor' ? { type: 'labor', description: l.description, qty: 2.5, unitPrice: l.unitPrice } : { type: 'part', partId: String(l.partId), qty: l.qty }));
    const revised = await ctx.api.put(`/api/estimates/${estimateId}`).set(auth(admin)).send({ lineItems: lines });
    expect(revised.body.estimate).toMatchObject({ revision: 2, status: 'draft' });
    expect(revised.body.estimate.revisions).toHaveLength(1);
    await ctx.api.post(`/api/estimates/${estimateId}/send`).set(auth(admin)).expect(200);

    const approved = await ctx.api.post(`/api/estimates/${estimateId}/decision`).set(auth(customer)).send({ decision: 'approve' });
    expect(approved.body.estimate.status).toBe('approved');
    const job = (await JobCard.findById(jobId).lean())!;
    expect(job.status).toBe('approved');
    const log = await StatusLog.findOne({ jobCardId: jobId, toStatus: 'approved' }).lean();
    expect(log).toMatchObject({ changedByRole: 'customer', changedByName: 'Ayesha Khan' });
  });

  it('approved estimates cannot be edited', async () => {
    const res = await ctx.api.put(`/api/estimates/${estimateId}`).set(auth(admin)).send({ lineItems: [{ type: 'labor', description: 'x', qty: 1, unitPrice: 1 }] });
    expect(res.status).toBe(409);
  });

  it('moves to In Repair once approved', async () => {
    expect((await transition(imran, 'in_repair')).status).toBe(200);
  });
});

describe('FR-8 transactional stock deduction', () => {
  const lineFor = async (sku: string) => {
    const est = (await Estimate.findOne({ jobCardId: jobId, kind: 'primary' }).lean())!;
    const p = (await part(sku))!;
    return { estId: String(est._id), lineId: String(est.lineItems.find((l) => String(l.partId) === String(p._id))!._id) };
  };

  it('deducts stock atomically and ledgers it; double-use is refused', async () => {
    const before = (await part('BRK-PAD-FR'))!.stockQty;
    const { estId, lineId } = await lineFor('BRK-PAD-FR');
    const res = await ctx.api.post(`/api/estimates/${estId}/lines/${lineId}/use`).set(auth(imran));
    expect(res.status).toBe(200);
    expect((await part('BRK-PAD-FR'))!.stockQty).toBe(before - 1);
    expect(await StockMovement.countDocuments({ jobCardId: jobId, type: 'consume' })).toBe(1);
    expect((await ctx.api.post(`/api/estimates/${estId}/lines/${lineId}/use`).set(auth(imran))).body.error.code).toBe('ALREADY_USED');
  });

  it('raises a low-stock alert (dashboard push + admin notification) when crossing the threshold (FR-8.3)', async () => {
    const adminSocket = await connect(admin);
    const low = nextEvent<{ sku: string }>(adminSocket, 'inventory:low', (p) => p.sku === 'BRK-ROT-FR');
    const { estId, lineId } = await lineFor('BRK-ROT-FR');
    expect((await ctx.api.post(`/api/estimates/${estId}/lines/${lineId}/use`).set(auth(imran))).status).toBe(200);
    expect((await low).sku).toBe('BRK-ROT-FR');
    expect(await Notification.exists({ type: 'low_stock', title: /Brake Disc Rotor/ })).toBeTruthy();
    const summary = await ctx.api.get('/api/inventory/low-stock').set(auth(admin));
    expect(summary.body.items.map((i: { sku: string }) => i.sku)).toContain('BRK-ROT-FR');
  });

  it('refuses zero-stock usage, rolls back the line, and accepts a reorder note (FR-8.4)', async () => {
    const { estId, lineId } = await lineFor('ENG-TBK-01');
    const res = await ctx.api.post(`/api/estimates/${estId}/lines/${lineId}/use`).set(auth(imran));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('OUT_OF_STOCK');
    expect(res.body.error.message).toMatch(/reorder/i);
    const est = (await Estimate.findById(estId).lean())!;
    expect(est.lineItems.find((l) => String(l._id) === lineId)!.used).toBe(false); // transaction rolled back
    expect((await part('ENG-TBK-01'))!.stockQty).toBe(0);

    const partId = String((await part('ENG-TBK-01'))!._id);
    const reorder = await ctx.api.post(`/api/inventory/${partId}/reorder-requests`).set(auth(imran)).send({ qty: 2, note: 'Needed for RO', jobCardId: jobId });
    expect(reorder.status).toBe(201);
    expect(await Notification.exists({ type: 'reorder_request' })).toBeTruthy();
  });

  it('blocks quality check while approved parts are unconfirmed', async () => {
    const res = await transition(imran, 'quality_check');
    expect(res.body.error.code).toBe('PARTS_UNCONFIRMED');
    expect(res.body.error.message).toMatch(/Timing Belt Kit/);
  });

  it('restock resolves the shortage; usage then succeeds', async () => {
    const partId = String((await part('ENG-TBK-01'))!._id);
    expect((await ctx.api.post(`/api/inventory/${partId}/stock`).set(auth(imran)).send({ type: 'restock', qty: 1 })).status).toBe(403);
    const restock = await ctx.api.post(`/api/inventory/${partId}/stock`).set(auth(admin)).send({ type: 'restock', qty: 3, note: 'PO-4411' });
    expect(restock.body.part.stockQty).toBe(3);
    expect(restock.body.part.reorderRequests.every((r: { resolved: boolean }) => r.resolved)).toBe(true);
    const neg = await ctx.api.post(`/api/inventory/${partId}/stock`).set(auth(admin)).send({ type: 'adjust', qty: -10 });
    expect(neg.status).toBe(422);
    const { estId, lineId } = await lineFor('ENG-TBK-01');
    expect((await ctx.api.post(`/api/estimates/${estId}/lines/${lineId}/use`).set(auth(imran))).status).toBe(200);
  });

  it('never oversells under concurrent confirmations', async () => {
    // Fresh job on another vehicle with two lines competing for the last unit.
    const v = await ctx.api.post('/api/vehicles').set(auth(customer)).send({ plateNumber: 'RACE-1', make: 'VW', model: 'Golf', year: 2018, mileage: 1000 });
    const imranId = String((await User.findOne({ email: 'imran@fixtrack.dev' }).lean())!._id);
    const job = (await ctx.api.post('/api/jobs').set(auth(admin)).send({ vehicleId: v.body.vehicle._id, reportedIssues: ['race'], odometer: 1000, mechanicIds: [imranId] })).body.job;
    const wipers = (await part('WPR-SET-24'))!;
    await InventoryPart.updateOne({ _id: wipers._id }, { $set: { stockQty: 1 } });
    await ctx.api.post(`/api/jobs/${job._id}/transition`).set(auth(imran)).send({ to: 'diagnosed' }).expect(200);
    const est = (
      await ctx.api
        .post(`/api/jobs/${job._id}/estimates`)
        .set(auth(imran))
        .send({ lineItems: [{ type: 'part', partId: String(wipers._id), qty: 1 }, { type: 'part', partId: String(wipers._id), qty: 1 }] })
    ).body.estimate;
    await ctx.api.post(`/api/estimates/${est._id}/send`).set(auth(imran)).expect(200);
    await ctx.api.post(`/api/estimates/${est._id}/decision`).set(auth(customer)).send({ decision: 'approve' }).expect(200);
    await ctx.api.post(`/api/jobs/${job._id}/transition`).set(auth(imran)).send({ to: 'in_repair' }).expect(200);

    const [a, b] = await Promise.all(est.lineItems.map((l: { _id: string }) => ctx.api.post(`/api/estimates/${est._id}/lines/${l._id}/use`).set(auth(imran))));
    expect([a!.status, b!.status].sort()).toEqual([200, 409]);
    expect((await part('WPR-SET-24'))!.stockQty).toBe(0);
  });
});

describe('FR-6.5 add-on estimates, completion, invoice & payment', () => {
  let addonId: string;

  it('requires a fresh approval cycle for add-on items only', async () => {
    const coolant = (await part('FLD-COOL-1L'))!;
    const res = await ctx.api
      .post(`/api/jobs/${jobId}/estimates`)
      .set(auth(imran))
      .send({ kind: 'addon', lineItems: [{ type: 'part', partId: String(coolant._id), qty: 2 }, { type: 'labor', description: 'Coolant flush', qty: 0.5, unitPrice: 2500 }], notes: 'Coolant contaminated' });
    expect(res.status).toBe(201);
    addonId = res.body.estimate._id;
    await ctx.api.post(`/api/estimates/${addonId}/send`).set(auth(imran)).expect(200);
    expect((await JobCard.findById(jobId).lean())!.status).toBe('in_repair'); // add-on does not change the stage
    expect((await transition(imran, 'quality_check')).body.error.code).toBe('ADDON_PENDING');

    await ctx.api.post(`/api/estimates/${addonId}/decision`).set(auth(customer)).send({ decision: 'approve' }).expect(200);
    const line = (await Estimate.findById(addonId).lean())!.lineItems.find((l) => l.type === 'part')!;
    await ctx.api.post(`/api/estimates/${addonId}/lines/${line._id}/use`).set(auth(imran)).expect(200);
  });

  it('progresses through QC to Ready for Pickup, crediting the mechanic and emailing the customer', async () => {
    expect((await transition(imran, 'quality_check')).status).toBe(200);
    expect((await transition(imran, 'in_repair', 'Brake pedal still soft')).status).toBe(200); // QC failure → rework
    expect((await transition(imran, 'quality_check')).status).toBe(200);
    expect((await transition(imran, 'ready_for_pickup')).status).toBe(200);
    const job = (await JobCard.findById(jobId).lean())!;
    expect(job.completedByIds.map(String)).toEqual(job.assignedMechanicIds.map(String));
    await flushNotifications();
    expect(sentMailLog.some((m) => m.to === 'customer@fixtrack.dev' && /ready for pickup/i.test(m.subject))).toBe(true);
  });

  it('only admins close; closing generates the invoice atomically with deposit deducted (FR-9.1/9.4)', async () => {
    expect((await transition(imran, 'closed')).status).toBe(403);
    const res = await transition(admin, 'closed', 'Customer collected');
    expect(res.status).toBe(200);
    const detail = await ctx.api.get(`/api/jobs/${jobId}`).set(auth(customer));
    const inv = detail.body.invoice;
    // Primary rev.2: Rs 6,250 labour + 65,500 parts; add-on: 1,250 labour + 3,000 parts
    expect(inv).toMatchObject({ subtotalLabor: 7500, subtotalParts: 68500, subtotal: 76000, taxRate: 16, tax: 12160, total: 88160, advanceDeducted: 5000, amountDue: 83160, balance: 83160, paymentStatus: 'unpaid' });
    expect(inv.lineItems.some((l: { description: string }) => /\(add-on\)/.test(l.description))).toBe(true);
    expect(inv.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(detail.body.statusLog.map((l: { toStatus: string }) => l.toStatus)).toEqual([
      'received', 'diagnosed', 'estimate_sent', 'approved', 'in_repair', 'quality_check', 'in_repair', 'quality_check', 'ready_for_pickup', 'closed',
    ]);
    expect((await transition(admin, 'received')).body.error.code).toBe('INVALID_TRANSITION');
  });

  it('serves the PDF only to its owner (FR-9.3, NFR-2.5)', async () => {
    const { invoice } = (await ctx.api.get(`/api/jobs/${jobId}`).set(auth(admin))).body;
    const pdf = await ctx.api.get(`/api/invoices/${invoice._id}/pdf`).set(auth(customer)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await ctx.api.get(`/api/invoices/${invoice._id}/pdf`).set(auth(otherCustomer))).status).toBe(404);
    const list = await ctx.api.get('/api/invoices').set(auth(customer));
    expect(list.body.items.length).toBeGreaterThan(0);
  });

  it('records partial and final payments with derived status (FR-9.2)', async () => {
    const { invoice } = (await ctx.api.get(`/api/jobs/${jobId}`).set(auth(admin))).body;
    expect((await ctx.api.post(`/api/invoices/${invoice._id}/payments`).set(auth(customer)).send({ amount: 10, method: 'cash' })).status).toBe(403);
    const part1 = await ctx.api.post(`/api/invoices/${invoice._id}/payments`).set(auth(admin)).send({ amount: 30000, method: 'card', reference: 'AUTH-12' });
    expect(part1.body.invoice).toMatchObject({ paymentStatus: 'partially_paid', balance: 53160, paymentMethod: 'card' });
    const over = await ctx.api.post(`/api/invoices/${invoice._id}/payments`).set(auth(admin)).send({ amount: 100000, method: 'cash' });
    expect(over.status).toBe(422);
    expect(over.body.error.fields.amount).toMatch(/exceeds/);
    const rest = await ctx.api.post(`/api/invoices/${invoice._id}/payments`).set(auth(admin)).send({ amount: 53160, method: 'bank_transfer' });
    expect(rest.body.invoice).toMatchObject({ paymentStatus: 'paid', balance: 0 });
    expect(rest.body.invoice.paidAt).toBeTruthy();
  });

  it('keeps every status change in the history and the vehicle service log', async () => {
    const history = await ctx.api.get(`/api/vehicles/${vehicleId}/history`).set(auth(customer));
    const entry = history.body.history[0];
    expect(entry).toMatchObject({ status: 'closed', paymentStatus: 'paid', total: 88160 });
    expect(entry.partsReplaced.map((p: { sku: string }) => p.sku).sort()).toEqual(['BRK-PAD-FR', 'BRK-ROT-FR', 'ENG-TBK-01', 'FLD-COOL-1L']);
  });
});
