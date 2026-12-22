import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleAlert, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { AssignPanel } from '../../components/job/AssignPanel';
import { DviPanel } from '../../components/job/DviPanel';
import { EstimatesPanel } from '../../components/job/EstimatesPanel';
import { FeedbackPanel } from '../../components/job/FeedbackPanel';
import { InvoicePanel } from '../../components/job/InvoicePanel';
import { NotesPanel } from '../../components/job/NotesPanel';
import { PhotosPanel } from '../../components/job/PhotosPanel';
import { StatusStepper } from '../../components/job/StatusStepper';
import { StatusTimeline } from '../../components/job/StatusTimeline';
import { TransitionPanel } from '../../components/job/TransitionPanel';
import { Badge, Plate, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { DefinitionList, Panel } from '../../components/ui/Panel';
import { Alert, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { useJobSubscription } from '../../context/SocketContext';
import { useToast } from '../../context/ToastContext';
import { useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { PAYMENT_METHOD_LABEL, PRIORITY_LABEL, PRIORITY_TONE } from '../../lib/constants';
import { date, dateTime, money, num, toDateKey, vehicleName } from '../../lib/format';
import type { Job, JobDetail, PaymentMethod, Priority } from '../../lib/types';

function EditDetails({ job, open, onClose }: { job: Job; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const form = useForm(
    {
      priority: job.priority,
      promisedAt: job.promisedAt ? toDateKey(new Date(job.promisedAt)) : '',
      advanceAmount: String(job.advanceAmount ?? 0),
      advanceMethod: (job.advanceMethod ?? '') as PaymentMethod | '',
    },
    (v) => ({
      advanceAmount: !(Number(v.advanceAmount) >= 0) ? 'Enter 0 or more' : '',
      advanceMethod: Number(v.advanceAmount) > 0 && !v.advanceMethod ? 'Select how the deposit was paid' : '',
    }),
  );
  const m = useMutation({
    mutationFn: () =>
      api.patch(`/jobs/${job._id}`, {
        priority: form.values.priority,
        promisedAt: form.values.promisedAt ? new Date(`${form.values.promisedAt}T17:00:00`).toISOString() : null,
        advanceAmount: Number(form.values.advanceAmount),
        advanceMethod: form.values.advanceMethod || null,
      }),
    onSuccess: () => {
      toast.success('Job details updated');
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
      onClose();
    },
    onError: form.applyServerError,
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit job details"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => form.check() && m.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {form.formError && (
          <div className="sm:col-span-2">
            <Alert>{form.formError}</Alert>
          </div>
        )}
        <Field label="Priority">
          {(p) => (
            <Select {...p} value={form.values.priority} onChange={(e) => form.set('priority', e.target.value as Priority)}>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Promised by" error={form.errors.promisedAt}>
          {(p) => <Input {...p} type="date" value={form.values.promisedAt} onChange={(e) => form.set('promisedAt', e.target.value)} />}
        </Field>
        <Field label="Deposit taken" error={form.errors.advanceAmount} hint="Deducted from the final invoice">
          {(p) => <Input {...p} inputMode="decimal" className="tnum" value={form.values.advanceAmount} onChange={(e) => form.set('advanceAmount', e.target.value)} />}
        </Field>
        <Field label="Deposit method" error={form.errors.advanceMethod}>
          {(p) => (
            <Select {...p} value={form.values.advanceMethod} onChange={(e) => form.set('advanceMethod', e.target.value as PaymentMethod | '')}>
              <option value="">—</option>
              {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  );
}

export default function JobDetailPage() {
  const { id = '' } = useParams();
  const user = useUser();
  const live = useJobSubscription(id);
  const [editing, setEditing] = useState(false);
  // FR-5.3 — state always comes from the API (MongoDB); sockets only trigger refetches.
  const q = useQuery({ queryKey: ['job', id], queryFn: () => api.get<JobDetail>(`/jobs/${id}`), enabled: Boolean(id) });
  const back = user.role === 'customer' ? '/app' : '/app/jobs';

  return (
    <div>
      <Link to={back} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> {user.role === 'customer' ? 'Back to overview' : 'Back to job cards'}
      </Link>
      <QueryView query={q} loadingLabel="Loading job card…">
        {(d) => {
          const { job } = d;
          const staff = user.role !== 'customer';
          const awaiting = d.estimates.filter((e) => e.status === 'sent');
          const finished = job.status === 'closed' || job.status === 'cancelled';
          return (
            <div className="space-y-5">
              <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-mono text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">{job.roNumber}</h1>
                    <StatusBadge status={job.status} />
                    {job.priority !== 'normal' && <Badge tone={PRIORITY_TONE[job.priority]}>{PRIORITY_LABEL[job.priority]} priority</Badge>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-zinc-600">
                    <Plate>{job.vehicleId.plateNumber}</Plate>
                    <span>{vehicleName(job.vehicleId)}</span>
                    <span aria-hidden>·</span>
                    <span>{job.serviceCategoryName}</span>
                  </div>
                </div>
                <p className="text-[12px] text-zinc-500" aria-live="polite">
                  {live ? 'Live — updates appear automatically' : 'Reconnecting… showing last saved status'}
                </p>
              </header>

              {user.role === 'customer' && awaiting.length > 0 && (
                <Alert tone="warning" title="Your approval is needed">
                  {awaiting.length === 1 ? 'An estimate' : `${awaiting.length} estimates`} for {money(awaiting.reduce((s, e) => s + e.total, 0))} {awaiting.length === 1 ? 'is' : 'are'} waiting below.
                </Alert>
              )}

              <Panel>
                <StatusStepper status={job.status} logs={d.statusLog} />
              </Panel>

              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="min-w-0 space-y-5">
                  <EstimatesPanel detail={d} role={user.role} />
                  <DviPanel job={job} editable={staff && !finished} />
                  <NotesPanel job={job} role={user.role} />
                  <PhotosPanel job={job} user={user} />
                </div>
                <aside className="min-w-0 space-y-5">
                  {staff && <TransitionPanel detail={d} role={user.role} />}
                  {d.invoice && <InvoicePanel invoice={d.invoice} role={user.role} jobId={job._id} />}
                  <FeedbackPanel job={job} feedback={d.feedback} role={user.role} />
                  <Panel
                    title="Job details"
                    actions={
                      user.role === 'admin' &&
                      !finished && (
                        <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>
                          Edit
                        </Button>
                      )
                    }
                  >
                    <DefinitionList
                      items={[
                        ...(staff ? [{ label: 'Customer', value: <>{job.customerId.name}{job.customerId.phone && <span className="block font-mono text-[13px] text-zinc-600">{job.customerId.phone}</span>}</> }] : []),
                        { label: 'Checked in', value: dateTime(job.intakeDate) },
                        { label: 'Odometer', value: <span className="font-mono">{num(job.odometer)} km</span> },
                        ...(job.promisedAt ? [{ label: 'Promised by', value: date(job.promisedAt) }] : []),
                        ...(job.advanceAmount > 0 ? [{ label: 'Deposit', value: `${money(job.advanceAmount)}${job.advanceMethod ? ` · ${PAYMENT_METHOD_LABEL[job.advanceMethod]}` : ''}` }] : []),
                        ...(job.closedAt ? [{ label: 'Delivered', value: dateTime(job.closedAt) }] : []),
                      ]}
                    />
                    <div className="mt-4 border-t border-zinc-200 pt-3">
                      <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Reported issues</p>
                      <ul className="mt-1.5 space-y-1 text-sm text-zinc-800">
                        {job.reportedIssues.map((i, n) => (
                          <li key={n} className="flex gap-2">
                            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-zinc-400" aria-hidden /> <span className="break-words">{i}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </Panel>
                  {staff ? (
                    <AssignPanel job={job} editable={user.role === 'admin' && !finished} />
                  ) : (
                    job.assignedMechanicIds.length > 0 && (
                      <Panel title="Your technician">
                        <p className="text-sm text-zinc-800">{job.assignedMechanicIds.map((m) => m.name).join(', ')}</p>
                      </Panel>
                    )
                  )}
                  <Panel title="Status history" subtitle="Every change, who made it and when">
                    <StatusTimeline logs={d.statusLog} />
                  </Panel>
                </aside>
              </div>
              {editing && <EditDetails job={job} open onClose={() => setEditing(false)} />}
            </div>
          );
        }}
      </QueryView>
    </div>
  );
}
