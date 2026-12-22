import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { formatMoney, invoiceScope, paymentStatusFor } from '../../src/services/invoice.service.js';
import { computeTotals, round2 } from '../../src/utils/money.js';

describe('round2', () => {
  it.each([
    [1.005, 1.01],
    [2.675, 2.68],
    [0.1 + 0.2, 0.3],
    [10, 10],
    [-1.005, -1],
    [123456.789, 123456.79],
  ])('round2(%d) = %d', (input, expected) => {
    expect(round2(input)).toBe(expected);
  });
});

describe('computeTotals (estimate and invoice maths, FR-6.1 / FR-9.1)', () => {
  it('splits labour and parts, then applies tax to the subtotal', () => {
    const t = computeTotals(
      [
        { type: 'labor', qty: 1.5, unitPrice: 40 },
        { type: 'part', qty: 2, unitPrice: 12.5 },
        { type: 'part', qty: 1, unitPrice: 30 },
      ],
      17,
    );
    expect(t).toEqual({ subtotalLabor: 60, subtotalParts: 55, subtotal: 115, tax: 19.55, total: 134.55 });
  });

  it('rounds each line before summing so totals match what the customer sees', () => {
    // 3 x 0.335 = 1.005 -> 1.01 per line; three lines = 3.03 (not 3.015 -> 3.02)
    const lines = Array.from({ length: 3 }, () => ({ type: 'part' as const, qty: 3, unitPrice: 0.335 }));
    expect(computeTotals(lines, 0).subtotal).toBe(3.03);
  });

  it('handles zero tax and an empty estimate', () => {
    expect(computeTotals([], 16)).toEqual({ subtotalLabor: 0, subtotalParts: 0, subtotal: 0, tax: 0, total: 0 });
    expect(computeTotals([{ type: 'labor', qty: 2, unitPrice: 25 }], 0).total).toBe(50);
  });

  it('never drifts with many small lines', () => {
    const lines = Array.from({ length: 100 }, () => ({ type: 'part' as const, qty: 1, unitPrice: 0.1 }));
    expect(computeTotals(lines, 0).subtotal).toBe(10);
  });
});

describe('paymentStatusFor (FR-9.2)', () => {
  it.each([
    [100, 0, 'unpaid'],
    [100, 40, 'partially_paid'],
    [100, 100, 'paid'],
    [100, 120, 'paid'],
    [0, 0, 'paid'], // deposit covered everything
    [-5, 0, 'paid'],
  ])('due %d, paid %d -> %s', (due, paid, status) => {
    expect(paymentStatusFor(due, paid)).toBe(status);
  });
});

describe('formatMoney (PDF invoices)', () => {
  it('formats known currencies', () => {
    expect(formatMoney(1234.5, 'USD')).toBe('$1,234.50');
  });
  it('prints Pakistani rupees as "Rs" without paisa (PDF invoices, emails)', () => {
    expect(formatMoney(88160, 'PKR')).toMatch(/^Rs\s?88,160$/);
    expect(formatMoney(14702.6, 'pkr')).toMatch(/^Rs\s?14,703$/);
  });
  it('falls back gracefully for an invalid currency code', () => {
    expect(formatMoney(10, 'NOT-A-CURRENCY')).toBe('NOT-A-CURRENCY 10.00');
  });
});

describe('invoiceScope (NFR-2.5)', () => {
  it('restricts customers to their own invoices', () => {
    const shopId = new Types.ObjectId();
    const _id = new Types.ObjectId();
    expect(invoiceScope({ role: 'customer', shopId, _id } as never)).toEqual({ shopId, customerId: _id });
    expect(invoiceScope({ role: 'admin', shopId, _id } as never)).toEqual({ shopId });
  });
});
