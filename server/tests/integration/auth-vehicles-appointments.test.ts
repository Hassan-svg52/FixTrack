import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getRedis } from '../../src/config/redis.js';
import { errorHandler } from '../../src/middleware/error.js';
import { rateLimit } from '../../src/middleware/rateLimit.js';
import { Appointment, JobCard, StatusLog, Vehicle } from '../../src/models/index.js';
import { convertDueAppointments } from '../../src/services/appointment.service.js';
import { sentMailLog } from '../../src/services/email.service.js';
import { flushNotifications } from '../../src/services/notification.service.js';
import { addDays, toDateKey } from '../../src/utils/dates.js';
import { auth, login, startStack, stopStack, type TestContext } from '../helpers.js';

let ctx: TestContext;
let admin: string;
let customer: string;
let mechanic: string;

beforeAll(async () => {
  ctx = await startStack();
  [admin, customer, mechanic] = await Promise.all([login(ctx, 'admin@fixtrack.dev'), login(ctx, 'customer@fixtrack.dev'), login(ctx, 'imran@fixtrack.dev')]);
});
afterAll(async () => stopStack(ctx));

function nextWorkingDay(offset: number) {
  let d = addDays(new Date(), offset);
  while (d.getDay() === 0) d = addDays(d, 1);
  return toDateKey(d);
}

async function registerCustomer(n: number) {
  const res = await ctx.api.post('/api/auth/register').send({ name: `Test Customer ${n}`, email: `t${n}@example.com`, phone: `+1 555 200 ${1000 + n}`, password: 'Passw0rd!' });
  expect(res.status).toBe(201);
  return res.body.token as string;
}

