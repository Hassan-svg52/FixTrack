#!/usr/bin/env node
/**
 * Generates the FixTrack Postman collection and environment.
 *
 *   node postman/build-collection.mjs      (or: npm run postman:build)
 *
 * The collection walks one complete repair through the API, the way the
 * garage uses it: register -> vehicle -> booking -> check-in -> diagnosis ->
 * estimate -> approval -> repair -> QC -> close -> invoice -> payment ->
 * feedback. Negative checks (400/401/403/404/409/422) sit next to the step
 * they guard. Every request carries pm.test assertions, and each run uses
 * fresh data (unique email and plate), so it can be repeated.
 *
 * Run it in the Postman app (Runner) or headless with Newman:
 *   npm run test:api     (boots an isolated in-memory API, runs Newman, stops)
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// ---------- helpers ----------
const lines = (fn) => {
  // Function body -> array of script lines (lets the scripts below be real, linted-looking JS).
  const src = fn.toString();
  const body = src.slice(src.indexOf('{') + 1, src.lastIndexOf('}')).split(/\r?\n/); // CRLF checkouts on Windows
  while (body.length && !body[0].trim()) body.shift();
  while (body.length && !body[body.length - 1].trim()) body.pop();
  const indent = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return body.map((l) => l.slice(indent));
};

const tokenVar = { admin: 'adminToken', mechanic: 'mechanicToken', customer: 'customerToken', newCustomer: 'newCustomerToken', otherCustomer: 'customerToken' };

/**
 * @param {string} name
 * @param {string} method
 * @param {string} path   path under /api, may contain {{vars}}
 * @param {{ as?: keyof typeof tokenVar | 'none' | 'raw', token?: string, body?: unknown, rawBody?: string, test?: Function, pre?: Function, description?: string }} o
 */
function request(name, method, path, o = {}) {
  const headers = [];
  if (o.as && o.as !== 'none') headers.push({ key: 'Authorization', value: o.as === 'raw' ? o.token : `Bearer {{${tokenVar[o.as]}}}` });
  let body;
  if (o.body !== undefined || o.rawBody !== undefined) {
    headers.push({ key: 'Content-Type', value: 'application/json' });
    body = { mode: 'raw', raw: o.rawBody ?? JSON.stringify(o.body, null, 2), options: { raw: { language: 'json' } } };
  }
  const [pathOnly, query] = path.split('?');
  const event = [];
  if (o.pre) event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: lines(o.pre) } });
  if (o.test) event.push({ listen: 'test', script: { type: 'text/javascript', exec: lines(o.test) } });
  return {
    name,
    event,
    request: {
      method,
      header: headers,
      ...(body ? { body } : {}),
      url: {
        raw: `{{baseUrl}}/api${path}`,
        host: ['{{baseUrl}}'],
        path: ['api', ...pathOnly.split('/').filter(Boolean)],
        ...(query ? { query: query.split('&').map((kv) => ({ key: kv.split('=')[0], value: kv.split('=').slice(1).join('=') })) } : {}),
      },
      ...(o.description ? { description: o.description } : {}),
    },
  };
}
const folder = (name, description, item) => ({ name, description, item });

// Expect an error envelope with a status and code.
const expectError = (status, code) =>
  new Function(`
    pm.test('status ${status}', () => pm.response.to.have.status(${status}));
    pm.test('error code ${code}', () => pm.expect(pm.response.json().error.code).to.eql('${code}'));
  `);

