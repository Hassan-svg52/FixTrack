import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, ChevronRight, Car, Lock, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { Badge, Plate, StatusBadge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_TONE, JOB_FLOW, STATUS_HINT } from '../../lib/constants';
import { date, dateKeyLabel, money, relative, vehicleName } from '../../lib/format';
import type { Appointment, Invoice, JobListItem, Paged, Vehicle } from '../../lib/types';

function ActiveJobCard({ job }: { job: JobListItem }) {
  const i = JOB_FLOW.indexOf(job.status);
  return (
    <Link to={`/app/jobs/${job._id}`} className="group block rounded-lg border border-zinc-200 bg-white p-4 transition-colors hover:border-zinc-400">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Plate size="sm">{job.vehicleId.plateNumber}</Plate>
            <span className="font-mono text-[13px] text-zinc-500">{job.roNumber}</span>
          </div>
          <p className="mt-1.5 truncate text-sm font-medium text-zinc-900">{vehicleName(job.vehicleId)}</p>
        </div>
        <StatusBadge status={job.status} />
      </div>
      <div className="mt-4 flex gap-1" aria-hidden>
        {JOB_FLOW.map((s, n) => (
          <span key={s} className={`h-1.5 flex-1 rounded-full ${n < i ? 'bg-zinc-900' : n === i ? 'bg-signal-500' : 'bg-zinc-200'}`} />
        ))}
      </div>
      <p className="mt-2 text-[13px] text-zinc-600">
        Stage {i + 1} of {JOB_FLOW.length} · {STATUS_HINT[job.status]}
      </p>
      <p className="mt-3 flex items-center justify-between text-[12px] text-zinc-500">
        Updated {relative(job.statusChangedAt)}
        <span className="inline-flex items-center gap-0.5 font-semibold text-zinc-900 group-hover:underline">
          Track live <ChevronRight className="size-3.5" />
        </span>
      </p>
    </Link>
  );
}

