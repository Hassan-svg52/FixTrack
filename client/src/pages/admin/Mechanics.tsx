import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { BarList, ChartFrame, DataTableSimple } from '../../components/charts/Charts';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable } from '../../components/ui/DataTable';
import { Field, Input } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { Alert, EmptyState, QueryView } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { isEmail, isPhone, useForm } from '../../hooks/useForm';
import { api, errorMessage } from '../../lib/api';
import type { Mechanic } from '../../lib/types';
import { passwordProblem } from '../../lib/validation';

interface Perf {
  granularity: 'week' | 'month';
  mechanics: { mechanicId: string; name: string; total: number; periods: { period: string; jobs: number }[] }[];
}

function MechanicDialog({ mechanic, onClose }: { mechanic?: Mechanic; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing = Boolean(mechanic);
  const f = useForm(
    { name: mechanic?.name ?? '', email: mechanic?.email ?? '', phone: mechanic?.phone ?? '', specialization: mechanic?.specialization ?? '', password: '' },
    (v) => ({
      name: v.name.trim().length < 2 ? 'Enter the full name' : undefined,
      email: !editing && !isEmail(v.email) ? 'Enter a valid email address' : undefined,
      phone: !isPhone(v.phone) ? 'Enter a valid phone number' : undefined,
      password: !editing ? passwordProblem(v.password) || undefined : undefined,
    }),
  );
  const m = useMutation({
    mutationFn: () =>
      editing
        ? api.patch(`/users/mechanics/${mechanic!._id}`, { name: f.values.name, phone: f.values.phone, specialization: f.values.specialization })
        : api.post('/users/mechanics', f.values),
    onSuccess: () => {
      toast.success(editing ? 'Mechanic updated' : 'Mechanic account created', editing ? undefined : 'Share the temporary password securely.');
      void qc.invalidateQueries({ queryKey: ['mechanics'] });
      onClose();
    },
    onError: f.applyServerError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? `Edit ${mechanic!.name}` : 'Add mechanic'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => f.check() && m.mutate()}>
            {editing ? 'Save' : 'Create account'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {f.formError && <Alert>{f.formError}</Alert>}
        <Field label="Full name" error={f.errors.name} required>
          {(p) => <Input {...p} value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />}
        </Field>
        {!editing && (
          <Field label="Email (sign-in)" error={f.errors.email} required>
            {(p) => <Input {...p} type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} />}
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" error={f.errors.phone} required>
            {(p) => <Input {...p} type="tel" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} />}
          </Field>
          <Field label="Specialization" error={f.errors.specialization}>
            {(p) => <Input {...p} placeholder="e.g. Brakes & suspension" value={f.values.specialization} onChange={(e) => f.set('specialization', e.target.value)} />}
          </Field>
        </div>
        {!editing && (
          <Field label="Temporary password" hint="They can change it from their profile" error={f.errors.password} required>
            {(p) => <Input {...p} type="password" autoComplete="new-password" value={f.values.password} onChange={(e) => f.set('password', e.target.value)} />}
          </Field>
        )}
      </div>
    </Modal>
  );
}

/** FR-2.3 / FR-11.3 — staff roster, workload and completed-jobs performance. */
export default function Mechanics() {
  const qc = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<{ mechanic?: Mechanic } | null>(null);
  const [period, setPeriod] = useState<'30' | '90' | '365'>('90');
  const list = useQuery({ queryKey: ['mechanics', 'all'], queryFn: () => api.get<{ mechanics: Mechanic[] }>('/users/mechanics', { all: 'true' }) });
  const range = useMemo(() => {
    const from = new Date();
    from.setDate(from.getDate() - Number(period));
    return { from: from.toISOString(), to: new Date().toISOString(), granularity: period === '365' ? 'month' : 'week' };
  }, [period]);
  const perf = useQuery({ queryKey: ['analytics', 'mechanics', period], queryFn: () => api.get<Perf>('/analytics/mechanics', range), placeholderData: keepPreviousData });

  const toggle = useMutation({
    mutationFn: (m: Mechanic) => api.patch(`/users/mechanics/${m._id}`, { isActive: !m.isActive }),
    onSuccess: (_d, m) => {
      toast.success(m.isActive ? `${m.name} deactivated` : `${m.name} reactivated`, m.isActive ? 'Their sessions were signed out.' : undefined);
      void qc.invalidateQueries({ queryKey: ['mechanics'] });
    },
    onError: (e) => toast.error('Could not update', errorMessage(e)),
  });

  return (
    <div>
      <PageHeader title="Mechanics" subtitle="Accounts, current workload and completed jobs." actions={<Button icon={<UserPlus className="size-4" />} onClick={() => setDialog({})}>Add mechanic</Button>} />
      <div className="space-y-5">
        <Panel bodyClassName="p-0">
          <QueryView query={list}>
            {(d) => (
              <DataTable
                rows={d.mechanics}
                rowKey={(m) => m._id}
                empty={<EmptyState title="No mechanics yet" />}
                mobileTitle={(m) => (
                  <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                    {m.name}
                    {!m.isActive && <Badge tone="muted">Inactive</Badge>}
                  </span>
                )}
                columns={[
                  { key: 'name', header: 'Name', hideOnMobile: true, cell: (m) => <span className="font-medium">{m.name}{!m.isActive && <Badge tone="muted" className="ml-2">Inactive</Badge>}<span className="block text-[12px] font-normal text-zinc-500">{m.email}</span></span> },
                  { key: 'spec', header: 'Specialization', cell: (m) => m.specialization || '—' },
                  { key: 'open', header: 'Open jobs', align: 'right', cell: (m) => <Link className="tnum font-mono underline-offset-2 hover:underline" to={`/app/jobs?mechanic=${m._id}`}>{m.openJobs}</Link> },
                  { key: 'repair', header: 'In repair', align: 'right', cell: (m) => <span className="tnum font-mono">{m.inRepair}</span> },
                  { key: 'done', header: 'Done (30d)', align: 'right', cell: (m) => <span className="tnum font-mono">{m.completedLast30Days}</span> },
                  {
                    key: 'actions',
                    header: '',
                    align: 'right',
                    cell: (m) => (
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => setDialog({ mechanic: m })}>
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant={m.isActive ? 'ghost' : 'secondary'}
                          loading={toggle.isPending && toggle.variables?._id === m._id}
                          onClick={() => (!m.isActive || window.confirm(`Deactivate ${m.name}? They will be signed out and cannot be assigned new jobs.`)) && toggle.mutate(m)}
                        >
                          {m.isActive ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </QueryView>
        </Panel>

        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Performance range" value={period} onChange={setPeriod} options={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '12 months' }]} />
        </div>
        <QueryView query={perf}>
          {(p) => (
            <ChartFrame
              title="Jobs completed"
              subtitle="Closed jobs credited to each mechanic"
              dim={perf.isFetching && perf.isPlaceholderData}
              table={<DataTableSimple head={['Mechanic', ...(p.mechanics[0]?.periods.length ? ['Periods active'] : []), 'Jobs']} rows={p.mechanics.map((m) => [m.name, ...(p.mechanics[0]?.periods.length ? [m.periods.length] : []), m.total])} />}
            >
              <BarList data={p.mechanics.map((m) => ({ key: m.mechanicId, label: m.name, value: m.total }))} format={(n) => `${n} job${n === 1 ? '' : 's'}`} />
            </ChartFrame>
          )}
        </QueryView>
      </div>
      {dialog && <MechanicDialog mechanic={dialog.mechanic} onClose={() => setDialog(null)} />}
    </div>
  );
}