// ---------- collection ----------
const items = [
  folder('00 Health', 'Liveness and dependency checks.', [
    request('API is healthy (MongoDB + Redis)', 'GET', '/health', {
      as: 'none',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('status ok', () => pm.expect(j.status).to.eql('ok'));
        pm.test('MongoDB connected with transactions', () => {
          pm.expect(j.mongo.status).to.eql('connected');
          pm.expect(j.mongo.transactions).to.eql(true);
        });
        pm.test('Redis reported', () => pm.expect(j.redis.status).to.be.oneOf(['connected', 'memory-mock', 'disabled']));
      },
    }),
  ]),

  folder('01 Auth (FR-1)', 'Sign-in for the three seeded roles, registration and token handling.', [
    request('Login as admin', 'POST', '/auth/login', {
      as: 'none',
      body: { email: '{{adminEmail}}', password: '{{password}}' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('returns a JWT and the admin profile', () => {
          pm.expect(j.token).to.be.a('string').and.match(/^[\w-]+\.[\w-]+\.[\w-]+$/);
          pm.expect(j.user.role).to.eql('admin');
          pm.expect(j.expiresAt).to.be.a('string');
        });
        pm.test('never returns the password hash', () => pm.expect(JSON.stringify(j)).not.to.include('password'));
        pm.test('rate-limit headers present', () => pm.expect(pm.response.headers.has('RateLimit-Limit')).to.be.true);
        pm.collectionVariables.set('adminToken', j.token);
      },
    }),
    request('Login as mechanic', 'POST', '/auth/login', {
      as: 'none',
      body: { email: '{{mechanicEmail}}', password: '{{password}}' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('role is mechanic', () => pm.expect(pm.response.json().user.role).to.eql('mechanic'));
        pm.collectionVariables.set('mechanicToken', pm.response.json().token);
      },
    }),
    request('Login as seeded customer', 'POST', '/auth/login', {
      as: 'none',
      body: { email: '{{customerEmail}}', password: '{{password}}' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('role is customer', () => pm.expect(pm.response.json().user.role).to.eql('customer'));
        pm.collectionVariables.set('customerToken', pm.response.json().token);
      },
    }),
    request('Login with wrong password -> 401', 'POST', '/auth/login', {
      as: 'none',
      body: { email: '{{adminEmail}}', password: 'WrongPassword1' },
      test() {
        pm.test('status 401', () => pm.response.to.have.status(401));
        pm.test('code INVALID_CREDENTIALS', () => pm.expect(pm.response.json().error.code).to.eql('INVALID_CREDENTIALS'));
        pm.collectionVariables.set('badLoginMessage', pm.response.json().error.message);
      },
    }),
    request('Login with unknown email -> same 401 (no account enumeration)', 'POST', '/auth/login', {
      as: 'none',
      body: { email: 'nobody-{{$timestamp}}@example.com', password: 'WrongPassword1' },
      test() {
        pm.test('status 401', () => pm.response.to.have.status(401));
        pm.test('same message as a wrong password', () => pm.expect(pm.response.json().error.message).to.eql(pm.collectionVariables.get('badLoginMessage')));
      },
    }),
    request('Login with invalid email -> 422 field error', 'POST', '/auth/login', {
      as: 'none',
      body: { email: 'not-an-email', password: '' },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        const f = pm.response.json().error.fields;
        pm.test('fields.email and fields.password present', () => pm.expect(f).to.have.keys('email', 'password'));
      },
    }),
    request('Register a new customer -> 201', 'POST', '/auth/register', {
      as: 'none',
      pre() {
        const runId = String(Date.now()).slice(-7);
        pm.collectionVariables.set('runId', runId);
        pm.collectionVariables.set('newEmail', `postman.${runId}@example.com`);
        pm.collectionVariables.set('plate', `PM-${runId}`);
      },
      body: { name: 'Postman <b>Tester</b>', email: '{{newEmail}}', phone: '+92 300 1234567', password: 'Garage2026' },
      test() {
        pm.test('status 201', () => pm.response.to.have.status(201));
        const j = pm.response.json();
        pm.test('creates a customer (never another role)', () => pm.expect(j.user.role).to.eql('customer'));
        pm.test('strips markup from the name (XSS)', () => pm.expect(j.user.name).to.eql('Postman Tester'));
        pm.test('no password hash in the response', () => pm.expect(JSON.stringify(j)).not.to.include('passwordHash'));
        pm.collectionVariables.set('newCustomerToken', j.token);
        pm.collectionVariables.set('newCustomerId', j.user._id);
      },
    }),
    request('Register the same email again -> 409', 'POST', '/auth/register', {
      as: 'none',
      body: { name: 'Duplicate', email: '{{newEmail}}', phone: '+92 300 1234567', password: 'Garage2026' },
      test() {
        pm.test('status 409', () => pm.response.to.have.status(409));
        pm.test('points at the email field', () => pm.expect(pm.response.json().error.fields).to.have.property('email'));
      },
    }),
    request('Register with weak password and bad phone -> 422', 'POST', '/auth/register', {
      as: 'none',
      body: { name: 'Weak', email: 'weak-{{$timestamp}}@example.com', phone: '123', password: 'short' },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('one message per invalid field', () => pm.expect(pm.response.json().error.fields).to.have.all.keys('phone', 'password'));
      },
    }),
    request('Profile without a token -> 401', 'GET', '/auth/me', { as: 'none', test: expectError(401, 'UNAUTHORIZED') }),
    request('Profile with a tampered token -> 401', 'GET', '/auth/me', { as: 'raw', token: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.forged', test: expectError(401, 'TOKEN_INVALID') }),
    request('Profile of the new customer', 'GET', '/auth/me', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('is the registered user', () => pm.expect(pm.response.json().user.email).to.eql(pm.collectionVariables.get('newEmail')));
      },
    }),
    request('Update own phone', 'PATCH', '/auth/me', {
      as: 'newCustomer',
      body: { phone: '+92 321 7654321' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('phone updated', () => pm.expect(pm.response.json().user.phone).to.eql('+92 321 7654321'));
      },
    }),
    request('Forgot password for an unknown email -> same 200', 'POST', '/auth/forgot-password', {
      as: 'none',
      body: { email: 'nobody-{{$timestamp}}@example.com' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('does not reveal whether the account exists', () => pm.expect(pm.response.json().message).to.match(/If an account exists/));
      },
    }),
  ]),

  folder('02 Role-based access (FR-1.3)', 'Authorization runs before validation, so a wrong role gets 403 even with an empty body.', [
    request('Customer opens the admin dashboard -> 403', 'GET', '/analytics/dashboard', { as: 'customer', test: expectError(403, 'FORBIDDEN') }),
    request('Mechanic opens a job card -> 403', 'POST', '/jobs', { as: 'mechanic', body: {}, test: expectError(403, 'FORBIDDEN') }),
    request('Customer lists all customers -> 403', 'GET', '/users/customers', { as: 'customer', test: expectError(403, 'FORBIDDEN') }),
    request('Mechanic lists inventory without cost prices', 'GET', '/inventory', {
      as: 'mechanic',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const items = pm.response.json().items;
        pm.test('has parts', () => pm.expect(items.length).to.be.above(0));
        pm.test('costPrice hidden from mechanics', () => items.forEach((p) => pm.expect(p).not.to.have.property('costPrice')));
      },
    }),
    request('Admin lists mechanics with workload', 'GET', '/users/mechanics', {
      as: 'admin',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const list = pm.response.json().mechanics;
        const email = pm.environment.get('mechanicEmail') || 'imran@fixtrack.dev';
        const m = list.find((x) => x.email === email);
        pm.test('includes the demo mechanic with an open-job count', () => {
          pm.expect(m).to.be.an('object');
          pm.expect(m.openJobs).to.be.a('number');
        });
        pm.collectionVariables.set('mechanicId', m._id);
      },
    }),
  ]),

  folder('03 Vehicles (FR-2)', 'The new customer registers a car; plates are normalised and unique.', [
    request('Add a vehicle -> 201', 'POST', '/vehicles', {
      as: 'newCustomer',
      body: { plateNumber: '{{plate}}', make: 'Toyota', model: 'Corolla', year: 2019, mileage: 64000, color: 'White' },
      test() {
        pm.test('status 201', () => pm.response.to.have.status(201));
        const v = pm.response.json().vehicle;
        pm.test('plate stored in upper case', () => pm.expect(v.plateNumber).to.eql(pm.collectionVariables.get('plate').toUpperCase()));
        pm.test('owned by the new customer', () => pm.expect(String(v.ownerId._id || v.ownerId)).to.eql(pm.collectionVariables.get('newCustomerId')));
        pm.collectionVariables.set('vehicleId', v._id);
      },
    }),
    request('Same plate written differently -> 409', 'POST', '/vehicles', {
      as: 'newCustomer',
      pre() {
        pm.collectionVariables.set('plateVariant', pm.collectionVariables.get('plate').toLowerCase().replace('-', ' '));
      },
      body: { plateNumber: '{{plateVariant}}', make: 'Honda', model: 'Civic', year: 2020, mileage: 100 },
      test() {
        pm.test('status 409', () => pm.response.to.have.status(409));
        pm.test('points at plateNumber', () => pm.expect(pm.response.json().error.fields).to.have.property('plateNumber'));
      },
    }),
    request('Vehicle with impossible year and negative mileage -> 422', 'POST', '/vehicles', {
      as: 'newCustomer',
      body: { plateNumber: 'BAD-{{$randomInt}}', make: 'Kia', model: 'Rio', year: 1800, mileage: -5 },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('year and mileage flagged', () => pm.expect(pm.response.json().error.fields).to.include.keys('year', 'mileage'));
      },
    }),
    request('List own vehicles', 'GET', '/vehicles', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('paginated list shape', () => pm.expect(j).to.include.keys('items', 'total', 'page', 'limit'));
        pm.test('only their one vehicle', () => {
          pm.expect(j.total).to.eql(1);
          pm.expect(j.items[0]._id).to.eql(pm.collectionVariables.get('vehicleId'));
        });
      },
    }),
    request("Another customer reads this vehicle -> 404 (row-level isolation)", 'GET', '/vehicles/{{vehicleId}}', { as: 'otherCustomer', test: expectError(404, 'NOT_FOUND') }),
    request('Admin looks up the plate with history (FR-2.2)', 'GET', '/vehicles/lookup/{{plate}}', {
      as: 'admin',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('finds the vehicle', () => pm.expect(j.vehicle._id).to.eql(pm.collectionVariables.get('vehicleId')));
        pm.test('history is a list (empty for a new car)', () => pm.expect(j.history).to.be.an('array'));
      },
    }),
    request('Malformed id -> 422', 'GET', '/vehicles/not-an-id', {
      as: 'admin',
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('fields.id', () => pm.expect(pm.response.json().error.fields).to.have.property('id'));
      },
    }),
  ]),

  folder('04 Appointments (FR-3)', 'Book the next working day, confirm, then check in to create a job card.', [
    request('Public garage profile (no token)', 'GET', '/public/shop', {
      as: 'none',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('has services, slots and working days', () => {
          pm.expect(j.categories.length).to.be.above(0);
          pm.expect(j.shop.slots.length).to.be.above(0);
        });
        pm.test('no personal data', () => pm.expect(JSON.stringify(j)).not.to.match(/passwordHash|customerId/));
        // Pick a working day at least two days ahead.
        const d = new Date();
        d.setDate(d.getDate() + 2);
        while (!j.shop.workingDays.includes(d.getDay())) d.setDate(d.getDate() + 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        pm.collectionVariables.set('bookingDate', key);
        pm.collectionVariables.set('serviceCategoryId', j.categories[0]._id);
      },
    }),
    request('Slot availability for that day', 'GET', '/appointments/availability?date={{bookingDate}}', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const free = pm.response.json().slots.find((s) => s.available);
        pm.test('at least one slot is free', () => pm.expect(free).to.be.an('object'));
        pm.collectionVariables.set('bookingSlot', free.slot);
      },
    }),
    request('Book a date in the past -> 422', 'POST', '/appointments', {
      as: 'newCustomer',
      body: { vehicleId: '{{vehicleId}}', serviceCategoryId: '{{serviceCategoryId}}', dateKey: '2020-01-06', slot: '{{bookingSlot}}' },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('fields.dateKey', () => pm.expect(pm.response.json().error.fields).to.have.property('dateKey'));
      },
    }),
    request('Book an appointment -> 201', 'POST', '/appointments', {
      as: 'newCustomer',
      body: { vehicleId: '{{vehicleId}}', serviceCategoryId: '{{serviceCategoryId}}', dateKey: '{{bookingDate}}', slot: '{{bookingSlot}}', notes: 'Squeal when braking' },
      test() {
        pm.test('status 201', () => pm.response.to.have.status(201));
        const a = pm.response.json().appointment;
        pm.test('pending until the garage confirms', () => pm.expect(a.status).to.eql('pending'));
        pm.collectionVariables.set('appointmentId', a._id);
      },
    }),
    request('Book again for the same vehicle -> 409', 'POST', '/appointments', {
      as: 'newCustomer',
      body: { vehicleId: '{{vehicleId}}', serviceCategoryId: '{{serviceCategoryId}}', dateKey: '{{bookingDate}}', slot: '{{bookingSlot}}' },
      test() {
        pm.test('status 409', () => pm.response.to.have.status(409));
      },
    }),
    request('Customer tries to confirm their own booking -> 403', 'PATCH', '/appointments/{{appointmentId}}/confirm', { as: 'newCustomer', body: {}, test: expectError(403, 'FORBIDDEN') }),
    request('Admin confirms the booking', 'PATCH', '/appointments/{{appointmentId}}/confirm', {
      as: 'admin',
      body: { adminNote: 'See you then' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('confirmed', () => pm.expect(pm.response.json().appointment.status).to.eql('confirmed'));
      },
    }),
    request('Admin checks the car in -> job card (FR-3.4)', 'POST', '/appointments/{{appointmentId}}/convert', {
      as: 'admin',
      test() {
        pm.test('status 201', () => pm.response.to.have.status(201));
        const job = pm.response.json().job;
        pm.test('RO number issued', () => pm.expect(job.roNumber).to.match(/^RO-\d{6}$/));
        pm.test('starts at Received', () => pm.expect(job.status).to.eql('received'));
        pm.collectionVariables.set('jobId', job._id);
      },
    }),
    request('Check in the same booking twice -> 409', 'POST', '/appointments/{{appointmentId}}/convert', { as: 'admin', test: (() => { pm.test('status 409', () => pm.response.to.have.status(409)); }) }),
  ]),

  folder('05 Job card workflow (FR-4, FR-7)', 'The state machine is enforced on the server: no skipping, no manual estimate states.', [
    request('Admin opens the job card', 'GET', '/jobs/{{jobId}}', {
      as: 'admin',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('received, with a DVI checklist', () => {
          pm.expect(j.job.status).to.eql('received');
          pm.expect(j.job.dviChecklist.length).to.be.above(5);
        });
        pm.test('server lists the allowed next moves', () => pm.expect(j.allowedTransitions).to.include('diagnosed'));
        pm.test('one audit entry so far', () => pm.expect(j.statusLog.length).to.eql(1));
      },
    }),
    request('Skip straight to In Repair -> 409', 'POST', '/jobs/{{jobId}}/transition', { as: 'admin', body: { to: 'in_repair' }, test: expectError(409, 'INVALID_TRANSITION') }),
    request('Unknown status value -> 422', 'POST', '/jobs/{{jobId}}/transition', { as: 'admin', body: { to: 'teleported' }, test: expectError(422, 'VALIDATION_ERROR') }),
    request('Assign the mechanic (FR-7.1)', 'PUT', '/jobs/{{jobId}}/mechanics', {
      as: 'admin',
      body: { mechanicIds: ['{{mechanicId}}'] },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
      },
    }),
    request('Customer tries to move their own job -> 403', 'POST', '/jobs/{{jobId}}/transition', { as: 'newCustomer', body: { to: 'diagnosed' }, test: expectError(403, 'FORBIDDEN') }),
    request('Mechanic records the diagnosis', 'POST', '/jobs/{{jobId}}/transition', {
      as: 'mechanic',
      body: { to: 'diagnosed', note: 'Front pads at 2 mm' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('now Diagnosed', () => pm.expect(pm.response.json().job.status).to.eql('diagnosed'));
      },
    }),
    request('Admin sets Estimate Sent by hand -> 409', 'POST', '/jobs/{{jobId}}/transition', { as: 'admin', body: { to: 'estimate_sent' }, test: expectError(409, 'ESTIMATE_DRIVEN') }),
    request('Customer tracks their job (FR-5.3)', 'GET', '/jobs/{{jobId}}', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('sees Diagnosed', () => pm.expect(j.job.status).to.eql('diagnosed'));
        pm.test('cannot move it', () => pm.expect(j.allowedTransitions).to.eql([]));
      },
    }),
    request("Another customer reads this job -> 404", 'GET', '/jobs/{{jobId}}', { as: 'otherCustomer', test: expectError(404, 'NOT_FOUND') }),
  ]),

  folder('06 Estimates & approval (FR-6)', 'Priced estimate, sent to the customer, approved by them.', [
    request('Labour line without a rate -> 422', 'POST', '/jobs/{{jobId}}/estimates', {
      as: 'mechanic',
      body: { lineItems: [{ type: 'labor', description: 'Brake service', qty: 2 }] },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('points at the exact line field', () => pm.expect(pm.response.json().error.fields).to.have.property('lineItems.0.unitPrice'));
      },
    }),
    request('Mechanic drafts the estimate -> 201', 'POST', '/jobs/{{jobId}}/estimates', {
      as: 'mechanic',
      body: { kind: 'primary', lineItems: [{ type: 'labor', description: 'Replace front brake pads', qty: 1.5, unitPrice: 40 }, { type: 'labor', description: 'Brake fluid flush', qty: 1, unitPrice: 35 }], notes: 'Pads at 2 mm' },
      test() {
        pm.test('status 201', () => pm.response.to.have.status(201));
        const e = pm.response.json().estimate;
        const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
        pm.test('starts as a draft', () => pm.expect(e.status).to.eql('draft'));
        pm.test('labour subtotal = 1.5 x 40 + 35', () => pm.expect(e.subtotalLabor).to.eql(95));
        pm.test('tax = subtotal x tax rate', () => pm.expect(e.tax).to.eql(r2((e.subtotalLabor + e.subtotalParts) * e.taxRate / 100)));
        pm.test('total = subtotal + tax', () => pm.expect(e.total).to.eql(r2(e.subtotalLabor + e.subtotalParts + e.tax)));
        pm.collectionVariables.set('estimateId', e._id);
        pm.collectionVariables.set('estimateTotal', e.total);
      },
    }),
    request('Customer cannot see the draft yet', 'GET', '/jobs/{{jobId}}/estimates', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('drafts are hidden', () => pm.expect(pm.response.json().estimates).to.have.length(0));
      },
    }),
    request('Mechanic sends the estimate (FR-6.2)', 'POST', '/estimates/{{estimateId}}/send', {
      as: 'mechanic',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('marked sent', () => pm.expect(pm.response.json().estimate.status).to.eql('sent'));
      },
    }),
    request('Mechanic approves on the customer’s behalf -> 403', 'POST', '/estimates/{{estimateId}}/decision', { as: 'mechanic', body: { decision: 'approve' }, test: expectError(403, 'FORBIDDEN') }),
    request('Reject without a reason -> 422', 'POST', '/estimates/{{estimateId}}/decision', {
      as: 'newCustomer',
      body: { decision: 'reject' },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
      },
    }),
    request('Customer approves the estimate (FR-6.3)', 'POST', '/estimates/{{estimateId}}/decision', {
      as: 'newCustomer',
      body: { decision: 'approve', note: '' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('approved', () => pm.expect(pm.response.json().estimate.status).to.eql('approved'));
      },
    }),
    request('Edit an approved estimate -> 409', 'PUT', '/estimates/{{estimateId}}', {
      as: 'admin',
      body: { lineItems: [{ type: 'labor', description: 'Cheaper', qty: 1, unitPrice: 1 }] },
      test() {
        pm.test('status 409', () => pm.response.to.have.status(409));
      },
    }),
    request('Approval moved the job to Approved', 'GET', '/jobs/{{jobId}}', {
      as: 'admin',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('job is Approved', () => pm.expect(j.job.status).to.eql('approved'));
        pm.test('audit log shows the customer approved', () => {
          const last = j.statusLog[j.statusLog.length - 1];
          pm.expect(last.toStatus).to.eql('approved');
          pm.expect(last.changedByRole).to.eql('customer');
        });
      },
    }),
  ]),

  folder('07 Repair, invoice & payment (FR-4, FR-9)', 'Finish the work, close the job (invoice is created in the same transaction), take payment.', [
    ...['in_repair', 'quality_check', 'ready_for_pickup'].map((to) =>
      request(`Mechanic moves the job to ${to}`, 'POST', '/jobs/{{jobId}}/transition', {
        as: 'mechanic',
        body: { to },
        test: new Function(`
          pm.test('status 200', () => pm.response.to.have.status(200));
          pm.test('now ${to}', () => pm.expect(pm.response.json().job.status).to.eql('${to}'));
        `),
      }),
    ),
    request('Mechanic tries to close the job -> 403', 'POST', '/jobs/{{jobId}}/transition', { as: 'mechanic', body: { to: 'closed' }, test: expectError(403, 'FORBIDDEN') }),
    request('Admin delivers and closes the job', 'POST', '/jobs/{{jobId}}/transition', {
      as: 'admin',
      body: { to: 'closed', note: 'Collected by owner' },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('closed', () => pm.expect(pm.response.json().job.status).to.eql('closed'));
      },
    }),
    request('Customer sees the invoice on their job', 'GET', '/jobs/{{jobId}}', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const inv = pm.response.json().invoice;
        pm.test('invoice generated on close', () => pm.expect(inv.invoiceNumber).to.match(/^INV-\d{4}-\d{6}$/));
        pm.test('total matches the approved estimate', () => pm.expect(inv.total).to.eql(Number(pm.collectionVariables.get('estimateTotal'))));
        pm.test('unpaid', () => pm.expect(inv.paymentStatus).to.eql('unpaid'));
        pm.collectionVariables.set('invoiceId', inv._id);
        pm.collectionVariables.set('balance', inv.balance);
      },
    }),
    request('Customer downloads the PDF (FR-9.1)', 'GET', '/invoices/{{invoiceId}}/pdf', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('is a PDF attachment', () => {
          pm.expect(pm.response.headers.get('Content-Type')).to.eql('application/pdf');
          pm.expect(pm.response.headers.get('Content-Disposition')).to.match(/attachment; filename=".+\.pdf"/);
        });
        pm.test('file starts with %PDF', () => pm.expect(pm.response.text().slice(0, 5)).to.eql('%PDF-'));
      },
    }),
    request("Another customer downloads it -> 404", 'GET', '/invoices/{{invoiceId}}/pdf', { as: 'otherCustomer', test: expectError(404, 'NOT_FOUND') }),
    request('Customer records their own payment -> 403', 'POST', '/invoices/{{invoiceId}}/payments', { as: 'newCustomer', body: { amount: 10, method: 'cash' }, test: expectError(403, 'FORBIDDEN') }),
    request('Payment of zero -> 422', 'POST', '/invoices/{{invoiceId}}/payments', {
      as: 'admin',
      body: { amount: 0, method: 'cash' },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('fields.amount', () => pm.expect(pm.response.json().error.fields).to.have.property('amount'));
      },
    }),
    request('Payment above the balance -> 422', 'POST', '/invoices/{{invoiceId}}/payments', {
      as: 'admin',
      body: { amount: 999999, method: 'cash' },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('explains the overpayment', () => pm.expect(pm.response.json().error.fields.amount).to.match(/exceeds/i));
      },
    }),
    request('Partial payment by card', 'POST', '/invoices/{{invoiceId}}/payments', {
      as: 'admin',
      pre() {
        const half = Math.round((Number(pm.collectionVariables.get('balance')) / 2) * 100) / 100;
        pm.collectionVariables.set('firstPayment', half);
      },
      rawBody: '{\n  "amount": {{firstPayment}},\n  "method": "card",\n  "reference": "AUTH-1001"\n}',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const inv = pm.response.json().invoice;
        pm.test('partially paid', () => pm.expect(inv.paymentStatus).to.eql('partially_paid'));
        pm.collectionVariables.set('balance', inv.balance);
      },
    }),
    request('Online payment mode', 'GET', '/payments/config', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('demo mode without Stripe keys', () => pm.expect(pm.response.json().provider).to.eql('demo'));
      },
    }),
    request('Admin cannot pay online for a customer -> 403', 'POST', '/invoices/{{invoiceId}}/checkout', { as: 'admin', body: {}, test: expectError(403, 'FORBIDDEN') }),
    request('Another customer cannot check out this invoice -> 404', 'POST', '/invoices/{{invoiceId}}/checkout', { as: 'otherCustomer', body: {}, test: expectError(404, 'NOT_FOUND') }),
    request('Online amount above the balance -> 422', 'POST', '/invoices/{{invoiceId}}/checkout', {
      as: 'newCustomer',
      body: { amount: 999999 },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('explains the limit', () => pm.expect(pm.response.json().error.fields.amount).to.match(/at most the balance/i));
      },
    }),
    request('Customer starts an online checkout', 'POST', '/invoices/{{invoiceId}}/checkout', {
      as: 'newCustomer',
      body: { amount: 10 },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('amount confirmed by the server', () => pm.expect(pm.response.json().amount).to.eql(10));
      },
    }),
    request('Customer pays part online (demo mode)', 'POST', '/invoices/{{invoiceId}}/checkout/demo', {
      as: 'newCustomer',
      body: { amount: 10 },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const { invoice, reference } = pm.response.json();
        pm.test('recorded as an online card payment', () => {
          const last = invoice.payments[invoice.payments.length - 1];
          pm.expect(last.source).to.eql('demo');
          pm.expect(last.method).to.eql('card');
          pm.expect(last.reference).to.eql(reference);
        });
        pm.collectionVariables.set('balance', invoice.balance);
      },
    }),
    request('Final payment settles the invoice', 'POST', '/invoices/{{invoiceId}}/payments', {
      as: 'admin',
      rawBody: '{\n  "amount": {{balance}},\n  "method": "cash"\n}',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const inv = pm.response.json().invoice;
        pm.test('paid with zero balance', () => {
          pm.expect(inv.paymentStatus).to.eql('paid');
          pm.expect(inv.balance).to.eql(0);
          pm.expect(inv.paidAt).to.be.a('string');
        });
      },
    }),
  ]),

  folder('08 Feedback & notifications (FR-10, FR-11)', 'Rate the closed job once; read and clear notifications.', [
    request('Rating out of range -> 422', 'POST', '/feedback', {
      as: 'newCustomer',
      body: { jobCardId: '{{jobId}}', rating: 9 },
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('fields.rating', () => pm.expect(pm.response.json().error.fields).to.have.property('rating'));
      },
    }),
    request('Customer rates the job -> 201', 'POST', '/feedback', {
      as: 'newCustomer',
      body: { jobCardId: '{{jobId}}', rating: 5, comment: 'Clear updates the whole way through.' },
      test() {
        pm.test('status 201', () => pm.response.to.have.status(201));
        pm.test('stored rating', () => pm.expect(pm.response.json().feedback.rating).to.eql(5));
      },
    }),
    request('Rate the same job again -> 409', 'POST', '/feedback', { as: 'newCustomer', body: { jobCardId: '{{jobId}}', rating: 4 }, test: expectError(409, 'DUPLICATE') }),
    request('Customer notifications', 'GET', '/notifications', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        const j = pm.response.json();
        pm.test('was told about the estimate and pickup', () => {
          const types = j.items.map((n) => n.type);
          pm.expect(types).to.include('estimate_ready');
          pm.expect(types).to.include('ready_for_pickup');
        });
        pm.test('has unread items', () => pm.expect(j.unread).to.be.above(0));
      },
    }),
    request('Mark all as read', 'POST', '/notifications/read', {
      as: 'newCustomer',
      body: { all: true },
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
        pm.test('nothing unread', () => pm.expect(pm.response.json().unread).to.eql(0));
      },
    }),
  ]),

  folder('09 Edge cases & sign-out', 'Hardening checks, then logout revokes the token on the server.', [
    request('Unknown route -> JSON 404', 'GET', '/does-not-exist', { as: 'admin', test: expectError(404, 'ROUTE_NOT_FOUND') }),
    request('Malformed JSON -> 400', 'POST', '/auth/login', {
      as: 'none',
      rawBody: '{"email": "admin@fixtrack.dev", ',
      test() {
        pm.test('status 400', () => pm.response.to.have.status(400));
        pm.test('explains the problem', () => pm.expect(pm.response.json().error.message).to.eql('Malformed JSON in request body.'));
      },
    }),
    request('Page size over the cap -> 422', 'GET', '/jobs?limit=500', {
      as: 'admin',
      test() {
        pm.test('status 422', () => pm.response.to.have.status(422));
        pm.test('fields.limit', () => pm.expect(pm.response.json().error.fields).to.have.property('limit'));
      },
    }),
    request('NoSQL operator injection in login -> 422', 'POST', '/auth/login', {
      as: 'none',
      body: { email: { $ne: null }, password: { $ne: null } },
      test() {
        pm.test('status 422 (operators stripped, then rejected)', () => pm.response.to.have.status(422));
      },
    }),
    request('Security headers present', 'GET', '/public/shop', {
      as: 'none',
      test() {
        pm.test('nosniff', () => pm.expect(pm.response.headers.get('X-Content-Type-Options')).to.eql('nosniff'));
        pm.test('no X-Powered-By', () => pm.expect(pm.response.headers.has('X-Powered-By')).to.be.false);
        pm.test('request id echoed', () => pm.expect(pm.response.headers.get('X-Request-Id')).to.be.a('string'));
      },
    }),
    request('Sign out the new customer (FR-1.6)', 'POST', '/auth/logout', {
      as: 'newCustomer',
      test() {
        pm.test('status 200', () => pm.response.to.have.status(200));
      },
    }),
    request('Old token after logout -> 401', 'GET', '/auth/me', { as: 'newCustomer', test: expectError(401, 'TOKEN_REVOKED') }),
  ]),
];

