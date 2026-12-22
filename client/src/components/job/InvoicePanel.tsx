import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Lock } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { useForm } from '../../hooks/useForm';
import { api, downloadFile, errorMessage } from '../../lib/api';
import { PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE } from '../../lib/constants';
import { date, money } from '../../lib/format';
import type { Invoice, PaymentMethod, Role } from '../../lib/types';
import { Badge, Mono } from '../ui/Badge';
import { Button, ButtonLink } from '../ui/Button';
import { Field, Input, Select } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { Alert } from '../ui/States';

export function DownloadInvoiceButton({ invoice, size = 'sm', variant = 'secondary', label = 'PDF', iconOnly }: { invoice: Pick<Invoice, '_id' | 'invoiceNumber'>; size?: 'sm' | 'md'; variant?: 'primary' | 'secondary' | 'ghost'; label?: string; iconOnly?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size={size}
      variant={variant}
      loading={busy}
      title={iconOnly ? 'Download PDF' : undefined}
      className={iconOnly ? 'w-8 px-0!' : undefined}
      icon={<Download className="size-4" />}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadFile(`/invoices/${invoice._id}/pdf`, `${invoice.invoiceNumber}.pdf`);
        } catch (e) {
          toast.error('Download failed', errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {iconOnly ? <span className="sr-only">Download {invoice.invoiceNumber} as PDF</span> : label}
    </Button>
  );
}

/** FR-9.2 — record (partial) payments; status is derived by the server. */
export function PaymentDialog({ invoice, open, onClose, onPaid }: { invoice: Invoice; open: boolean; onClose: () => void; onPaid?: () => void }) {
  const toast = useToast();
  const form = useForm({ amount: invoice.balance.toFixed(2), method: 'cash' as PaymentMethod, reference: '' }, (v) => ({
    amount: !(Number(v.amount) > 0) ? 'Enter an amount greater than zero' : Number(v.amount) > invoice.balance + 0.001 ? `Cannot exceed the balance of ${money(invoice.balance)}` : '',
  }));
  const m = useMutation({
    mutationFn: () => api.post(`/invoices/${invoice._id}/payments`, { amount: Number(form.values.amount), method: form.values.method, reference: form.values.reference }),
    onSuccess: () => {
      toast.success('Payment recorded');
      onPaid?.();
      onClose();
    },
    onError: form.applyServerError,
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={`Record payment · ${invoice.invoiceNumber}`}
      description={`Balance due ${money(invoice.balance)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => form.check() && m.mutate()}>
            Record payment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {form.formError && <Alert>{form.formError}</Alert>}
        <Field label="Amount received" error={form.errors.amount} required>
          {(p) => <Input {...p} inputMode="decimal" className="tnum" value={form.values.amount} onChange={(e) => form.set('amount', e.target.value)} />}
        </Field>
        <Field label="Method" required>
          {(p) => (
            <Select {...p} value={form.values.method} onChange={(e) => form.set('method', e.target.value as PaymentMethod)}>
              {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Reference" hint="Card auth code, transfer ID… (optional)" error={form.errors.reference}>
          {(p) => <Input {...p} maxLength={80} value={form.values.reference} onChange={(e) => form.set('reference', e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

export function InvoicePanel({ invoice, role, jobId }: { invoice: Invoice; role: Role; jobId: string }) {
  const qc = useQueryClient();
  const [paying, setPaying] = useState(false);
  return (
    <Panel
      title="Invoice"
      subtitle={<Mono>{invoice.invoiceNumber}</Mono>}
      actions={
        <>
          <Badge tone={PAYMENT_STATUS_TONE[invoice.paymentStatus]}>{PAYMENT_STATUS_LABEL[invoice.paymentStatus]}</Badge>
          {role !== 'mechanic' && <DownloadInvoiceButton invoice={invoice} />}
        </>
      }
    >
      <dl className="space-y-1.5 text-sm">
        {[
          ['Labour', money(invoice.subtotalLabor)],
          ['Parts', money(invoice.subtotalParts)],
          [`Tax (${invoice.taxRate}%)`, money(invoice.tax)],
          ['Total', money(invoice.total)],
          ...(invoice.advanceDeducted ? [['Deposit at intake', `−${money(invoice.advanceDeducted)}`]] : []),
          ...(invoice.amountPaid ? [['Paid', `−${money(invoice.amountPaid)}`]] : []),
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-zinc-600">{k}</dt>
            <dd className="font-mono">{v}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-zinc-200 pt-2 text-base font-bold">
          <dt>Balance</dt>
          <dd className="font-mono">{money(invoice.balance)}</dd>
        </div>
      </dl>
      {invoice.payments.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-zinc-200 pt-3 text-[13px] text-zinc-600">
          {invoice.payments.map((p) => (
            <li key={p._id} className="flex justify-between gap-2">
              <span>
                {date(p.paidAt)} · {PAYMENT_METHOD_LABEL[p.method]}
                {p.source && p.source !== 'counter' ? ' · online' : ''}
              </span>
              <span className="font-mono">{money(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {role === 'customer' && invoice.balance > 0 && (
        <ButtonLink to={`/app/invoices/${invoice._id}/pay`} className="mt-4 w-full" icon={<Lock className="size-4" />}>
          Pay {money(invoice.balance)} online
        </ButtonLink>
      )}
      {role !== 'mechanic' && (
        <ButtonLink to={`/app/invoices/${invoice._id}`} variant="ghost" size="sm" className="mt-2 w-full">
          View full invoice
        </ButtonLink>
      )}
      {role === 'admin' && invoice.paymentStatus !== 'paid' && (
        <>
          <Button className="mt-4 w-full" onClick={() => setPaying(true)}>
            Record payment
          </Button>
          {paying && <PaymentDialog invoice={invoice} open onClose={() => setPaying(false)} onPaid={() => void qc.invalidateQueries({ queryKey: ['job', jobId] })} />}
        </>
      )}
    </Panel>
  );
}
