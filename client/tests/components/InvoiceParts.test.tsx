import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BalanceMeter, InvoiceTotals, PaymentHistory } from '../../src/components/invoice/InvoiceParts';
import type { Invoice } from '../../src/lib/types';

const rs = (n: number) => new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 }).format(n).replace(/\s/g, ' '); // the DOM matchers normalise the no-break space

const invoice = (over: Partial<Invoice> = {}): Invoice =>
  ({
    _id: 'inv-1',
    invoiceNumber: 'INV-0001',
    currency: 'PKR',
    lineItems: [],
    subtotalLabor: 7500,
    subtotalParts: 68500,
    subtotal: 76000,
    taxRate: 16,
    tax: 12160,
    total: 88160,
    advanceDeducted: 5000,
    amountDue: 83160,
    amountPaid: 30000,
    balance: 53160,
    paymentStatus: 'partial',
    paymentMethod: 'cash',
    payments: [],
    issuedAt: '2026-12-20T10:00:00.000Z',
    ...over,
  }) as Invoice;

describe('BalanceMeter', () => {
  it('shows the share paid as a progress bar with both figures in rupees', () => {
    render(<BalanceMeter invoice={invoice()} />);
    const bar = screen.getByRole('progressbar', { name: 'Share of the invoice paid' });
    expect(bar).toHaveAttribute('aria-valuenow', '36'); // 30,000 / 83,160
    expect(screen.getByText(rs(30000))).toBeInTheDocument();
    expect(screen.getByText(rs(83160))).toBeInTheDocument();
  });

  it('caps at 100% for an overpaid or zero-due invoice', () => {
    const { rerender } = render(<BalanceMeter invoice={invoice({ amountPaid: 90000 })} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    rerender(<BalanceMeter invoice={invoice({ amountDue: 0, amountPaid: 0 })} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });
});

describe('PaymentHistory', () => {
  it('says so when nothing has been paid', () => {
    render(<PaymentHistory invoice={invoice()} />);
    expect(screen.getByText('No payments yet.')).toBeInTheDocument();
  });

  it('lists payments newest first with method, source and reference', () => {
    const payments = [
      { _id: 'pay-1', amount: 10000, method: 'cash', source: 'counter', paidAt: '2026-12-20T10:00:00.000Z' },
      { _id: 'pay-2', amount: 20000, method: 'card', source: 'stripe', reference: 'pi_123', paidAt: '2026-12-21T10:00:00.000Z' },
    ] as Invoice['payments'];
    render(<PaymentHistory invoice={invoice({ payments })} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('Card')).toBeInTheDocument();
    expect(within(items[0]!).getByText(rs(20000))).toBeInTheDocument();
    expect(within(items[0]!).getByText(/Online · Stripe/)).toBeInTheDocument();
    expect(within(items[0]!).getByText('Ref pi_123')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Cash')).toBeInTheDocument();
    expect(within(items[1]!).getByText(/At the counter/)).toBeInTheDocument();
  });

  it('treats a payment with no source as taken at the counter', () => {
    const payments = [{ _id: 'pay-1', amount: 500, method: 'bank_transfer', paidAt: '2026-12-20T10:00:00.000Z' }] as Invoice['payments'];
    render(<PaymentHistory invoice={invoice({ payments })} />);
    expect(screen.getByText('Bank transfer')).toBeInTheDocument();
    expect(screen.getByText(/At the counter/)).toBeInTheDocument();
  });
});

describe('InvoiceTotals', () => {
  const value = (label: string | RegExp) => screen.getByText(label).nextElementSibling;

  it('breaks the invoice down into labour, parts, 16% tax, deposit, payments and balance', () => {
    render(<InvoiceTotals invoice={invoice()} />);
    expect(value('Labour')).toHaveTextContent(rs(7500));
    expect(value('Parts')).toHaveTextContent(rs(68500));
    expect(value('Tax (16%)')).toHaveTextContent(rs(12160));
    expect(value('Total')).toHaveTextContent(rs(88160));
    expect(value('Deposit at intake')).toHaveTextContent(`−${rs(5000)}`);
    expect(value('Paid so far')).toHaveTextContent(`−${rs(30000)}`);
    expect(value('Balance due')).toHaveTextContent(rs(53160));
  });

  it('hides the deposit and paid rows when they are zero', () => {
    render(<InvoiceTotals invoice={invoice({ advanceDeducted: 0, amountPaid: 0, balance: 88160 })} compact />);
    expect(screen.queryByText('Deposit at intake')).not.toBeInTheDocument();
    expect(screen.queryByText('Paid so far')).not.toBeInTheDocument();
    expect(value('Balance due')).toHaveTextContent(rs(88160));
  });
});