const collection = {
  info: {
    name: 'FixTrack API',
    _postman_id: 'b6f0f0c2-7f7e-4f7a-9a51-f1c7c0a0f1a1',
    description: [
      'End-to-end API checks for FixTrack: one complete repair, from registration to payment and feedback, with negative cases next to each step.',
      '',
      'Run the whole collection in order (Runner). Every request has assertions in its Tests tab. Each run creates its own customer, vehicle and job, so it can be repeated.',
      '',
      'Setup: run `npm run api:sandbox` (throwaway API on :5099), import FixTrack.sandbox.postman_environment.json and select it. FixTrack.local targets the normal dev server on :5055 instead; each run then adds a test customer, vehicle and job to that database. Headless: `npm run test:api`.',
      '',
      'Interactive reference: {{baseUrl}}/api/docs (Swagger UI).',
    ].join('\n'),
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  event: [
    {
      listen: 'test',
      script: {
        type: 'text/javascript',
        exec: lines(function () {
          // Applied to every request in the collection.
          pm.test('responds within 2 s (NFR-1)', () => pm.expect(pm.response.responseTime).to.be.below(2000));
          if (pm.response.code >= 400) {
            pm.test('error envelope has message, code and requestId', () => {
              const e = pm.response.json().error;
              pm.expect(e).to.include.keys('message', 'code', 'requestId');
            });
          }
        }),
      },
    },
  ],
  variable: [
    'adminToken', 'mechanicToken', 'customerToken', 'newCustomerToken', 'newCustomerId', 'badLoginMessage', 'runId', 'newEmail', 'plate', 'plateVariant',
    'mechanicId', 'vehicleId', 'bookingDate', 'bookingSlot', 'serviceCategoryId', 'appointmentId', 'jobId', 'estimateId', 'estimateTotal', 'invoiceId', 'balance', 'firstPayment',
  ].map((key) => ({ key, value: '' })),
  item: items,
};

const environment = {
  id: 'c1d2e3f4-0000-4000-8000-fixtrack0001',
  name: 'FixTrack local',
  values: [
    { key: 'baseUrl', value: 'http://localhost:5055', type: 'default', enabled: true },
    { key: 'adminEmail', value: 'admin@fixtrack.dev', type: 'default', enabled: true },
    { key: 'mechanicEmail', value: 'imran@fixtrack.dev', type: 'default', enabled: true },
    { key: 'customerEmail', value: 'customer@fixtrack.dev', type: 'default', enabled: true },
    { key: 'password', value: 'FixTrack@2026', type: 'secret', enabled: true },
  ],
  _postman_variable_scope: 'environment',
};

const count = (list) => list.reduce((n, i) => n + (i.item ? count(i.item) : 1), 0);
writeFileSync(join(here, 'FixTrack.postman_collection.json'), JSON.stringify(collection, null, 2) + '\n');
writeFileSync(join(here, 'FixTrack.local.postman_environment.json'), JSON.stringify(environment, null, 2) + '\n');
// Same variables, pointed at the throwaway API from `npm run api:sandbox` (port 5099, in-memory data).
const sandbox = { ...environment, id: 'c1d2e3f4-0000-4000-8000-fixtrack0002', name: 'FixTrack sandbox (in-memory)', values: environment.values.map((v) => (v.key === 'baseUrl' ? { ...v, value: 'http://localhost:5099' } : v)) };
writeFileSync(join(here, 'FixTrack.sandbox.postman_environment.json'), JSON.stringify(sandbox, null, 2) + '\n');
console.log(`Wrote ${count(items)} requests in ${items.length} folders to postman/FixTrack.postman_collection.json`);
