import { useMutation, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Search, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Plate, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Spinner } from '../../components/ui/Spinner';
import { Alert } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { isEmail, isPhone, useForm } from '../../hooks/useForm';
import { usePublicShop } from '../../hooks/useShop';
import { ApiError, api } from '../../lib/api';
import { PAYMENT_METHOD_LABEL, PRIORITY_LABEL } from '../../lib/constants';
import { date, num, vehicleName } from '../../lib/format';
import type { HistoryEntry, JobStatus, Mechanic, Paged, PaymentMethod, PersonLite, Priority, User, Vehicle } from '../../lib/types';
import { VehicleForm } from '../customer/VehicleForm';

interface Lookup {
  vehicle: Vehicle & { ownerId: PersonLite };
  history: HistoryEntry[];
  openJob: { _id: string; roNumber: string; status: JobStatus } | null;
}

/** Walk-in: pick or create the owner, then register the vehicle. */
function RegisterVehicle({ plate, onDone, onCancel }: { plate: string; onDone: (v: Vehicle) => void; onCancel: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<'find' | 'new'>('find');
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState<PersonLite | null>(null);
  const found = useQuery({
    queryKey: ['customers', 'picker', search],
    queryFn: () => api.get<Paged<User>>('/users/customers', { search, limit: 6 }),
    enabled: mode === 'find' && search.trim().length >= 2,
  });
  const f = useForm({ name: '', email: '', phone: '', address: '' }, (v) => ({
    name: v.name.trim().length < 2 ? 'Enter the customer name' : undefined,
    email: !isEmail(v.email) ? 'Enter a valid email (used for updates & invoices)' : undefined,
    phone: !isPhone(v.phone) ? 'Enter a valid phone number' : undefined,
  }));
  const create = useMutation({
    mutationFn: () => api.post<{ customer: User }>('/users/customers', f.values),
    onSuccess: (d) => {
      toast.success('Customer created', 'They will receive an email to set their password.');
      setOwner(d.customer);
    },
    onError: f.applyServerError,
  });

  if (owner) return <VehicleForm open ownerId={owner._id} initialPlate={plate} onClose={onCancel} onSaved={onDone} />;

  return (
    <Modal
      open
      onClose={onCancel}
      title={`Register ${plate.toUpperCase()}`}
      description="This plate is new to the workshop. Who owns the vehicle?"
      footer={
        mode === 'new' ? (
          <>
            <Button variant="secondary" onClick={() => setMode('find')}>
              Back
            </Button>
            <Button loading={create.isPending} onClick={() => f.check() && create.mutate()}>
              Create & continue
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )
      }
    >
      {mode === 'find' ? (
        <div className="space-y-3">
          <Field label="Existing customer" hint="Name, email, phone or another plate they own">
            {(p) => <Input {...p} autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" />}
          </Field>
          {found.isFetching && <Spinner />}
          {found.data && (
            <ul className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
              {found.data.items.length === 0 && <li className="px-3 py-3 text-sm text-zinc-500">No matching customer.</li>}
              {found.data.items.map((c) => (
                <li key={c._id}>
                  <button type="button" onClick={() => setOwner(c)} className="block w-full px-3 py-2.5 text-left hover:bg-zinc-50">
                    <span className="block text-sm font-medium">{c.name}</span>
                    <span className="block text-[12px] text-zinc-500">
                      {c.email} · <span className="font-mono">{c.phone}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="secondary" className="w-full" icon={<UserPlus className="size-4" />} onClick={() => setMode('new')}>
            New walk-in customer
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {f.formError && <Alert>{f.formError}</Alert>}
          <Field label="Full name" error={f.errors.name} required>
            {(p) => <Input {...p} autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email" error={f.errors.email} required>
              {(p) => <Input {...p} type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} />}
            </Field>
            <Field label="Phone" error={f.errors.phone} required>
              {(p) => <Input {...p} type="tel" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} />}
            </Field>
          </div>
          <Field label="Address" error={f.errors.address}>
            {(p) => <Textarea {...p} rows={2} value={f.values.address} onChange={(e) => f.set('address', e.target.value)} />}
          </Field>
        </div>
      )}
    </Modal>
  );
}

/** FR-4.1 — counter intake: plate lookup → job card with mechanics and deposit. */
export default function NewJob() {
  const navigate = useNavigate();
  const toast = useToast();
  const shop = usePublicShop();
  const mechanics = useQuery({ queryKey: ['mechanics'], queryFn: () => api.get<{ mechanics: Mechanic[] }>('/users/mechanics') });

  const [plate, setPlate] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [hit, setHit] = useState<Lookup | null>(null);

  const lookup = useMutation({
    mutationFn: (p: string) => api.get<Lookup>(`/vehicles/lookup/${encodeURIComponent(p)}`),
    onMutate: () => (setLookupError(null), setNotFound(false), setHit(null)),
    onSuccess: (d) => {
      setHit(d);
      form.set('odometer', String(d.vehicle.mileage));
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setLookupError(e instanceof Error ? e.message : 'Lookup failed');
    },
  });

  const form = useForm(
    { serviceCategoryId: '', issues: '', odometer: '', priority: 'normal' as Priority, promisedAt: '', mechanicIds: [] as string[], advanceAmount: '', advanceMethod: '' as PaymentMethod | '' },
    (v) => ({
      issues: v.issues.trim() ? undefined : 'Describe at least one reported issue',
      odometer: !/^\d+$/.test(v.odometer.trim()) ? 'Enter the odometer reading' : hit && Number(v.odometer) < hit.vehicle.mileage ? `Cannot be below last recorded ${num(hit.vehicle.mileage)}` : undefined,
      advanceAmount: v.advanceAmount && !(Number(v.advanceAmount) >= 0) ? 'Enter a valid amount' : undefined,
      advanceMethod: Number(v.advanceAmount) > 0 && !v.advanceMethod ? 'How was the deposit paid?' : undefined,
      promisedAt: v.promisedAt && new Date(v.promisedAt) < new Date() ? 'Promised time must be in the future' : undefined,
    }),
  );

  const create = useMutation({
    mutationFn: () => {
      const v = form.values;
      return api.post<{ job: { _id: string; roNumber: string } }>('/jobs', {
        vehicleId: hit!.vehicle._id,
        serviceCategoryId: v.serviceCategoryId || undefined,
        reportedIssues: v.issues.split('\n').map((s) => s.trim()).filter(Boolean),
        odometer: Number(v.odometer),
        priority: v.priority,
        promisedAt: v.promisedAt ? new Date(v.promisedAt).toISOString() : undefined,
        mechanicIds: v.mechanicIds,
        advanceAmount: Number(v.advanceAmount) || 0,
        advanceMethod: Number(v.advanceAmount) > 0 ? v.advanceMethod : undefined,
      });
    },
    onSuccess: (d) => {
      toast.success(`Job card ${d.job.roNumber} opened`, 'The customer has been notified.');
      navigate(`/app/jobs/${d.job._id}`);
    },
    onError: (e) => {
      form.applyServerError(e);
      const issues = e instanceof ApiError ? (e.fields.reportedIssues ?? Object.entries(e.fields).find(([k]) => k.startsWith('reportedIssues'))?.[1]) : undefined;
      if (issues) form.setErrors((x) => ({ ...x, issues }));
    },
  });

  const submitLookup = (e: FormEvent) => {
    e.preventDefault();
    if (plate.trim().length < 2) return setLookupError('Enter a number plate');
    lookup.mutate(plate.trim());
  };

  const toggleMechanic = (id: string, on: boolean) => form.set('mechanicIds', on ? [...form.values.mechanicIds, id] : form.values.mechanicIds.filter((m) => m !== id));

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={<Link to="/app/jobs" className="hover:underline">Job cards</Link>} title="New job card" subtitle="Start with the number plate — returning vehicles fill in automatically." />
      <div className="space-y-5">
        <Panel title="1. Vehicle">
          <form onSubmit={submitLookup} className="flex flex-col gap-2 sm:flex-row sm:items-start" noValidate>
            <Field label="Number plate" className="flex-1" error={lookupError ?? undefined}>
              {(p) => <Input {...p} mono autoFocus autoCapitalize="characters" placeholder="e.g. FTX-4821" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} />}
            </Field>
            <Button type="submit" className="sm:mt-6" loading={lookup.isPending} icon={<Search className="size-4" />}>
              Look up
            </Button>
          </form>

          {notFound && (
            <div className="mt-4 flex flex-col gap-3 rounded-md border border-zinc-200 bg-zinc-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm">
                <span className="font-mono font-semibold">{plate}</span> is not on file.
              </p>
              <Button onClick={() => setRegistering(true)}>Register vehicle</Button>
            </div>
          )}

          {hit && (
            <div className="mt-4 rounded-md border border-zinc-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Plate size="lg">{hit.vehicle.plateNumber}</Plate>
                  <p className="mt-2 text-sm font-semibold">{vehicleName(hit.vehicle)}</p>
                  <p className="text-[13px] text-zinc-600">
                    Owner: {hit.vehicle.ownerId.name} · <span className="font-mono">{hit.vehicle.ownerId.phone}</span>
                  </p>
                </div>
                <div className="text-right text-[13px] text-zinc-600">
                  <p>
                    Last odometer <span className="font-mono font-semibold text-zinc-900">{num(hit.vehicle.mileage)}</span>
                  </p>
                  <p>{hit.history.length} previous visit{hit.history.length === 1 ? '' : 's'}</p>
                  {hit.history[0] && <p>Last: {hit.history[0].serviceCategoryName || 'Service'} · {date(hit.history[0].intakeDate)}</p>}
                </div>
              </div>
              {hit.openJob && (
                <div className="mt-3">
                  <Alert tone="warning" title="Vehicle already in the workshop">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      Open job{' '}
                      <Link className="font-mono font-semibold underline" to={`/app/jobs/${hit.openJob._id}`}>
                        {hit.openJob.roNumber}
                      </Link>
                      <StatusBadge status={hit.openJob.status} /> — close it before opening another.
                    </span>
                  </Alert>
                </div>
              )}
            </div>
          )}
        </Panel>

        <fieldset disabled={!hit || Boolean(hit.openJob)} className={clsx('space-y-5', (!hit || hit.openJob) && 'pointer-events-none opacity-50')}>
          <legend className="sr-only">Job details</legend>
          <Panel title="2. Concern & service">
            <div className="space-y-4">
              {form.formError && <Alert>{form.formError}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Service" error={form.errors.serviceCategoryId}>
                  {(p) => (
                    <Select {...p} value={form.values.serviceCategoryId} onChange={(e) => form.set('serviceCategoryId', e.target.value)}>
                      <option value="">General / diagnose</option>
                      {shop.data?.categories.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Odometer" error={form.errors.odometer} required>
                  {(p) => <Input {...p} mono inputMode="numeric" value={form.values.odometer} onChange={(e) => form.set('odometer', e.target.value.replace(/[^\d]/g, ''))} />}
                </Field>
              </div>
              <Field label="Reported issues" hint="One per line, in the customer's words" error={form.errors.issues} required>
                {(p) => <Textarea {...p} rows={4} value={form.values.issues} onChange={(e) => form.set('issues', e.target.value)} placeholder={'Squeal when braking\nCheck engine light on'} />}
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Priority" error={form.errors.priority}>
                  {(p) => (
                    <Select {...p} value={form.values.priority} onChange={(e) => form.set('priority', e.target.value as Priority)}>
                      {(Object.keys(PRIORITY_LABEL) as Priority[]).map((k) => (
                        <option key={k} value={k}>
                          {PRIORITY_LABEL[k]}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Promised by (optional)" error={form.errors.promisedAt}>
                  {(p) => <Input {...p} type="datetime-local" value={form.values.promisedAt} onChange={(e) => form.set('promisedAt', e.target.value)} />}
                </Field>
              </div>
            </div>
          </Panel>

          <Panel title="3. Assign mechanics" subtitle="Optional now — required before repair starts.">
            {mechanics.isPending ? (
              <Spinner />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {mechanics.data?.mechanics.map((m) => (
                  <Checkbox
                    key={m._id}
                    label={m.name}
                    description={`${m.specialization || 'General'} · ${m.openJobs} open job${m.openJobs === 1 ? '' : 's'}`}
                    checked={form.values.mechanicIds.includes(m._id)}
                    onChange={(on) => toggleMechanic(m._id, on)}
                  />
                ))}
              </div>
            )}
            {form.errors.mechanicIds && <p className="mt-2 text-[13px] font-medium text-red-700">{form.errors.mechanicIds}</p>}
          </Panel>

          <Panel title="4. Deposit (optional)">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Advance received" error={form.errors.advanceAmount} hint="Deducted from the final invoice">
                {(p) => <Input {...p} mono inputMode="decimal" placeholder="0.00" value={form.values.advanceAmount} onChange={(e) => form.set('advanceAmount', e.target.value.replace(/[^\d.]/g, ''))} />}
              </Field>
              <Field label="Method" error={form.errors.advanceMethod}>
                {(p) => (
                  <Select {...p} value={form.values.advanceMethod} onChange={(e) => form.set('advanceMethod', e.target.value as PaymentMethod)}>
                    <option value="">—</option>
                    {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((k) => (
                      <option key={k} value={k}>
                        {PAYMENT_METHOD_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          </Panel>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => navigate('/app/jobs')}>
              Cancel
            </Button>
            <Button loading={create.isPending} onClick={() => form.check() && create.mutate()}>
              Open job card
            </Button>
          </div>
        </fieldset>
      </div>

      {registering && (
        <RegisterVehicle
          plate={plate}
          onCancel={() => setRegistering(false)}
          onDone={(v) => {
            setRegistering(false);
            setPlate(v.plateNumber);
            lookup.mutate(v.plateNumber);
          }}
        />
      )}
    </div>
  );
}
