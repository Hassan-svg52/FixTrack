import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Clock, Lock, Receipt, Search, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DownloadInvoiceButton, PaymentDialog } from '../../components/job/InvoicePanel';
import { Badge, Plate } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Field';
import { PageHeader, Panel, Stat } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE } from '../../lib/constants';
import { date, money, refName } from '../../lib/format';
import type { Invoice, Paged, PaymentStatus } from '../../lib/types';

type Filter = PaymentStatus | 'all';
type InvoiceList = Paged<Invoice> & {
  outstandingBalance: number;
  summary: { outstanding: number; unpaid: number; partiallyPaid: number; paid: number; collectedThisMonth: number; collectedOnlineThisMonth: number };
}

const jobRef = (i: Invoice) => (typeof i.jobCardId === 'object' ? i.jobCardId : null);
const plateOf = (i: Invoice) => (typeof i.vehicleId === 'object' ? i.vehicleId.plateNumber : '');

/** FR-9 — invoice register (admin: payments & balances; customer: own invoices + PDF). */
export default function InvoicesPage() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('status') as Filter | null) ?? 'all';
  const highlight = params.get('highlight');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [paying, setPaying] = useState<Invoice | null>(null);

  useEffect(() => {
    const t = setTimeout(() => (setDebounced(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);

  const q = useQuery({
    queryKey: ['invoices', filter, debounced, page],
    queryFn: () => api.get<InvoiceList>('/invoices', { paymentStatus: filter === 'all' ? undefined : filter, search: debounced || undefined, page, limit: 15 }),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Invoices" subtitle={isAdmin ? 'Issued automatically when a job is closed. Record payments and track balances.' : 'Pay online, see every payment and download any invoice as PDF.'} />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented
          label="Payment status"
          value={filter}
          onChange={(v) => (setParams(v === 'all' ? {} : { status: v }), setPage(1))}
          options={[
            { value: 'all', label: 'All' },
            { value: 'unpaid', label: 'Unpaid' },
            { value: 'partially_paid', label: 'Partial' },
            { value: 'paid', label: 'Paid' },
          ]}
        />
        {isAdmin && (
          <label className="relative block w-full md:w-72">
            <span className="sr-only">Search invoices</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <Input className="pl-9" placeholder="Invoice number…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        )}
      </div>

      <QueryView query={q}>
        {(d) => (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={isAdmin ? 'Outstanding' : 'Balance due'} value={<span className="tnum font-mono">{money(d.summary.outstanding)}</span>} hint={`${d.summary.unpaid + d.summary.partiallyPaid} open invoice${d.summary.unpaid + d.summary.partiallyPaid === 1 ? '' : 's'}`} icon={<Wallet />} emphasis={d.summary.outstanding > 0} />
              <Stat label="Unpaid" value={d.summary.unpaid} hint="Nothing paid yet" icon={<Receipt />} />
              <Stat label="Partially paid" value={d.summary.partiallyPaid} hint="Balance remaining" icon={<Clock />} />
              <Stat
                label={isAdmin ? 'Collected this month' : 'Paid this month'}
                value={<span className="tnum font-mono">{money(d.summary.collectedThisMonth)}</span>}
                hint={isAdmin ? `${money(d.summary.collectedOnlineThisMonth)} online` : `${d.summary.paid} invoice${d.summary.paid === 1 ? '' : 's'} settled`}
                icon={<CircleCheck />}
              />
            </div>
            <Panel bodyClassName="p-0">
              <DataTable
                rows={d.items}
                rowKey={(i) => i._id}
                dim={q.isPlaceholderData}
                empty={<EmptyState title="No invoices" message="Invoices appear here once a job is closed." />}
                mobileTitle={(i) => (
                  <div className={`flex items-center justify-between gap-2 ${highlight === i._id ? 'text-signal-700' : ''}`}>
                    <Link to={`/app/invoices/${i._id}`} className="font-mono text-sm font-semibold whitespace-nowrap hover:underline">
                      {i.invoiceNumber}
                    </Link>
                    <Badge tone={PAYMENT_STATUS_TONE[i.paymentStatus]}>{PAYMENT_STATUS_LABEL[i.paymentStatus]}</Badge>
                  </div>
                )}
                columns={[
                  {
                    key: 'number',
                    header: 'Invoice',
                    hideOnMobile: true,
                    cell: (i) => (
                      <span className={highlight === i._id ? 'rounded bg-signal-100 px-1' : undefined}>
                        <Link to={`/app/invoices/${i._id}`} className="font-mono font-semibold whitespace-nowrap text-zinc-900 underline-offset-2 hover:underline">
                          {i.invoiceNumber}
                        </Link>
                        <span className="block text-[12px] text-zinc-500">{date(i.issuedAt)}</span>
                      </span>
                    ),
                  },
                  {
                    key: 'job',
                    header: 'Job',
                    cell: (i) => {
                      const j = jobRef(i);
                      return j ? (
                        <Link className="font-mono whitespace-nowrap text-zinc-900 underline-offset-2 hover:underline" to={`/app/jobs/${j._id}`}>
                          {j.roNumber}
                        </Link>
                      ) : (
                        '—'
                      );
                    },
                  },
                  ...(isAdmin ? [{ key: 'customer', header: 'Customer', cell: (i: Invoice) => <span className="whitespace-nowrap">{refName(i.customerId)}</span> }] : []),
                  { key: 'vehicle', header: 'Vehicle', cell: (i) => (plateOf(i) ? <Plate size="sm">{plateOf(i)}</Plate> : '—') },
                  { key: 'total', header: 'Total', align: 'right', cell: (i) => <span className="tnum font-mono">{money(i.total, i.currency)}</span> },
                  { key: 'balance', header: 'Balance', align: 'right', cell: (i) => <span className={`tnum font-mono ${i.balance > 0 ? 'font-semibold text-zinc-900' : 'text-zinc-500'}`}>{money(i.balance, i.currency)}</span> },
                  { key: 'status', header: 'Status', hideOnMobile: true, cell: (i) => <Badge tone={PAYMENT_STATUS_TONE[i.paymentStatus]}>{PAYMENT_STATUS_LABEL[i.paymentStatus]}</Badge> },
                  {
                    key: 'actions',
                    header: '',
                    align: 'right',
                    cell: (i) => (
                      <div className="flex justify-end gap-1.5">
                        {isAdmin && i.balance > 0 && (
                          <Button size="sm" onClick={() => setPaying(i)}>
                            Record payment
                          </Button>
                        )}
                        {!isAdmin && i.balance > 0 && (
                          <ButtonLink size="sm" to={`/app/invoices/${i._id}/pay`} icon={<Lock className="size-3.5" />}>
                            Pay now
                          </ButtonLink>
                        )}
                        <DownloadInvoiceButton invoice={i} iconOnly />
                      </div>
                    ),
                  },
                ]}
              />
              <Pagination page={page} limit={d.limit} total={d.total} onPage={setPage} />
            </Panel>
          </>
        )}
      </QueryView>
      {paying && <PaymentDialog invoice={paying} open onClose={() => setPaying(null)} onPaid={() => void qc.invalidateQueries({ queryKey: ['invoices'] })} />}
    </div>
  );
}