export default function CustomerDashboard() {
  const user = useUser();
  const jobs = useQuery({ queryKey: ['jobs', 'customer', 'open'], queryFn: () => api.get<Paged<JobListItem>>('/jobs', { scope: 'open', limit: 20 }) });
  const recent = useQuery({ queryKey: ['jobs', 'customer', 'closed'], queryFn: () => api.get<Paged<JobListItem>>('/jobs', { scope: 'closed', limit: 5 }) });
  const appts = useQuery({ queryKey: ['appointments', 'upcoming'], queryFn: () => api.get<Paged<Appointment>>('/appointments', { status: 'confirmed', limit: 5 }) });
  const pending = useQuery({ queryKey: ['appointments', 'pending'], queryFn: () => api.get<Paged<Appointment>>('/appointments', { status: 'pending', limit: 5 }) });
  const due = useQuery({ queryKey: ['invoices', 'due'], queryFn: () => api.get<Paged<Invoice>>('/invoices', { paymentStatus: 'unpaid', limit: 5 }) });
  const partial = useQuery({ queryKey: ['invoices', 'partial'], queryFn: () => api.get<Paged<Invoice>>('/invoices', { paymentStatus: 'partially_paid', limit: 5 }) });
  const openInvoices = [...(due.data?.items ?? []), ...(partial.data?.items ?? [])];
  const vehicles = useQuery({ queryKey: ['vehicles', 'mine'], queryFn: () => api.get<Paged<Vehicle>>('/vehicles', { limit: 50 }) });
  const upcoming = [...(appts.data?.items ?? []), ...(pending.data?.items ?? [])].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  return (
    <div>
      <PageHeader
        title={`Hello, ${user.name.split(' ')[0]}`}
        subtitle="Live status of your vehicles at the workshop."
        actions={
          <ButtonLink to="/app/book" icon={<CalendarPlus className="size-4" />}>
            Book a service
          </ButtonLink>
        }
      />
      {openInvoices.length > 0 && <PaymentDue invoices={openInvoices} />}

      <section aria-labelledby="active" className="mb-6">
        <h2 id="active" className="mb-3 text-[13px] font-semibold tracking-wide text-zinc-500 uppercase">
          In the workshop
        </h2>
        <QueryView query={jobs}>
          {(d) =>
            d.items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 bg-white">
                <EmptyState title="No vehicles in the workshop" message="When your vehicle is checked in, its live progress appears here." />
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {d.items.map((j) => (
                  <ActiveJobCard key={j._id} job={j} />
                ))}
              </div>
            )
          }
        </QueryView>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Upcoming appointments" actions={<Link to="/app/appointments" className="text-[13px] font-semibold text-zinc-700 hover:underline">View all</Link>} bodyClassName="p-0">
          {appts.isPending || pending.isPending ? (
            <p className="p-5 text-sm text-zinc-500">Loading…</p>
          ) : upcoming.length === 0 ? (
            <EmptyState title="Nothing booked" action={<ButtonLink to="/app/book" size="sm" variant="secondary">Book a slot</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-zinc-100">
              {upcoming.map((a) => (
                <li key={a._id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900">
                      {dateKeyLabel(a.dateKey)} · <span className="font-mono">{a.slot}</span>
                    </p>
                    <p className="truncate text-[13px] text-zinc-500">
                      {a.serviceCategoryName} · {a.vehicleId.plateNumber}
                    </p>
                  </div>
                  <Badge tone={APPOINTMENT_TONE[a.status]}>{APPOINTMENT_STATUS_LABEL[a.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="My vehicles" actions={<Link to="/app/vehicles" className="text-[13px] font-semibold text-zinc-700 hover:underline">Manage</Link>} bodyClassName="p-0">
          <QueryView query={vehicles}>
            {(d) =>
              d.items.length === 0 ? (
                <EmptyState icon={<Car className="size-5" />} title="Add your first vehicle" action={<ButtonLink to="/app/vehicles?new=1" size="sm">Add vehicle</ButtonLink>} />
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {d.items.map((v) => (
                    <li key={v._id}>
                      <Link to={`/app/vehicles/${v._id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50 sm:px-5">
                        <div className="flex min-w-0 items-center gap-3">
                          <Plate size="sm">{v.plateNumber}</Plate>
                          <span className="truncate text-sm text-zinc-800">{vehicleName(v)}</span>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-zinc-400" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </Panel>
      </div>

      {recent.data && recent.data.items.length > 0 && (
        <Panel title="Recently completed" className="mt-5" bodyClassName="p-0">
          <ul className="divide-y divide-zinc-100">
            {recent.data.items.map((j) => (
              <li key={j._id}>
                <Link to={`/app/jobs/${j._id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50 sm:px-5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900">
                      {j.serviceCategoryName} · <span className="font-mono text-zinc-600">{j.vehicleId.plateNumber}</span>
                    </p>
                    <p className="text-[13px] text-zinc-500">
                      <span className="font-mono">{j.roNumber}</span> · {date(j.intakeDate)}
                    </p>
                  </div>
                  <StatusBadge status={j.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/** FR-9.2 — open balances, with a one-click route to the online checkout. */
function PaymentDue({ invoices }: { invoices: Invoice[] }) {
  const total = invoices.reduce((a, i) => a + i.balance, 0);
  const first = invoices[0]!;
  return (
    <section aria-label="Payment due" className="mb-6 flex flex-col gap-4 rounded-lg border border-zinc-900 bg-zinc-900 p-4 text-white sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex items-center gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-signal-500 text-zinc-900">
          <Wallet className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-zinc-300">
            {invoices.length === 1 ? `Invoice ${first.invoiceNumber}` : `${invoices.length} open invoices`} · balance due
          </p>
          <p className="tnum font-mono text-2xl font-bold tracking-tight">{money(total, first.currency)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink to={invoices.length === 1 ? `/app/invoices/${first._id}` : '/app/invoices'} variant="ghostInverse">
          {invoices.length === 1 ? 'View invoice' : 'View invoices'}
        </ButtonLink>
        <ButtonLink to={`/app/invoices/${first._id}/pay`} variant="inverse" icon={<Lock className="size-4" />}>
          Pay {money(first.balance, first.currency)}
        </ButtonLink>
      </div>
    </section>
  );
}
