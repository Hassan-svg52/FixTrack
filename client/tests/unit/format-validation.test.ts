import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isEmail, isPhone } from '../../src/hooks/useForm';
import { compactMoney, date, dateKeyLabel, dateTime, hours, initials, money, num, refName, relative, setCurrency, toDateKey, vehicleName } from '../../src/lib/format';
import { passwordProblem } from '../../src/lib/validation';

describe('money formatting', () => {
  afterEach(() => setCurrency('USD'));

  it('formats with the shop currency and treats missing values as zero', () => {
    expect(money(1234.5)).toMatch(/\$1,234\.50/);
    expect(money(undefined)).toMatch(/\$0\.00/);
    expect(money(Number.NaN)).toMatch(/\$0\.00/);
  });

  it('switches currency when the shop setting changes', () => {
    setCurrency('PKR');
    expect(money(100)).toMatch(/PKR|Rs/);
    setCurrency('');
    expect(money(1)).toMatch(/\$1\.00/); // empty falls back to USD
  });

  it('shows Pakistani rupees as "Rs" without paisa, rounding to the nearest rupee', () => {
    setCurrency('PKR');
    expect(money(6500)).toMatch(/^Rs\s?6,500$/);
    expect(money(14702.6)).toMatch(/^Rs\s?14,703$/);
    expect(money(0.4)).toMatch(/^Rs\s?0$/);
    expect(money(1250, 'pkr')).toMatch(/^Rs\s?1,250$/); // currency code is case-insensitive
  });

  it('abbreviates large rupee amounts in the Pakistani style', () => {
    expect(compactMoney(950, 'PKR')).toMatch(/^Rs\s?950$/);
    expect(compactMoney(1_250_000, 'PKR')).toMatch(/^Rs\s?1\.3M$/);
  });

  it('falls back to a plain format for an invalid currency code', () => {
    expect(money(5, 'XX!')).toBe('XX! 5.00');
    expect(compactMoney(5, 'XX!')).toBe('XX! 5');
  });

  it('abbreviates large amounts only', () => {
    expect(compactMoney(950)).toMatch(/\$950$/);
    expect(compactMoney(12_500)).toMatch(/\$12\.5K/);
  });

  it('groups digits', () => expect(num(1234567.891, 2)).toBe('1,234,567.89'));
});

describe('dates', () => {
  it('shows a dash for empty or invalid dates instead of "Invalid Date"', () => {
    expect(date(null)).toBe('—');
    expect(date('not a date')).toBe('—');
    expect(dateTime(undefined)).toBe('—');
  });

  it('round-trips date keys in local time', () => {
    expect(toDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(dateKeyLabel('2026-12-14')).toMatch(/Mon/);
  });

  describe('relative times', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-10T12:00:00Z'));
    });
    afterEach(() => vi.useRealTimers());

    it.each([
      ['2026-06-10T11:59:30Z', 'just now'],
      ['2026-06-10T11:55:00Z', '5 minutes ago'],
      ['2026-06-10T09:00:00Z', '3 hours ago'],
      ['2026-06-09T12:00:00Z', 'yesterday'],
    ])('%s -> %s', (when, expected) => expect(relative(when)).toBe(expected));

    it('falls back to a calendar date after a month', () => expect(relative('2026-01-01T00:00:00Z')).toMatch(/2026/));
    it('is empty for missing values', () => expect(relative(null)).toBe(''));
  });

  it('shows turnaround in hours, then days', () => {
    expect(hours(5.25)).toBe('5.3 h');
    expect(hours(36)).toBe('1.5 days');
  });
});

describe('labels', () => {
  it('builds initials from up to two names', () => {
    expect(initials('imran  ali khan')).toBe('IA');
    expect(initials('Ken')).toBe('K');
  });
  it('joins vehicle year, make and model, skipping blanks', () => {
    expect(vehicleName({ year: 2019, make: 'Toyota', model: 'Corolla' })).toBe('2019 Toyota Corolla');
    expect(vehicleName({ make: 'Honda' })).toBe('Honda');
    expect(vehicleName(null)).toBe('');
  });
  it('reads a name from a populated reference only', () => {
    expect(refName({ name: 'Imran' })).toBe('Imran');
    expect(refName('64b0c0ffee')).toBe('');
  });
});

describe('client-side validation (mirrors the server rules)', () => {
  it.each([
    ['', 'Choose a password'],
    ['abc1', 'At least 8 characters'],
    ['abcdefgh', 'Use letters and numbers'],
    ['12345678', 'Use letters and numbers'],
    ['Garage2026', ''],
  ])('passwordProblem(%j) = %j', (p, msg) => expect(passwordProblem(p)).toBe(msg));

  it('checks email shape', () => {
    expect(isEmail(' admin@fixtrack.dev ')).toBe(true);
    expect(isEmail('admin@fixtrack')).toBe(false);
    expect(isEmail('a b@c.de')).toBe(false);
  });

  it('checks phone shape', () => {
    expect(isPhone('+92 300 1234567')).toBe(true);
    expect(isPhone('12345')).toBe(false);
    expect(isPhone('phone')).toBe(false);
  });
});
