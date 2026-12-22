import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Badge, Plate } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { Alert, EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ApiError, api, errorMessage } from '../../lib/api';
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_TONE } from '../../lib/constants';
import { dateKeyLabel, relative, toDateKey, vehicleName } from '../../lib/format';
import type { Appointment, AppointmentStatus, Availability, Paged } from '../../lib/types';

type Filter = AppointmentStatus | 'all';
type Action = { kind: 'confirm' | 'reject' | 'reschedule'; appt: Appointment };

function DecisionDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [dateKey, setDateKey] = useState(action.appt.dateKey);
  const [slot, setSlot] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const avail = useQuery({ queryKey: ['availability', dateKey], queryFn: () => api.get<Availability>('/appointments/availability', { date: dateKey }), enabled: action.kind === 'reschedule' && Boolean(dateKey) });

  const m = useMutation({
    mutationFn: () => {
      const id = action.appt._id;
      if (action.kind === 'confirm') return api.patch(`/appointments/${id}/confirm`, { adminNote: note });
      if (action.kind === 'reject') return api.patch(`/appointments/${id}/reject`, { adminNote: note });
      return api.patch(`/appointments/${id}/reschedule`, { dateKey, slot, adminNote: note });
    },
    onSuccess: () => {
      toast.success(action.kind === 'confirm' ? 'Appointment confirmed' : action.kind === 'reject' ? 'Request declined' : 'Appointment rescheduled', 'The customer has been notified.');
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors({ ...e.fields, ...(e.fields.adminNote ? { note: e.fields.adminNote } : {}) });
        setFormError(e.message);
      } else setFormError(errorMessage(e));
    },
  });
  const submit = () => {
    const e: Record<string, string> = {};
    if (action.kind === 'reject' && note.trim().length < 3) e.note = 'Tell the customer why';
    if (action.kind === 'reschedule' && !slot) e.slot = 'Choose a new time';
    setErrors(e);
    if (!Object.keys(e).length) m.mutate();
  };
  const titles = { confirm: 'Confirm appointment', reject: 'Decline request', reschedule: 'Reschedule appointment' };
  return (
    <Modal
      open
      onClose={onClose}
      title={titles[action.kind]}
      description={`${action.appt.customerId.name} · ${action.appt.vehicleId.plateNumber} · ${dateKeyLabel(action.appt.dateKey)} ${action.appt.slot}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button variant={action.kind === 'reject' ? 'danger' : 'primary'} loading={m.isPending} onClick={submit}>
            {titles[action.kind]}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {formError && <Alert>{formError}</Alert>}
        {action.kind === 'reschedule' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New date" error={errors.dateKey}>
              {(p) => <Input {...p} type="date" min={toDateKey(new Date())} value={dateKey} onChange={(e) => (setDateKey(e.target.value), setSlot(''))} />}
            </Field>
            <Field label="New time" error={errors.slot} hint={avail.data?.closed ? 'Workshop closed this day' : undefined}>
              {(p) => (
                <Select {...p} value={slot} onChange={(e) => setSlot(e.target.value)} disabled={!avail.data || avail.data.closed}>
                  <option value="">{avail.isFetching ? 'Loading…' : 'Choose…'}</option>
                  {avail.data?.slots.map((s) => (
                    <option key={s.slot} value={s.slot} disabled={!s.available}>
                      {s.slot} — {s.past ? 'passed' : s.available ? `${s.remaining} left` : 'full'}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        )}
        <Field label={action.kind === 'reject' ? 'Reason (sent to customer)' : 'Note to customer (optional)'} error={errors.note} required={action.kind === 'reject'}>
          {(p) => <Textarea {...p} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

/** FR-3.1 (customer list) / FR-3.3 + FR-3.4 (admin decisions & check-in). */
export default function AppointmentsPage() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const [params, setParams] = useSearchParams();
  const filter = (params.get('status') as Filter) ?? (isAdmin ? 'pending' : 'all');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Action | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();

  const q = useQuery({
    queryKey: ['appointments', 'list', filter, page],
    queryFn: () => api.get<Paged<Appointment>>('/appointments', { status: filter === 'all' ? undefined : filter, page, limit: 15 }),
    placeholderData: keepPreviousData,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.patch(`/appointments/${id}/cancel`),
    onSuccess: () => {
      toast.success('Appointment cancelled');
      void qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (e) => toast.error('Could not cancel', errorMessage(e)),
  });
  const convert = useMutation({
    mutationFn: (id: string) => api.post<{ job: { _id: string; roNumber: string } }>(`/appointments/${id}/convert`),
    onSuccess: (d) => {
      toast.success(`Checked in as ${d.job.roNumber}`);
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      navigate(`/app/jobs/${d.job._id}`);
    },
    onError: (e) => toast.error('Check-in failed', errorMessage(e)),
  });

  const actions = (a: Appointment) => {
    if (isAdmin) {
      return (
        <div className="flex flex-wrap justify-end gap-1.5">
          {a.status === 'pending' && (
            <Button size="sm" onClick={() => setAction({ kind: 'confirm', appt: a })}>
              Confirm
            </Button>
          )}
          {a.status === 'confirmed' && (
            <Button size="sm" loading={convert.isPending && convert.variables === a._id} onClick={() => convert.mutate(a._id)}>
              Check in
            </Button>
          )}
          {(a.status === 'pending' || a.status === 'confirmed') && (
            <>
              <Button size="sm" variant="secondary" onClick={() => setAction({ kind: 'reschedule', appt: a })}>
                Reschedule
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAction({ kind: 'reject', appt: a })}>
                Decline
              </Button>
            </>
          )}
          {a.status === 'converted' && a.jobCardId && (
            <ButtonLink size="sm" variant="secondary" to={`/app/jobs/${a.jobCardId}`}>
              Open job
            </ButtonLink>
          )}
        </div>
      );
    }
    if (a.status === 'pending' || a.status === 'confirmed') {
      return (
        <Button size="sm" variant="ghost" loading={cancel.isPending && cancel.variables === a._id} onClick={() => window.confirm('Cancel this appointment?') && cancel.mutate(a._id)}>
          Cancel
        </Button>
      );
    }
    if (a.status === 'converted' && a.jobCardId) {
      return (
        <ButtonLink size="sm" variant="secondary" to={`/app/jobs/${a.jobCardId}`}>
          Track job
        </ButtonLink>
      );
    }
    return null;
  };

  const filters: { value: Filter; label: string }[] = [
    { value: 'pending', label: 'Pending' },
    { value: 'confirmed', label: 'Confirmed' },
    { value: 'converted', label: 'Checked in' },
    { value: 'rejected', label: 'Declined' },
    { value: 'cancelled', label: 'Cancelled' },
    { value: 'all', label: 'All' },
  ];

  return (
    <div>
      <PageHeader
        title="Appointments"
        subtitle={isAdmin ? 'Confirm, reschedule or decline requests. Confirmed bookings are checked in automatically on the day.' : 'Your service bookings.'}
        actions={!isAdmin && <ButtonLink to="/app/book" icon={<CalendarPlus className="size-4" />}>Book a service</ButtonLink>}
      />
      <div className="mb-4">
        <Segmented label="Filter appointments" value={filter} onChange={(v) => (setParams({ status: v }), setPage(1))} options={isAdmin ? filters : [filters[5]!, ...filters.slice(0, 5)]} />
      </div>
      <Panel bodyClassName="p-0">
        <QueryView query={q}>
          {(d) => (
            <>
              <DataTable
                rows={d.items}
                rowKey={(a) => a._id}
                dim={q.isPlaceholderData}
                empty={<EmptyState title="No appointments here" message={filter === 'pending' && isAdmin ? 'New customer requests will appear here in real time.' : undefined} />}
                mobileTitle={(a) => (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">
                      {dateKeyLabel(a.dateKey)} · <span className="font-mono">{a.slot}</span>
                    </span>
                    <Badge tone={APPOINTMENT_TONE[a.status]}>{APPOINTMENT_STATUS_LABEL[a.status]}</Badge>
                  </div>
                )}
                columns={[
                  { key: 'when', header: 'When', hideOnMobile: true, cell: (a) => <span className="font-medium whitespace-nowrap">{dateKeyLabel(a.dateKey)} · <span className="font-mono">{a.slot}</span></span> },
                  ...(isAdmin ? [{ key: 'customer', header: 'Customer', cell: (a: Appointment) => <span>{a.customerId.name}<span className="block font-mono text-[12px] text-zinc-500">{a.customerId.phone}</span></span> }] : []),
                  { key: 'vehicle', header: 'Vehicle', cell: (a) => <span className="inline-flex flex-wrap items-center justify-end gap-2 md:justify-start"><Plate size="sm">{a.vehicleId.plateNumber}</Plate><span className="hidden text-zinc-600 lg:inline">{vehicleName(a.vehicleId)}</span></span> },
                  { key: 'service', header: 'Service', cell: (a) => <span>{a.serviceCategoryName}{a.notes && <span className="block max-w-xs truncate text-[12px] text-zinc-500" title={a.notes}>{a.notes}</span>}</span> },
                  { key: 'status', header: 'Status', hideOnMobile: true, cell: (a) => <span><Badge tone={APPOINTMENT_TONE[a.status]}>{APPOINTMENT_STATUS_LABEL[a.status]}</Badge>{a.adminNote && <span className="mt-1 block max-w-[14rem] truncate text-[12px] text-zinc-500" title={a.adminNote}>{a.adminNote}</span>}</span> },
                  ...(isAdmin ? [{ key: 'requested', header: 'Requested', hideOnMobile: true, cell: (a: Appointment) => <span className="text-zinc-500">{relative(a.createdAt)}</span> }] : []),
                  { key: 'actions', header: '', align: 'right' as const, cell: actions },
                ]}
              />
              <Pagination page={page} limit={d.limit} total={d.total} onPage={setPage} />
            </>
          )}
        </QueryView>
      </Panel>
      {action && <DecisionDialog action={action} onClose={() => setAction(null)} />}
    </div>
  );
}
