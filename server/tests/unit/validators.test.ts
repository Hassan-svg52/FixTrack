import { describe, expect, it } from 'vitest';
import { bookAppointmentSchema, rejectSchema } from '../../src/validators/appointment.validators.js';
import { loginSchema, registerSchema, resetPasswordSchema } from '../../src/validators/auth.validators.js';
import { cleanText, email, escapeRegex, pagination, password, phone, plate, searchQuery } from '../../src/validators/common.js';
import { createEstimateSchema, decideSchema } from '../../src/validators/estimate.validators.js';
import { paymentSchema } from '../../src/validators/invoice.validators.js';
import { createJobSchema, transitionSchema } from '../../src/validators/job.validators.js';
import { updateShopSchema } from '../../src/validators/shop.validators.js';
import { createVehicleSchema } from '../../src/validators/vehicle.validators.js';
import { zodToFields } from '../../src/utils/validate.js';

const ID = 'a'.repeat(24);
const fieldsOf = (r: { success: boolean; error?: unknown }) => (r.success ? {} : zodToFields(r.error as never));

describe('text hardening (NFR-2.3)', () => {
  it('strips tags, stray angle brackets and control characters', () => {
    expect(cleanText('<script>alert(1)</script>Brakes')).toBe('alert(1)Brakes');
    expect(cleanText('<img src=x onerror=alert(1)>Oil change')).toBe('Oil change');
    expect(cleanText('a < b > c')).toBe('a  c'); // anything that looks like a tag goes, conservatively
    expect(cleanText('price < 50')).toBe('price  50'); // a lone bracket is dropped
    expect(cleanText('qty > 2')).toBe('qty  2');
    expect(cleanText('  tab\u0007bell\u0000null  ')).toBe('tabbellnull');
  });

  it('escapes regex metacharacters used in search', () => {
    const s = escapeRegex('LEA-1234 (old).*');
    expect(new RegExp(s).test('LEA-1234 (old).*')).toBe(true);
    expect(new RegExp(s).test('LEA-1234 (old)XX')).toBe(false);
  });

  it('cleans and caps search queries', () => {
    expect(searchQuery.parse('  <b>LEA</b> ')).toBe('LEA');
    expect(searchQuery.parse('')).toBeUndefined();
    expect(searchQuery.safeParse('x'.repeat(81)).success).toBe(false);
  });
});

describe('shared field rules', () => {
  it('normalises email to trimmed lower case', () => {
    expect(email.parse('  Admin@FixTrack.DEV ')).toBe('admin@fixtrack.dev');
    expect(email.safeParse('not-an-email').success).toBe(false);
  });

  it.each(['+92 300 1234567', '(021) 555-0199', '0300-1234567'])('accepts phone %s', (p) => {
    expect(phone.safeParse(p).success).toBe(true);
  });
  it.each(['12345', 'call me', '+1234567890123456', '++92300'])('rejects phone %s', (p) => {
    expect(phone.safeParse(p).success).toBe(false);
  });

  it('requires 8–72 character passwords with letters and digits', () => {
    expect(password.safeParse('Garage2026').success).toBe(true);
    expect(password.safeParse('short1').success).toBe(false);
    expect(password.safeParse('lettersonly').success).toBe(false);
    expect(password.safeParse('1234567890').success).toBe(false);
    expect(password.safeParse('a1'.repeat(37)).success).toBe(false);
  });

  it('upper-cases plates and allows spaces and dashes', () => {
    expect(plate.parse(' lea-1234 ')).toBe('LEA-1234');
    expect(plate.parse('ABC 123')).toBe('ABC 123');
    expect(plate.safeParse('-AB').success).toBe(false);
    expect(plate.safeParse('A').success).toBe(false);
    expect(plate.safeParse('LEA_1234').success).toBe(false);
  });

  it('defaults and caps pagination', () => {
    expect(pagination.parse({})).toEqual({ page: 1, limit: 20 });
    expect(pagination.parse({ page: '3', limit: '50' })).toEqual({ page: 3, limit: 50 });
    expect(pagination.safeParse({ limit: '1000' }).success).toBe(false);
    expect(pagination.safeParse({ page: '0' }).success).toBe(false);
  });
});

describe('auth schemas (FR-1)', () => {
  it('returns one message per invalid field for registration', () => {
    const r = registerSchema.safeParse({ name: 'A', email: 'nope', phone: '1', password: 'abc' });
    expect(Object.keys(fieldsOf(r)).sort()).toEqual(['email', 'name', 'password', 'phone']);
  });

  it('accepts a valid registration and strips markup from the name', () => {
    const r = registerSchema.parse({ name: '<i>Ayesha</i> Khan', email: 'A@B.co', phone: '+92 300 1234567', password: 'Garage2026' });
    expect(r).toMatchObject({ name: 'Ayesha Khan', email: 'a@b.co' });
  });

  it('does not apply password strength rules at login (no hints to attackers)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(fieldsOf(loginSchema.safeParse({ email: 'a@b.co', password: '' }))).toEqual({ password: 'Password is required' });
  });

  it('only accepts 64-hex reset tokens', () => {
    expect(resetPasswordSchema.safeParse({ token: 'f'.repeat(64), password: 'Garage2026' }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ token: 'f'.repeat(63), password: 'Garage2026' }).success).toBe(false);
  });
});