describe('FR-1 auth & RBAC', () => {
  it('registers a customer and returns a JWT + public profile (no hash)', async () => {
    const res = await ctx.api.post('/api/auth/register').send({ name: 'Nadia Ali', email: 'Nadia@Example.com ', phone: '+44 20 7946 0958', password: 'secure123' });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({ email: 'nadia@example.com', role: 'customer' });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('returns field-level validation errors', async () => {
    const res = await ctx.api.post('/api/auth/register').send({ name: '', email: 'bad', phone: '12', password: 'short' });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'name', 'password', 'phone']);
    expect(res.body.error.fields.phone).toBe('Enter a valid phone number');
  });

  it('rejects duplicate emails with a 409 on the email field', async () => {
    const res = await ctx.api.post('/api/auth/register').send({ name: 'Dup', email: 'customer@fixtrack.dev', phone: '+1 555 000 1111', password: 'secure123' });
    expect(res.status).toBe(409);
    expect(res.body.error.fields.email).toBeTruthy();
  });

  it('gives the same message for unknown email and wrong password', async () => {
    const a = await ctx.api.post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever1' });
    const b = await ctx.api.post('/api/auth/login').send({ email: 'customer@fixtrack.dev', password: 'wrongpass1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('enforces RBAC: customers cannot create mechanics; admins can', async () => {
    const body = { name: 'New Tech', email: 'newtech@fixtrack.dev', phone: '+1 555 999 0000', specialization: 'Hybrids', password: 'Mechanic1' };
    expect((await ctx.api.post('/api/users/mechanics').set(auth(customer)).send(body)).status).toBe(403);
    expect((await ctx.api.post('/api/users/mechanics').set(auth(mechanic)).send(body)).status).toBe(403);
    const ok = await ctx.api.post('/api/users/mechanics').set(auth(admin)).send(body);
    expect(ok.status).toBe(201);
    expect(ok.body.mechanic.role).toBe('mechanic');
    await login(ctx, 'newtech@fixtrack.dev', 'Mechanic1');
  });

  it('rejects requests without a valid token', async () => {
    expect((await ctx.api.get('/api/auth/me')).status).toBe(401);
    expect((await ctx.api.get('/api/auth/me').set(auth('not.a.jwt'))).status).toBe(401);
  });

  it('logout revokes the token server-side (Redis denylist)', async () => {
    const token = await login(ctx, 'zainab.hussain@example.com');
    expect((await ctx.api.get('/api/auth/me').set(auth(token))).status).toBe(200);
    expect((await ctx.api.post('/api/auth/logout').set(auth(token))).status).toBe(200);
    const after = await ctx.api.get('/api/auth/me').set(auth(token));
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('TOKEN_REVOKED');
    expect(await getRedis()!.keys('*deny:*')).not.toHaveLength(0);
  });

  it('forgot/reset password: single-use link, revokes old sessions', async () => {
    const old = await login(ctx, 'hamza.sheikh@example.com');
    const res = await ctx.api.post('/api/auth/forgot-password').send({ email: 'hamza.sheikh@example.com' });
    expect(res.status).toBe(200);
    // Unknown emails get the identical response (no account enumeration).
    const unknown = await ctx.api.post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
    expect(unknown.body.message).toBe(res.body.message);

    const mail = sentMailLog.findLast((m) => m.to === 'hamza.sheikh@example.com')!;
    const token = /token=([a-f0-9]{64})/.exec(mail.text)![1]!;
    expect((await ctx.api.post('/api/auth/reset-password').send({ token, password: 'BrandNew99' })).status).toBe(200);
    expect((await ctx.api.post('/api/auth/reset-password').send({ token, password: 'BrandNew99' })).status).toBe(400);
    expect((await ctx.api.get('/api/auth/me').set(auth(old))).status).toBe(401);
    await login(ctx, 'hamza.sheikh@example.com', 'BrandNew99');
  });

  it('rate-limits with Retry-After once the window is exhausted', async () => {
    const app = express();
    app.post('/x', rateLimit({ name: 'test-limit', max: 3, windowSeconds: 60 }), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await request(app).post('/x')).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    const blocked = await request(app).post('/x');
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('FR-2 vehicles & history', () => {
  let vehicleId: string;

  it('lets a customer add a vehicle and normalises the plate', async () => {
    const res = await ctx.api.post('/api/vehicles').set(auth(customer)).send({ plateNumber: 'abc 1234', make: 'Mazda', model: 'CX-5', year: 2023, mileage: 12000 });
    expect(res.status).toBe(201);
    expect(res.body.vehicle.plateNumber).toBe('ABC 1234');
    vehicleId = res.body.vehicle._id;
  });

  it('rejects a duplicate plate in any format', async () => {
    const res = await ctx.api.post('/api/vehicles').set(auth(customer)).send({ plateNumber: 'ABC-1234', make: 'Mazda', model: 'CX-5', year: 2023, mileage: 12000 });
    expect(res.status).toBe(409);
    expect(res.body.error.fields.plateNumber).toBeTruthy();
  });

  it('isolates customers from each other (NFR-2.5)', async () => {
    const other = await login(ctx, 'ali.raza@example.com');
    expect((await ctx.api.get(`/api/vehicles/${vehicleId}`).set(auth(other))).status).toBe(404);
    expect((await ctx.api.patch(`/api/vehicles/${vehicleId}`).set(auth(other)).send({ mileage: 1 })).status).toBe(404);
    const list = await ctx.api.get('/api/vehicles').set(auth(other));
    expect(list.body.items.every((v: { ownerId: string }) => v.ownerId === list.body.items[0].ownerId)).toBe(true);
    expect(list.body.items.find((v: { _id: string }) => v._id === vehicleId)).toBeUndefined();
  });

  it('prevents odometer rollback by customers', async () => {
    const res = await ctx.api.patch(`/api/vehicles/${vehicleId}`).set(auth(customer)).send({ mileage: 100 });
    expect(res.status).toBe(422);
    expect((await ctx.api.patch(`/api/vehicles/${vehicleId}`).set(auth(customer)).send({ mileage: 12500 })).body.vehicle.mileage).toBe(12500);
  });

  it('looks up a vehicle by plate with full history (FR-2.2/2.3) and caches it', async () => {
    const res = await ctx.api.get('/api/vehicles/lookup/ftx 4821').set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.vehicle.plateNumber).toBe('FTX-4821');
    const dates = res.body.history.map((h: { intakeDate: string }) => +new Date(h.intakeDate));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
    const closed = res.body.history.find((h: { status: string }) => h.status === 'closed');
    expect(closed.partsReplaced.length).toBeGreaterThan(0);
    expect(closed.total).toBeGreaterThan(0);
    const keys = await getRedis()!.keys('*c:vehicle:*history*');
    expect(keys.length).toBeGreaterThan(0);
    expect((await ctx.api.get('/api/vehicles/lookup/ZZZ999').set(auth(admin))).status).toBe(404);
    expect((await ctx.api.get('/api/vehicles/lookup/FTX4821').set(auth(customer))).status).toBe(403);
  });

  it('searches customers by name, phone and plate (FR-2.5)', async () => {
    const byPlate = await ctx.api.get('/api/search').query({ q: 'BRK4471' }).set(auth(admin));
    expect(byPlate.body.vehicles[0].ownerId.name).toBe('Ali Raza');
    expect(byPlate.body.jobs).toEqual([]);
    for (const q of ['RO-000002', 'ro2', '02']) {
      const byRo = await ctx.api.get('/api/search').query({ q }).set(auth(admin));
      expect(byRo.body.jobs.map((j: { roNumber: string }) => j.roNumber)).toEqual(['RO-000002']);
    }
    const byPhone = await ctx.api.get('/api/users/customers').query({ search: '3455503303' }).set(auth(admin));
    expect(byPhone.body.items.map((c: { name: string }) => c.name)).toContain('Zainab Hussain');
    const byName = await ctx.api.get('/api/users/customers').query({ search: 'fatima' }).set(auth(admin));
    expect(byName.body.items[0].vehicleCount).toBe(1);
  });
});

describe('FR-3 appointments', () => {
  let mazdaId: string;
  let categoryId: string;
  const day = nextWorkingDay(7);

  beforeAll(async () => {
    const v = await ctx.api.get('/api/vehicles').query({ search: 'ABC1234' }).set(auth(customer));
    mazdaId = v.body.items[0]._id;
    const cats = await ctx.api.get('/api/service-categories').set(auth(customer));
    categoryId = cats.body.categories[0]._id;
  });

  it('validates date, working day and slot', async () => {
    const past = await ctx.api.post('/api/appointments').set(auth(customer)).send({ vehicleId: mazdaId, serviceCategoryId: categoryId, dateKey: '2020-01-01', slot: '09:00' });
    expect(past.status).toBe(422);
    expect(past.body.error.fields.dateKey).toBeTruthy();
    const badSlot = await ctx.api.post('/api/appointments').set(auth(customer)).send({ vehicleId: mazdaId, serviceCategoryId: categoryId, dateKey: day, slot: '10:30' });
    expect(badSlot.body.error.fields.slot).toBeTruthy();
  });

  it('never overbooks a slot under concurrent requests (FR-3.2)', async () => {
    const tokens = await Promise.all([1, 2, 3, 4, 5].map(registerCustomer));
    const vehicles = await Promise.all(
      tokens.map((t, i) => ctx.api.post('/api/vehicles').set(auth(t)).send({ plateNumber: `CAP-${100 + i}`, make: 'Toyota', model: 'Yaris', year: 2019, mileage: 5000 })),
    );
    const results = await Promise.all(
      tokens.map((t, i) => ctx.api.post('/api/appointments').set(auth(t)).send({ vehicleId: vehicles[i]!.body.vehicle._id, serviceCategoryId: categoryId, dateKey: day, slot: '11:00' })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 409, 409, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('SLOT_FULL');
    const avail = await ctx.api.get('/api/appointments/availability').query({ date: day }).set(auth(customer));
    expect(avail.body.slots.find((s: { slot: string }) => s.slot === '11:00')).toMatchObject({ remaining: 0, available: false });
  });

  let apptId: string;
  it('books, then admin confirms and reschedules (capacity moves)', async () => {
    const res = await ctx.api.post('/api/appointments').set(auth(customer)).send({ vehicleId: mazdaId, serviceCategoryId: categoryId, dateKey: day, slot: '13:00', notes: 'Rattle <b>noise</b>' });
    expect(res.status).toBe(201);
    expect(res.body.appointment.notes).toBe('Rattle noise'); // tags stripped (XSS)
    apptId = res.body.appointment._id;

    const dup = await ctx.api.post('/api/appointments').set(auth(customer)).send({ vehicleId: mazdaId, serviceCategoryId: categoryId, dateKey: day, slot: '15:00' });
    expect(dup.status).toBe(409);

    expect((await ctx.api.patch(`/api/appointments/${apptId}/confirm`).set(auth(customer)).send({})).status).toBe(403);
    const confirmed = await ctx.api.patch(`/api/appointments/${apptId}/confirm`).set(auth(admin)).send({ adminNote: 'See you then' });
    expect(confirmed.body.appointment.status).toBe('confirmed');
    await flushNotifications();
    expect(sentMailLog.some((m) => m.to === 'customer@fixtrack.dev' && /confirmed/i.test(m.subject))).toBe(true);

    const newDay = nextWorkingDay(8);
    const moved = await ctx.api.patch(`/api/appointments/${apptId}/reschedule`).set(auth(admin)).send({ dateKey: newDay, slot: '09:00' });
    expect(moved.status).toBe(200);
    expect(moved.body.appointment).toMatchObject({ dateKey: newDay, slot: '09:00', status: 'confirmed' });
    const oldDay = await ctx.api.get('/api/appointments/availability').query({ date: day }).set(auth(customer));
    expect(oldDay.body.slots.find((s: { slot: string }) => s.slot === '13:00').remaining).toBe(2);
  });

  it('rejects with a reason and frees the slot', async () => {
    const pending = await Appointment.findOne({ status: 'pending' }).lean();
    const noReason = await ctx.api.patch(`/api/appointments/${pending!._id}/reject`).set(auth(admin)).send({ adminNote: '' });
    expect(noReason.status).toBe(422);
    const ok = await ctx.api.patch(`/api/appointments/${pending!._id}/reject`).set(auth(admin)).send({ adminNote: 'Bay closed for maintenance' });
    expect(ok.body.appointment.status).toBe('rejected');
  });

  it('converts a confirmed appointment into a job card exactly once (FR-3.4)', async () => {
    const res = await ctx.api.post(`/api/appointments/${apptId}/convert`).set(auth(admin));
    expect(res.status).toBe(201);
    expect(res.body.job.roNumber).toMatch(/^RO-\d{6}$/);
    expect(res.body.job.status).toBe('received');
    const again = await ctx.api.post(`/api/appointments/${apptId}/convert`).set(auth(admin));
    expect(again.status).toBe(409);
    expect(await StatusLog.countDocuments({ jobCardId: res.body.job._id })).toBe(1);
    const appt = await Appointment.findById(apptId).lean();
    expect(appt).toMatchObject({ status: 'converted' });
    expect(String(appt!.jobCardId)).toBe(res.body.job._id);
  });

  it('auto-converts due confirmed appointments via the scheduler', async () => {
    // CAP-100 has no open job card, so it can be checked in.
    const target = (await Vehicle.findOne({ plateNumber: 'CAP-100' }).lean())!;
    await Appointment.create({
      shopId: target.shopId,
      customerId: target.ownerId,
      vehicleId: target._id,
      serviceCategoryId: categoryId,
      serviceCategoryName: 'Oil & Filter Change',
      dateKey: toDateKey(new Date()),
      slot: '09:00',
      scheduledAt: new Date(),
      status: 'confirmed',
      decidedBy: (await JobCard.findOne().lean())!.createdBy,
    });
    const converted = await convertDueAppointments();
    expect(converted).toBeGreaterThanOrEqual(1);
    expect(await JobCard.exists({ vehicleId: target._id, status: 'received' })).toBeTruthy();
    expect(await convertDueAppointments()).toBe(0);
  });
});
