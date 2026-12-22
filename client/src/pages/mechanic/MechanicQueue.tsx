import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ChevronRight, ClipboardCheck, PackageSearch, Wrench } from 'lucide-react';
import { Link } from 'react-router';
import { Badge, Plate, StatusBadge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { PageHeader, Panel, Stat } from '../../components/ui/Panel';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { PRIORITY_LABEL, PRIORITY_TONE, STATUS_HINT } from '../../lib/constants';
import { dateTime, relative, vehicleName } from '../../lib/format';
import type { JobListItem, JobStatus, Paged } from '../../lib/types';

/** What the mechanic should do next at each stage. */
const NEXT_STEP: Partial<Record<JobStatus, string>> = {
  received: 'Inspect the vehicle and complete the DVI checklist',
  diagnosed: 'Waiting for the service advisor to send the estimate',
  estimate_sent: 'Waiting for customer approval — do not start work',
  approved: 'Approved — start the repair',
  in_repair: 'Log parts used, then send to quality check',
  quality_check: 'Road-test and confirm; mark ready for pickup',
  ready_for_pickup: 'Done — awaiting customer collection',
};

function QueueCard({ job }: { job: JobListItem }) {
  const actionable = ['received', 'approved', 'in_repair', 'quality_check'].includes(job.status);
  return (
    <Link
      to={`/app/jobs/${job._id}`}
      className={clsx('group block rounded-lg border bg-white p-4 transition-colors hover:border-zinc-500', actionable ? 'border-zinc-300' : 'border-zinc-200 opacity-80')}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Plate size="sm">{job.vehicleId.plateNumber}</Plate>
            <span className="font-mono text-[13px] text-zinc-500">{job.roNumber}</span>
            {job.priority !== 'normal' && <Badge tone={PRIORITY_TONE[job.priority]}>{PRIORITY_LABEL[job.priority]}</Badge>}
          </div>
          <p className="mt-1.5 truncate text-sm font-semibold text-zinc-900">
            {vehicleName(job.vehicleId)} · {job.serviceCategoryName || 'General'}
          </p>
        </div>
        <StatusBadge status={job.status} />
      </div>
      <ul className="mt-3 space-y-1 text-[13px] text-zinc-700">
        {job.reportedIssues.slice(0, 2).map((i, n) => (
          <li key={n} className="truncate">
            — {i}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-[12px]">
        <span className={clsx('font-medium', actionable ? 'text-zinc-900' : 'text-zinc-500')}>{NEXT_STEP[job.status] ?? STATUS_HINT[job.status]}</span>
        <ChevronRight className="size-4 shrink-0 text-zinc-400 group-hover:text-zinc-900" />
      </div>
      <p className="mt-1 text-[12px] text-zinc-500">
        In stage {relative(job.statusChangedAt).replace(' ago', '')}
        {job.promisedAt && <> · promised {dateTime(job.promisedAt)}</>}
      </p>
    </Link>
  );
}

/** FR-5.1 — the mechanic's queue: assigned open jobs, most urgent first. */
export default function MechanicQueue() {
  const user = useUser();
  const q = useQuery({ queryKey: ['jobs', 'queue'], queryFn: () => api.get<Paged<JobListItem>>('/jobs', { scope: 'open', limit: 50 }) });
  const items = q.data?.items ?? [];
  const toDo = items.filter((j) => ['received', 'approved', 'in_repair', 'quality_check'].includes(j.status));
  const waiting = items.filter((j) => !toDo.includes(j));

  return (
    <div>
      <PageHeader
        title={`Queue — ${user.name.split(' ')[0]}`}
        subtitle="Your assigned jobs. New assignments and approvals appear instantly."
        actions={
          <ButtonLink variant="secondary" to="/app/inventory" icon={<PackageSearch className="size-4" />}>
            Parts lookup
          </ButtonLink>
        }
      />
      <QueryView query={q}>
        {() => (
          <>
            <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Assigned" value={items.length} />
              <Stat label="To inspect" value={items.filter((j) => j.status === 'received').length} />
              <Stat label="Ready to repair" value={items.filter((j) => j.status === 'approved').length} emphasis={items.some((j) => j.status === 'approved')} />
              <Stat label="In repair / QC" value={items.filter((j) => j.status === 'in_repair' || j.status === 'quality_check').length} />
            </div>
            {items.length === 0 ? (
              <Panel>
                <EmptyState icon={<Wrench className="size-6" />} title="No jobs assigned" message="When the service advisor assigns you a job it will appear here and you'll get a notification." />
              </Panel>
            ) : (
              <div className="space-y-6">
                <section aria-labelledby="todo-h">
                  <h2 id="todo-h" className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
                    <ClipboardCheck className="size-4" /> Needs you <span className="font-mono text-zinc-500">{toDo.length}</span>
                  </h2>
                  {toDo.length ? (
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {toDo.map((j) => (
                        <QueueCard key={j._id} job={j} />
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-500">Nothing actionable — everything is waiting on approval or pickup.</p>
                  )}
                </section>
                {waiting.length > 0 && (
                  <section aria-labelledby="wait-h">
                    <h2 id="wait-h" className="mb-3 text-sm font-semibold text-zinc-900">
                      Waiting on others <span className="font-mono text-zinc-500">{waiting.length}</span>
                    </h2>
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {waiting.map((j) => (
                        <QueueCard key={j._id} job={j} />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </QueryView>
    </div>
  );
}
