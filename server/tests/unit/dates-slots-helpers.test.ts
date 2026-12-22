import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillBuckets } from '../../src/services/analytics.service.js';
import { validateSlot } from '../../src/services/appointment.service.js';
import { publicUser } from '../../src/services/auth.service.js';
import { renderEmail } from '../../src/services/email.service.js';
import { slugify, type ShopSettings } from '../../src/services/shop.service.js';
import { isValidImage } from '../../src/services/storage.service.js';
import { vehicleScope } from '../../src/services/vehicle.service.js';
import { addDays, endOfDay, fromDateKeyAndSlot, startOfDay, toDateKey } from '../../src/utils/dates.js';

describe('date helpers (server-local time)', () => {
  it('formats and parses date keys and slots', () => {
    expect(toDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(fromDateKeyAndSlot('2026-03-09', '14:30')).toEqual(new Date(2026, 2, 9, 14, 30));
  });

  it('adds days across month and year boundaries without mutating the input', () => {
    const d = new Date(2026, 11, 30);
    expect(toDateKey(addDays(d, 3))).toBe('2027-01-02');
    expect(toDateKey(d)).toBe('2026-12-30');
  });

  it('gives the first and last millisecond of a day', () => {
    const d = new Date(2026, 5, 15, 13, 45);
    expect(startOfDay(d)).toEqual(new Date(2026, 5, 15, 0, 0, 0, 0));
    expect(endOfDay(d)).toEqual(new Date(2026, 5, 15, 23, 59, 59, 999));
  });
});

describe('fillBuckets (FR-12.1 charts keep a true time axis)', () => {
  const empty = (period: Date) => ({ period, revenue: 0 });

  it('fills every missing day with zero and keeps existing rows', () => {
    const from = new Date(2026, 0, 1);
    const to = endOfDay(new Date(2026, 0, 7));
    const rows = [{ period: new Date(2026, 0, 3), revenue: 50 }];
    const out = fillBuckets(from, to, 'day', rows, empty);
    expect(out).toHaveLength(7);
    expect(out.map((r) => r.revenue)).toEqual([0, 0, 50, 0, 0, 0, 0]);
  });

  it('aligns weeks to Monday', () => {
    const out = fillBuckets(new Date(2026, 0, 7), new Date(2026, 0, 20), 'week', [], empty); // Wed 7 Jan .. Tue 20 Jan
    expect(out.map((r) => r.period.getDay())).toEqual([1, 1, 1]);
    expect(toDateKey(out[0]!.period)).toBe('2026-01-05');
  });

  it('steps months on the 1st, including across a year end', () => {
    const out = fillBuckets(new Date(2025, 10, 20), new Date(2026, 1, 3), 'month', [], empty);
    expect(out.map((r) => toDateKey(r.period))).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01']);
  });

  it('caps runaway ranges', () => {
    expect(fillBuckets(new Date(2000, 0, 1), new Date(2026, 0, 1), 'day', [], empty)).toHaveLength(1200);
  });
});

describe('validateSlot (FR-3.1 booking rules)', () => {
  const shop = { workingDays: [1, 2, 3, 4, 5, 6], slots: ['09:00', '11:00', '14:00'] } as ShopSettings;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 10, 0)); // Wednesday 10 June 2026, 10:00
  });
  afterEach(() => vi.useRealTimers());

  const fields = (dateKey: string, slot: string) => {
    try {
      validateSlot(shop, dateKey, slot);
      return null;
    } catch (e) {
      return (e as { fields: Record<string, string> }).fields;
    }
  };

  it('accepts a future working-day slot and returns its time', () => {
    expect(validateSlot(shop, '2026-06-11', '09:00')).toEqual(new Date(2026, 5, 11, 9, 0));
  });
  it('rejects past dates', () => expect(fields('2026-06-09', '09:00')).toEqual({ dateKey: 'Choose today or a future date' }));
  it('rejects a slot earlier today', () => expect(fields('2026-06-10', '09:00')).toEqual({ slot: 'This time has already passed' }));
  it('accepts a later slot today', () => expect(fields('2026-06-10', '14:00')).toBeNull());
  it('rejects closed days', () => expect(fields('2026-06-14', '09:00')).toEqual({ dateKey: 'The garage is closed on this day' })); // Sunday
  it('rejects slots the garage does not offer', () => expect(fields('2026-06-11', '10:00')).toEqual({ slot: 'Choose one of the available time slots' }));
  it('rejects bookings more than 60 days ahead', () => expect(fields('2026-08-10', '09:00')).toEqual({ dateKey: 'Bookings open up to 60 days ahead' }));
});

describe('isValidImage (FR-4.6: checks file signatures, not the declared type)', () => {
  const pad = (b: number[]) => Buffer.from([...b, ...Array(16).fill(0)]);
  it('accepts JPEG, PNG and WebP magic bytes', () => {
    expect(isValidImage(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isValidImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(isValidImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]))).toBe(true);
  });
  it('rejects HTML, SVG and tiny files disguised as images', () => {
    expect(isValidImage(Buffer.from('<html><script>alert(1)</script></html>'))).toBe(false);
    expect(isValidImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(false);
    expect(isValidImage(Buffer.from([0xff, 0xd8, 0xff]))).toBe(false);
  });
});

describe('renderEmail (FR-10 templates)', () => {
  it('escapes every dynamic value in the HTML version', () => {
    const e = renderEmail({ subject: 'S', heading: '<b>Hi</b>', lines: ['Plate <script>x</script>'], cta: { label: 'Open', url: 'https://x.test/?a=1&b="2"' }, shopName: 'Ali & Sons' });
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('&lt;script&gt;');
    expect(e.html).toContain('Ali &amp; Sons');
    expect(e.html).toContain('a=1&amp;b=&quot;2&quot;');
  });
  it('builds a readable plain-text alternative', () => {
    const e = renderEmail({ subject: 'S', heading: 'Ready for pickup', lines: ['RO-1 is ready.'], cta: { label: 'View job', url: 'https://x.test/j/1' } });
    expect(e.text).toBe('Ready for pickup\n\nRO-1 is ready.\n\nView job: https://x.test/j/1');
  });
});

describe('small helpers', () => {
  it('publicUser never exposes the password hash or token version', () => {
    const u = publicUser({ _id: new Types.ObjectId(), name: 'A', email: 'a@b.co', phone: '1', role: 'admin', shopId: new Types.ObjectId(), passwordHash: 'x', tokenVersion: 2 } as never);
    expect(Object.keys(u).sort()).toEqual(['_id', 'address', 'createdAt', 'email', 'name', 'phone', 'role', 'shopId', 'specialization']);
    expect(typeof u._id).toBe('string');
  });
  it('slugify makes URL-safe names', () => {
    expect(slugify('  Brakes & Suspension! ')).toBe('brakes-suspension');
  });
  it('vehicleScope limits customers to their own vehicles', () => {
    const shopId = new Types.ObjectId();
    const _id = new Types.ObjectId();
    expect(vehicleScope({ role: 'customer', shopId, _id } as never)).toEqual({ shopId, ownerId: _id });
    expect(vehicleScope({ role: 'mechanic', shopId, _id } as never)).toEqual({ shopId });
  });
});