describe('vehicle schema (FR-2.1)', () => {
  const base = { plateNumber: 'lea 1234', make: 'Toyota', model: 'Corolla', year: '2019', mileage: '64000' };
  it('coerces numbers and applies defaults', () => {
    expect(createVehicleSchema.parse(base)).toMatchObject({ plateNumber: 'LEA 1234', year: 2019, mileage: 64000, fuelType: 'petrol', vin: '' });
  });
  it('rejects future model years, negative mileage and VINs with I/O/Q', () => {
    const f = fieldsOf(createVehicleSchema.safeParse({ ...base, year: new Date().getFullYear() + 2, mileage: -1, vin: 'IOQ12345678' }));
    expect(Object.keys(f).sort()).toEqual(['mileage', 'vin', 'year']);
  });
});

describe('job and estimate schemas (FR-4, FR-6)', () => {
  it('requires 1–10 issues and a whole odometer reading', () => {
    expect(fieldsOf(createJobSchema.safeParse({ vehicleId: ID, reportedIssues: [], odometer: 1.5 }))).toMatchObject({
      reportedIssues: 'Describe at least one reported issue',
      odometer: 'Whole numbers only',
    });
    expect(createJobSchema.parse({ vehicleId: ID, reportedIssues: ['Noise'], odometer: '1000' })).toMatchObject({ priority: 'normal', mechanicIds: [], advanceAmount: 0 });
  });

  it('rejects unknown statuses in a transition', () => {
    expect(transitionSchema.safeParse({ to: 'teleported' }).success).toBe(false);
    expect(transitionSchema.parse({ to: 'diagnosed' })).toEqual({ to: 'diagnosed', note: '' });
  });

  it('requires a part for part lines and a description and rate for labour lines', () => {
    const r = createEstimateSchema.safeParse({ lineItems: [{ type: 'part', qty: 1 }, { type: 'labor', qty: 2 }] });
    expect(fieldsOf(r)).toEqual({
      'lineItems.0.partId': 'Select a part from inventory',
      'lineItems.1.description': 'Describe the labour',
      'lineItems.1.unitPrice': 'Enter the hourly rate',
    });
  });

  it('rejects zero or negative quantities and empty estimates', () => {
    expect(createEstimateSchema.safeParse({ lineItems: [{ type: 'labor', description: 'x', unitPrice: 1, qty: 0 }] }).success).toBe(false);
    expect(fieldsOf(createEstimateSchema.safeParse({ lineItems: [] }))).toEqual({ lineItems: 'Add at least one line item' });
  });

  it('only accepts approve or reject decisions', () => {
    expect(decideSchema.safeParse({ decision: 'maybe' }).success).toBe(false);
    expect(decideSchema.parse({ decision: 'approve' })).toEqual({ decision: 'approve', note: '' });
  });
});

describe('appointments, payments and settings', () => {
  it('validates booking date format and 24-hour slots', () => {
    const f = fieldsOf(bookAppointmentSchema.safeParse({ vehicleId: ID, serviceCategoryId: ID, dateKey: '14/12/2026', slot: '25:00' }));
    expect(Object.keys(f).sort()).toEqual(['dateKey', 'slot']);
  });

  it('requires a reason of at least 3 characters to decline', () => {
    expect(rejectSchema.safeParse({ adminNote: 'no' }).success).toBe(false);
    expect(rejectSchema.safeParse({ adminNote: '<b></b>ok' }).success).toBe(false); // markup does not count
    expect(rejectSchema.safeParse({ adminNote: 'Fully booked' }).success).toBe(true);
  });

  it('requires a positive payment amount and a known method', () => {
    expect(Object.keys(fieldsOf(paymentSchema.safeParse({ amount: 0, method: 'cheque' }))).sort()).toEqual(['amount', 'method']);
  });

  it('de-duplicates and sorts slots, and validates currency and tax', () => {
    expect(updateShopSchema.parse({ slots: ['14:00', '09:00', '14:00'] }).slots).toEqual(['09:00', '14:00']);
    expect(Object.keys(fieldsOf(updateShopSchema.safeParse({ currency: 'RUPEES', taxRate: 80 }))).sort()).toEqual(['currency', 'taxRate']);
    expect(updateShopSchema.parse({ currency: 'pkr' }).currency).toBe('PKR');
  });
});
