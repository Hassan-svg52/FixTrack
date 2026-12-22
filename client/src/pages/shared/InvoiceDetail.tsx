import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleCheck, CreditCard, Lock } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { BalanceMeter, InvoiceTotals, PaymentHistory } from '../../components/invoice/InvoiceParts';
import { DownloadInvoiceButton, PaymentDialog } from '../../components/job/InvoicePanel';
import { Badge, Plate } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Panel';
import { QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { usePublicShop } from '../../hooks/useShop';
import { api } from '../../lib/api';
import { PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE } from '../../lib/constants';
import { date, money, vehicleName } from '../../lib/format';
import type { Invoice, PersonLite, VehicleLite } from '../../lib/types';

type InvoiceFull = Invoice & {
  customerId: PersonLite & { address?: string };
  vehicleId: VehicleLite;
  jobCardId: { _id: string; roNumber: string; intakeDate?: string; closedAt?: string; odometer?: number };
};

/** FR-9 — one invoice as a document, with its balance, payments and the way to pay it. */
export default function InvoiceDetail() {
  const { id = '' } = useParams();
  const user = useUser();
  const qc = useQueryClient();
  const shop = usePublicShop().data?.shop;
  const [recording, setRecording] = useState(false);
  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => api.get<{ invoice: InvoiceFull }>(`/invoices/${id}`), enabled: Boolean(id) });

  return (
    <div>
      <Link to="/app/invoices" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> All invoices
      </Link>
      <QueryView query={q}>
        {({ invoice: inv }) => {
          const cur = inv.currency;
          const canPay = user.role === 'customer' && inv.balance > 0;
          return (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
              {/* The invoice itself, laid out like the PDF */}
              <article className="min-w-0 overflow-hidden rounded-lg border border-zinc-200 bg-white">
                <div className="h-1 bg-signal-500" aria-hidden />
                <header className="flex flex-col gap-4 border-b border-zinc-200 px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-7">
                  <div className="min-w-0">
                    <p className="text-lg font-bold tracking-tight text-zinc-900">{shop?.name ?? 'Workshop'}</p>
                    <p className="mt-0.5 text-[13px] text-zinc-500">{[shop?.address, shop?.phone].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-[12px] font-semibold tracking-[0.14em] text-zinc-500 uppercase">Invoice</p>
                    <h1 className="font-mono text-xl font-bold whitespace-nowrap text-zinc-900">{inv.invoiceNumber}</h1>
                    <div className="mt-1.5">
                      <Badge tone={PAYMENT_STATUS_TONE[inv.paymentStatus]}>{PAYMENT_STATUS_LABEL[inv.paymentStatus]}</Badge>
                    </div>
                  </div>
                </header>

                <div className="grid gap-5 border-b border-zinc-200 px-5 py-5 sm:grid-cols-3 sm:px-7">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Bill to</p>
                    <p className="mt-1 text-sm font-semibold text-zinc-900">{inv.customerId.name}</p>
                    <p className="truncate text-[13px] text-zinc-600">{inv.customerId.email}</p>
                    <p className="text-[13px] text-zinc-600">{inv.customerId.phone}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Vehicle</p>
                    <div className="mt-1">
                      <Plate size="sm">{inv.vehicleId.plateNumber}</Plate>
                    </div>
                    <p className="mt-1 text-[13px] text-zinc-600">{vehicleName(inv.vehicleId)}</p>
                    {inv.jobCardId.odometer ? <p className="text-[13px] text-zinc-600">{inv.jobCardId.odometer.toLocaleString()} km</p> : null}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Repair order</p>
                    <Link to={`/app/jobs/${inv.jobCardId._id}`} className="mt-1 block font-mono text-sm font-semibold text-zinc-900 underline-offset-2 hover:underline">
                      {inv.jobCardId.roNumber}
                    </Link>
                    <p className="text-[13px] text-zinc-600">Issued {date(inv.issuedAt)}</p>
                    {inv.jobCardId.closedAt && <p className="text-[13px] text-zinc-600">Completed {date(inv.jobCardId.closedAt)}</p>}
                  </div>
                </div>

                <div className="overflow-x-auto px-5 sm:px-7">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead>
                      <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold tracking-wide whitespace-nowrap text-zinc-500 uppercase">
                        <th className="py-3 pr-3 font-semibold">Description</th>
                        <th className="py-3 pr-3 text-right font-semibold">Qty</th>
                        <th className="py-3 pr-3 text-right font-semibold">Unit price</th>
                        <th className="py-3 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inv.lineItems.map((l, i) => (
                        <tr key={i} className="border-b border-zinc-100 last:border-0">
                          <td className="py-3 pr-3">
                            <div className="flex items-start gap-2">
                              <span className="mt-0.5 w-12 shrink-0 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">{l.type === 'labor' ? 'Labour' : 'Part'}</span>
                              <span className="min-w-0">
                                <span className="block text-zinc-900">{l.description}</span>
                                {l.sku && <span className="block font-mono text-[11px] text-zinc-500">{l.sku}</span>}
                              </span>
                            </div>
                          </td>
                          <td className="tnum py-3 pr-3 text-right font-mono whitespace-nowrap text-zinc-700">{l.type === 'labor' ? `${l.qty} h` : l.qty}</td>
                          <td className="tnum py-3 pr-3 text-right font-mono whitespace-nowrap text-zinc-700">{money(l.unitPrice, cur)}</td>
                          <td className="tnum py-3 text-right font-mono whitespace-nowrap text-zinc-900">{money(l.total, cur)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end border-t border-zinc-200 bg-zinc-50/60 px-5 py-5 sm:px-7">
                  <div className="w-full sm:w-80">
                    <InvoiceTotals invoice={inv} />
                  </div>
                </div>
              </article>

              {/* Balance, actions and payment history */}
              <aside className="space-y-5">
                <section className="rounded-lg border border-zinc-200 bg-white p-5">
                  {inv.balance > 0 ? (
                    <>
                      <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Balance due</p>
                      <p className="tnum mt-1 font-mono text-3xl font-bold tracking-tight text-zinc-900">{money(inv.balance, cur)}</p>
                    </>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-full bg-green-100 text-green-700">
                        <CircleCheck className="size-5" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">Paid in full</p>
                        <p className="text-[13px] text-zinc-500">{inv.paidAt ? `Settled ${date(inv.paidAt)}` : 'No balance remaining'}</p>
                      </div>
                    </div>
                  )}
                  <div className="mt-4">
                    <BalanceMeter invoice={inv} />
                  </div>
                  <div className="mt-5 space-y-2">
                    {canPay && (
                      <ButtonLink to={`/app/invoices/${inv._id}/pay`} className="h-11 w-full" icon={<Lock className="size-4" />}>
                        Pay {money(inv.balance, cur)}
                      </ButtonLink>
                    )}
                    {user.role === 'admin' && inv.balance > 0 && (
                      <Button className="w-full" icon={<CreditCard className="size-4" />} onClick={() => setRecording(true)}>
                        Record payment
                      </Button>
                    )}
                    <div className="[&>button]:w-full">
                      <DownloadInvoiceButton invoice={inv} size="md" />
                    </div>
                  </div>
                  {canPay && <p className="mt-3 text-center text-[12px] text-zinc-500">Pay by card online, or at the workshop counter.</p>}
                </section>

                <Panel title="Payments" subtitle={`${inv.payments.length} recorded`}>
                  <PaymentHistory invoice={inv} />
                </Panel>
              </aside>

              {recording && (
                <PaymentDialog
                  invoice={inv}
                  open
                  onClose={() => setRecording(false)}
                  onPaid={() => {
                    void qc.invalidateQueries({ queryKey: ['invoice', id] });
                    void qc.invalidateQueries({ queryKey: ['invoices'] });
                  }}
                />
              )}
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}
