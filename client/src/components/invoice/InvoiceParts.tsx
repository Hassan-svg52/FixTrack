import { clsx } from 'clsx';
import { Banknote, CreditCard, Landmark } from 'lucide-react';
import { PAYMENT_METHOD_LABEL, PAYMENT_SOURCE_LABEL } from '../../lib/constants';
import { dateTime, money } from '../../lib/format';
import type { Invoice, PaymentMethod } from '../../lib/types';

const METHOD_ICON: Record<PaymentMethod, typeof Banknote> = { cash: Banknote, card: CreditCard, bank_transfer: Landmark };

/** How much of the amount due has been paid, as a bar plus the two figures. */
export function BalanceMeter({ invoice }: { invoice: Pick<Invoice, 'amountDue' | 'amountPaid' | 'balance' | 'currency'> }) {
  const pct = invoice.amountDue > 0 ? Math.min(100, Math.round((invoice.amountPaid / invoice.amountDue) * 100)) : 100;
  return (
    <div>
      <div className="h-2 overflow-hidden rounded-full bg-zinc-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Share of the invoice paid">
        <div className={clsx('h-full rounded-full transition-[width] duration-500', pct >= 100 ? 'bg-green-600' : 'bg-zinc-900')} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-zinc-500">
        <span>
          Paid <span className="tnum font-mono text-zinc-800">{money(invoice.amountPaid, invoice.currency)}</span>
        </span>
        <span>
          of <span className="tnum font-mono text-zinc-800">{money(invoice.amountDue, invoice.currency)}</span>
        </span>
      </div>
    </div>
  );
}

/** Every payment against the invoice, newest first, with where it came from. */
export function PaymentHistory({ invoice }: { invoice: Pick<Invoice, 'payments' | 'currency'> }) {
  if (!invoice.payments.length) return <p className="text-sm text-zinc-500">No payments yet.</p>;
  return (
    <ol className="space-y-3">
      {[...invoice.payments].reverse().map((p) => {
        const Icon = METHOD_ICON[p.method];
        return (
          <li key={p._id} className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-600">
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-zinc-900">{PAYMENT_METHOD_LABEL[p.method]}</p>
                <p className="tnum font-mono text-sm font-semibold text-zinc-900">{money(p.amount, invoice.currency)}</p>
              </div>
              <p className="text-[12px] text-zinc-500">
                {dateTime(p.paidAt)} · {PAYMENT_SOURCE_LABEL[p.source ?? 'counter']}
              </p>
              {p.reference && <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">Ref {p.reference}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Totals block shared by the invoice page and the checkout summary. */
export function InvoiceTotals({ invoice, compact }: { invoice: Invoice; compact?: boolean }) {
  const rows: [string, string][] = [
    ['Labour', money(invoice.subtotalLabor, invoice.currency)],
    ['Parts', money(invoice.subtotalParts, invoice.currency)],
    [`Tax (${invoice.taxRate}%)`, money(invoice.tax, invoice.currency)],
  ];
  return (
    <dl className={clsx('space-y-1.5', compact ? 'text-[13px]' : 'text-sm')}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3">
          <dt className="text-zinc-600">{k}</dt>
          <dd className="tnum font-mono text-zinc-900">{v}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-zinc-200 pt-2 font-semibold">
        <dt>Total</dt>
        <dd className="tnum font-mono">{money(invoice.total, invoice.currency)}</dd>
      </div>
      {invoice.advanceDeducted > 0 && (
        <div className="flex justify-between gap-3">
          <dt className="text-zinc-600">Deposit at intake</dt>
          <dd className="tnum font-mono text-zinc-900">−{money(invoice.advanceDeducted, invoice.currency)}</dd>
        </div>
      )}
      {invoice.amountPaid > 0 && (
        <div className="flex justify-between gap-3">
          <dt className="text-zinc-600">Paid so far</dt>
          <dd className="tnum font-mono text-green-800">−{money(invoice.amountPaid, invoice.currency)}</dd>
        </div>
      )}
      <div className={clsx('flex justify-between gap-3 border-t border-zinc-900 pt-2 font-bold', compact ? 'text-sm' : 'text-base')}>
        <dt>Balance due</dt>
        <dd className="tnum font-mono">{money(invoice.balance, invoice.currency)}</dd>
      </div>
    </dl>
  );
}
