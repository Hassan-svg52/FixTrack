import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { BarList, ChartFrame, ColumnChart, DataTableSimple, type Datum } from '../../components/charts/Charts';
import { StatusBadge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { StarDisplay } from '../../components/ui/Stars';
import { QueryView } from '../../components/ui/States';
import { api } from '../../lib/api';
import { JOB_FLOW } from '../../lib/constants';
import { compactMoney, hours, money, num, refName, relative } from '../../lib/format';
import type { Dashboard } from '../../lib/types';

type Range = '7d' | '30d' | '90d' | '12m';
const RANGES: Record<Range, { days: number; granularity: 'day' | 'week' | 'month'; label: string }> = {
  '7d': { days: 7, granularity: 'day', label: 'Last 7 days' },
  '30d': { days: 30, granularity: 'day', label: 'Last 30 days' },
  '90d': { days: 90, granularity: 'week', label: 'Last 90 days' },
  '12m': { days: 365, granularity: 'month', label: 'Last 12 months' },
};

function periodLabel(iso: string, g: 'day' | 'week' | 'month', short = false): string {
  const d = new Date(iso);
  if (g === 'month') return d.toLocaleDateString(undefined, { month: short ? 'short' : 'long', year: short ? '2-digit' : 'numeric' });
  const s = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return g === 'week' && !short ? `Week of ${s}` : s;
}

/** FR-11 — operations & revenue dashboard. */
export default function AdminDashboard() {
  const [range, setRange] = useState<Range>('30d');
  const cfg = RANGES[range];
  const params = useMemo(() => {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - (cfg.days - 1));
    from.setHours(0, 0, 0, 0);
    return { from: from.toISOString(), to: to.toISOString(), granularity: cfg.granularity };
  }, [cfg]);

  const q = useQuery({
    queryKey: ['analytics', 'dashboard', range],
    queryFn: () => api.get<Dashboard>('/analytics/dashboard', params),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  return (
    <div>
      <PageHeader
        title="Workshop overview"
        subtitle="Live job pipeline, revenue and stock — refreshes as work happens."
        actions={
          <ButtonLink to="/app/jobs/new" icon={<Plus className="size-4" />}>
            New job card
          </ButtonLink>
        }
      />
      {/* Filters: one row, above every chart they scope. */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented label="Date range" value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ value: r, label: r.toUpperCase() }))} />
        <span className="text-[13px] text-zinc-500">{cfg.label} · revenue & analytics</span>
      </div>

      <QueryView query={q}>
        {(d) => {
          const dim = q.isFetching && q.isPlaceholderData;
          const series: Datum[] = d.revenue.series.map((p) => ({ key: p.period, label: periodLabel(p.period, cfg.granularity), short: periodLabel(p.period, cfg.granularity, true), value: p.revenue }));
          const s = d.snapshot;
          return (
            <div className="space-y-5">
              {d.lowStock.count > 0 && (
                <Link to="/app/inventory?lowStock=1" className="flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:border-amber-400">
                  <AlertTriangle className="size-5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <strong className="font-semibold">Low stock: {d.lowStock.count} part{d.lowStock.count === 1 ? '' : 's'}</strong>
                    {d.lowStock.outOfStock > 0 && <> · {d.lowStock.outOfStock} out of stock</>}
                    <span className="block truncate text-[13px] text-amber-800">{d.lowStock.items.slice(0, 4).map((i) => `${i.name} (${i.stockQty})`).join(' · ')}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden />
                </Link>
              )}

              {/* Pipeline snapshot (current state, not range-bound). */}
              <section aria-label="Pipeline right now" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  { label: 'Open jobs', value: s.open, to: '/app/jobs' },
                  { label: 'Awaiting approval', value: s.awaitingApproval, to: '/app/jobs?status=estimate_sent' },
                  { label: 'In repair', value: s.inRepair, to: '/app/jobs?status=in_repair' },
                  { label: 'Ready for pickup', value: s.readyForPickup, to: '/app/jobs?status=ready_for_pickup' },
                  { label: 'Checked in today', value: s.receivedToday, to: '/app/jobs' },
                  { label: 'Pending bookings', value: s.pendingAppointments, to: '/app/appointments' },
                ].map((t) => (
                  <Link key={t.label} to={t.to} className="rounded-lg border border-zinc-200 bg-white px-4 py-3 hover:border-zinc-400">
                    <span className="block text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">{t.label}</span>
                    <span className="tnum mt-1 block font-mono text-2xl font-bold text-zinc-900">{t.value}</span>
                  </Link>
                ))}
              </section>

              <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <ChartFrame
                  title="Revenue"
                  subtitle={`Paid & invoiced totals per ${cfg.granularity}`}
                  dim={dim}
                  table={<DataTableSimple head={['Period', 'Invoices', 'Revenue']} rows={d.revenue.series.map((p) => [periodLabel(p.period, cfg.granularity), p.invoices, money(p.revenue)])} />}
                >
                  <div className="mb-5 flex flex-wrap items-end gap-x-8 gap-y-3">
                    <div>
                      <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Total revenue</p>
                      <p className="text-5xl leading-tight font-bold tracking-tight text-zinc-900">{money(d.revenue.total)}</p>
                    </div>
                    <dl className="grid grid-cols-3 gap-x-6 gap-y-1 pb-1.5 text-sm">
                      <dt className="text-zinc-500">Labour</dt>
                      <dt className="text-zinc-500">Parts</dt>
                      <dt className="text-zinc-500">Avg invoice</dt>
                      <dd className="tnum font-mono font-semibold">{compactMoney(d.revenue.labor)}</dd>
                      <dd className="tnum font-mono font-semibold">{compactMoney(d.revenue.parts)}</dd>
                      <dd className="tnum font-mono font-semibold">{compactMoney(d.revenue.averageInvoice)}</dd>
                    </dl>
                  </div>
                  <ColumnChart data={series} format={compactMoney} label={`Revenue per ${cfg.granularity}, ${cfg.label.toLowerCase()}`} />
                  {d.revenue.outstanding > 0 && (
                    <p className="mt-4 text-[13px] text-zinc-600">
                      <Link to="/app/invoices?status=unpaid" className="font-semibold text-zinc-900 underline-offset-2 hover:underline">
                        {money(d.revenue.outstanding)} outstanding
                      </Link>{' '}
                      across {d.revenue.unpaidInvoices} unpaid invoice{d.revenue.unpaidInvoices === 1 ? '' : 's'}.
                    </p>
                  )}
                </ChartFrame>

                <Panel title="Jobs by stage" subtitle="Current pipeline">
                  <ul className="space-y-2">
                    {JOB_FLOW.filter((st) => st !== 'closed').map((st) => (
                      <li key={st} className="flex items-center justify-between gap-2">
                        <StatusBadge status={st} />
                        <span className="tnum font-mono text-sm font-semibold">{s.counts[st] ?? 0}</span>
                      </li>
                    ))}
                    <li className="flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 text-sm text-zinc-600">
                      Closed today <span className="tnum font-mono font-semibold text-zinc-900">{s.closedToday}</span>
                    </li>
                  </ul>
                </Panel>
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                <ChartFrame title="Top services" subtitle="Jobs opened in range" dim={dim} table={<DataTableSimple head={['Service', 'Jobs']} rows={d.topServices.map((t) => [t.name, t.jobs])} />}>
                  <BarList data={d.topServices.map((t) => ({ key: t.name, label: t.name, value: t.jobs }))} />
                </ChartFrame>
                <ChartFrame title="Most-used parts" subtitle="Units consumed in range" dim={dim} table={<DataTableSimple head={['Part', 'SKU', 'Units', 'Jobs']} rows={d.topParts.map((p) => [p.name, p.sku, p.qty, p.jobs])} />}>
                  <BarList data={d.topParts.map((p) => ({ key: p._id, label: p.name, value: p.qty }))} detail={(x) => { const p = d.topParts.find((t) => t._id === x.key); return p ? `${p.sku} · ${p.jobs} job${p.jobs === 1 ? '' : 's'} · ${p.stockQty} in stock` : null; }} />
                </ChartFrame>
              </div>

              <div className="grid gap-5 lg:grid-cols-3">
                <ChartFrame
                  title="Turnaround"
                  subtitle={`${d.turnaround.closedJobs} jobs closed in range`}
                  dim={dim}
                  table={<DataTableSimple head={['Service', 'Jobs', 'Avg hours']} rows={d.turnaround.byService.map((t) => [t.name, t.jobs, num(t.averageHours, 1)])} />}
                >
                  <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Average intake → close</p>
                  <p className="text-3xl font-bold tracking-tight">{d.turnaround.closedJobs ? hours(d.turnaround.averageHours) : '—'}</p>
                  {d.turnaround.closedJobs > 0 && (
                    <p className="mb-4 text-[13px] text-zinc-500">
                      Fastest {hours(d.turnaround.fastestHours)} · slowest {hours(d.turnaround.slowestHours)}
                    </p>
                  )}
                  <BarList data={d.turnaround.byService.slice(0, 5).map((t) => ({ key: t.name, label: t.name, value: t.averageHours }))} format={(n) => hours(n)} />
                </ChartFrame>

                <ChartFrame
                  title="Customer rating"
                  subtitle={`${d.feedback.count} review${d.feedback.count === 1 ? '' : 's'} (all time)`}
                  table={<DataTableSimple head={['Stars', 'Reviews']} rows={[...d.feedback.distribution].sort((a, b) => b.star - a.star).map((r) => [`${r.star} ★`, r.count])} />}
                  actions={<ButtonLink size="sm" variant="ghost" to="/app/feedback">All</ButtonLink>}
                >
                  <div className="mb-4 flex items-center gap-3">
                    <span className="text-3xl font-bold tracking-tight">{d.feedback.count ? num(d.feedback.average, 1) : '—'}</span>
                    <StarDisplay value={d.feedback.average} size="md" />
                  </div>
                  <BarList data={[...d.feedback.distribution].sort((a, b) => b.star - a.star).map((r) => ({ key: String(r.star), label: `${r.star} star${r.star === 1 ? '' : 's'}`, value: r.count }))} />
                </ChartFrame>

                <Panel title="Mechanic workload" subtitle="Open jobs now · completed in 30 days" actions={<ButtonLink size="sm" variant="ghost" to="/app/mechanics">Manage</ButtonLink>}>
                  <BarList
                    data={d.workload.map((m) => ({ key: m._id, label: m.name, value: m.openJobs }))}
                    max={Math.max(4, ...d.workload.map((m) => m.openJobs))}
                    format={(n) => `${n} open`}
                    detail={(x) => {
                      const m = d.workload.find((w) => w._id === x.key);
                      return m ? `${m.inRepair} in repair · ${m.completedLast30Days} completed (30d)` : null;
                    }}
                  />
                </Panel>
              </div>

              {d.feedback.recent.length > 0 && (
                <Panel title="Latest feedback">
                  <ul className="divide-y divide-zinc-100">
                    {d.feedback.recent.slice(0, 4).map((f) => (
                      <li key={f._id} className="py-2.5 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <StarDisplay value={f.rating} />
                          <span className="font-medium">{refName(f.customerId)}</span>
                          <span className="text-[12px] text-zinc-500">{relative(f.createdAt)}</span>
                        </div>
                        {f.comment && <p className="mt-1 text-sm text-zinc-700">“{f.comment}”</p>}
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}
