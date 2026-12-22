import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Badge, Plate, StatusBadge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { Input, Select } from '../../components/ui/Field';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { JOB_FLOW, PRIORITY_LABEL, PRIORITY_TONE, STATUS_LABEL } from '../../lib/constants';
import { date, relative, vehicleName } from '../../lib/format';
import type { JobListItem, JobStatus, Mechanic, Paged } from '../../lib/types';

type Scope = 'open' | 'closed' | 'all';

/** FR-4 / FR-5 — job board with scope, status, mechanic and free-text filters (all in one row). */
export default function JobsList() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const scope = (params.get('scope') as Scope | null) ?? 'open';
  const status = (params.get('status') as JobStatus | null) ?? '';
  const mechanicId = params.get('mechanic') ?? '';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [debounced, setDebounced] = useState(search);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => (setDebounced(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
    setPage(1);
  };

  const mechanics = useQuery({ queryKey: ['mechanics'], queryFn: () => api.get<{ mechanics: Mechanic[] }>('/users/mechanics'), enabled: isAdmin, staleTime: 60_000 });
  const q = useQuery({
    queryKey: ['jobs', 'board', scope, status, mechanicId, debounced, page],
    queryFn: () =>
      api.get<Paged<JobListItem>>('/jobs', {
        scope: status ? undefined : scope,
        status: status || undefined,
        mechanicId: mechanicId || undefined,
        search: debounced || undefined,
        page,
        limit: 20,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader
        title={isAdmin ? 'Job cards' : 'My jobs'}
        subtitle={isAdmin ? 'Every repair order in the workshop. Updates arrive live.' : 'Jobs assigned to you, highest priority first.'}
        actions={isAdmin && <ButtonLink to="/app/jobs/new" icon={<Plus className="size-4" />}>New job card</ButtonLink>}
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Segmented
          label="Scope"
          value={status ? ('all' as Scope) : scope}
          onChange={(v) => update({ scope: v === 'open' ? '' : v, status: '' })}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'closed', label: 'Closed' },
            { value: 'all', label: 'All' },
          ]}
        />
        <div className="grid flex-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
          <label className="block">
            <span className="sr-only">Status</span>
            <Select value={status} onChange={(e) => update({ status: e.target.value })}>
              <option value="">Any status</option>
              {[...JOB_FLOW, 'cancelled' as const].map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </label>
          {isAdmin && (
            <label className="block">
              <span className="sr-only">Mechanic</span>
              <Select value={mechanicId} onChange={(e) => update({ mechanic: e.target.value })}>
                <option value="">All mechanics</option>
                {mechanics.data?.mechanics.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="relative block">
            <span className="sr-only">Search jobs</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <Input className="pl-9" placeholder="RO, plate or customer…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
      </div>

      <Panel bodyClassName="p-0">
        <QueryView query={q}>
          {(d) => (
            <>
              <DataTable
                rows={d.items}
                rowKey={(j) => j._id}
                dim={q.isPlaceholderData}
                onRowClick={(j) => navigate(`/app/jobs/${j._id}`)}
                empty={<EmptyState title="No jobs match" message={debounced || status || mechanicId ? 'Try clearing a filter.' : scope === 'open' ? 'Nothing in the workshop right now.' : undefined} />}
                mobileTitle={(j) => (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <Plate size="sm">{j.vehicleId.plateNumber}</Plate>
                      <span className="truncate font-mono text-[13px] text-zinc-500">{j.roNumber}</span>
                    </span>
                    <StatusBadge status={j.status} />
                  </div>
                )}
                columns={[
                  {
                    key: 'ro',
                    header: 'RO',
                    hideOnMobile: true,
                    cell: (j) => (
                      <span className="flex flex-col items-start gap-1">
                        <span className="font-mono font-semibold whitespace-nowrap">{j.roNumber}</span>
                        {j.priority !== 'normal' && <Badge tone={PRIORITY_TONE[j.priority]}>{PRIORITY_LABEL[j.priority]}</Badge>}
                      </span>
                    ),
                  },
                  {
                    key: 'vehicle',
                    header: 'Vehicle',
                    hideOnMobile: true,
                    cell: (j) => (
                      <span className="flex flex-col gap-1">
                        <Plate size="sm">{j.vehicleId.plateNumber}</Plate>
                        <span className="text-[12px] text-zinc-500">{vehicleName(j.vehicleId)}</span>
                      </span>
                    ),
                  },
                  { key: 'service', header: 'Service', cell: (j) => <span>{j.serviceCategoryName || 'General'}<span className="block max-w-[16rem] truncate text-[12px] text-zinc-500">{j.reportedIssues[0]}</span></span> },
                  ...(isAdmin ? [{ key: 'customer', header: 'Customer', cell: (j: JobListItem) => j.customerId.name }] : []),
                  { key: 'mech', header: 'Mechanics', cell: (j) => (j.assignedMechanicIds.length ? j.assignedMechanicIds.map((m) => m.name.split(' ')[0]).join(', ') : <span className="text-zinc-400">Unassigned</span>) },
                  { key: 'priority', header: 'Priority', className: 'md:hidden', cell: (j) => <Badge tone={PRIORITY_TONE[j.priority]}>{PRIORITY_LABEL[j.priority]}</Badge> },
                  {
                    key: 'status',
                    header: 'Status',
                    cell: (j) => (
                      <span className="flex flex-col items-end gap-1 md:items-start">
                        <span className="hidden md:inline-flex">
                          <StatusBadge status={j.status} />
                        </span>
                        <span className="text-[12px] whitespace-nowrap text-zinc-500" title={date(j.statusChangedAt)}>
                          {relative(j.statusChangedAt)}
                        </span>
                      </span>
                    ),
                  },
                ]}
              />
              <Pagination page={page} limit={d.limit} total={d.total} onPage={setPage} />
            </>
          )}
        </QueryView>
      </Panel>
    </div>
  );
}
