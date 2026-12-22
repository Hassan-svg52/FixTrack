import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { BarList } from '../../components/charts/Charts';
import { Plate } from '../../components/ui/Badge';
import { Pagination } from '../../components/ui/DataTable';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { StarDisplay } from '../../components/ui/Stars';
import { EmptyState, QueryView } from '../../components/ui/States';
import { api } from '../../lib/api';
import { dateTime, num, refName, relative } from '../../lib/format';
import type { Feedback, Paged } from '../../lib/types';

interface Summary {
  average: number;
  count: number;
  distribution: { star: number; count: number }[];
}

/** FR-11.2 — customer ratings and comments. */
export default function FeedbackPage() {
  const [rating, setRating] = useState<'all' | '5' | '4' | '3' | '2' | '1'>('all');
  const [page, setPage] = useState(1);
  const summary = useQuery({ queryKey: ['analytics', 'feedback'], queryFn: () => api.get<Summary>('/analytics/feedback') });
  const q = useQuery({
    queryKey: ['feedback', rating, page],
    queryFn: () => api.get<Paged<Feedback>>('/feedback', { rating: rating === 'all' ? undefined : rating, page, limit: 15 }),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="Customer feedback" subtitle="Ratings left after vehicle pickup." />
      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Panel title="Overall">
          <QueryView query={summary}>
            {(s) => (
              <>
                <div className="mb-4 flex items-center gap-3">
                  <span className="text-4xl font-bold tracking-tight">{s.count ? num(s.average, 1) : '—'}</span>
                  <span>
                    <StarDisplay value={s.average} size="md" />
                    <span className="block text-[13px] text-zinc-500">
                      {s.count} review{s.count === 1 ? '' : 's'}
                    </span>
                  </span>
                </div>
                <BarList data={[...s.distribution].sort((a, b) => b.star - a.star).map((r) => ({ key: String(r.star), label: `${r.star} star${r.star === 1 ? '' : 's'}`, value: r.count }))} />
              </>
            )}
          </QueryView>
        </Panel>
        <div className="min-w-0">
          <div className="mb-4">
            <Segmented
              label="Filter by rating"
              value={rating}
              onChange={(v) => (setRating(v), setPage(1))}
              options={[{ value: 'all', label: 'All' }, ...(['5', '4', '3', '2', '1'] as const).map((r) => ({ value: r, label: `${r}★` }))]}
            />
          </div>
          <Panel bodyClassName="p-0">
            <QueryView query={q}>
              {(d) =>
                d.items.length === 0 ? (
                  <EmptyState title="No feedback here yet" />
                ) : (
                  <>
                    <ul className={`divide-y divide-zinc-100 ${q.isPlaceholderData ? 'opacity-60' : ''}`}>
                      {d.items.map((f) => {
                        const job = typeof f.jobCardId === 'object' ? f.jobCardId : undefined;
                        return (
                          <li key={f._id} className="px-4 py-4 sm:px-5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="flex flex-wrap items-center gap-2">
                                <StarDisplay value={f.rating} />
                                <span className="text-sm font-semibold">{refName(f.customerId)}</span>
                              </span>
                              <span className="text-[12px] text-zinc-500" title={dateTime(f.createdAt)}>
                                {relative(f.createdAt)}
                              </span>
                            </div>
                            {f.comment ? <p className="mt-2 text-sm text-zinc-800">“{f.comment}”</p> : <p className="mt-2 text-sm text-zinc-500 italic">No comment</p>}
                            <p className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-zinc-500">
                              {job && (
                                <>
                                  <Link to={`/app/jobs/${job._id}`} className="font-mono font-semibold text-zinc-800 underline-offset-2 hover:underline">
                                    {job.roNumber}
                                  </Link>
                                  {job.vehicleId && <Plate size="sm">{job.vehicleId.plateNumber}</Plate>}
                                  {job.serviceCategoryName}
                                </>
                              )}
                              {f.mechanicIds?.length ? <span>· {f.mechanicIds.map((m) => m.name).join(', ')}</span> : null}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                    <Pagination page={page} limit={d.limit} total={d.total} onPage={setPage} />
                  </>
                )
              }
            </QueryView>
          </Panel>
        </div>
      </div>
    </div>
  );
}
