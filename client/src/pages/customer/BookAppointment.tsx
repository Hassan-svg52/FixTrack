import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CalendarCheck2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Plate } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Field, Select, Textarea } from '../../components/ui/Field';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Spinner } from '../../components/ui/Spinner';
import { Alert, EmptyState, QueryView } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { usePublicShop } from '../../hooks/useShop';
import { ApiError, api } from '../../lib/api';
import { dateKeyLabel, money, num, toDateKey, vehicleName } from '../../lib/format';
import type { Availability, Paged, Vehicle } from '../../lib/types';

/** FR-3.1 / FR-3.2 — pick vehicle, service and a slot that still has bay capacity. */
export default function BookAppointment() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const shop = usePublicShop();
  const vehicles = useQuery({ queryKey: ['vehicles', 'mine'], queryFn: () => api.get<Paged<Vehicle>>('/vehicles', { limit: 50 }) });

  const [chosenVehicle, setVehicleId] = useState(params.get('vehicle') ?? '');
  const [categoryId, setCategoryId] = useState('');
  const [dateKey, setDateKey] = useState('');
  const [slot, setSlot] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const days = useMemo(() => {
    const working = shop.data?.shop.workingDays ?? [1, 2, 3, 4, 5, 6];
    const out: string[] = [];
    for (let i = 0; out.length < 14 && i < 40; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      if (working.includes(d.getDay())) out.push(toDateKey(d));
    }
    return out;
  }, [shop.data]);

  // With a single vehicle on file there is nothing to choose.
  const vehicleId = chosenVehicle || (vehicles.data?.items.length === 1 ? vehicles.data.items[0]!._id : '');

  const availability = useQuery({ queryKey: ['availability', dateKey], queryFn: () => api.get<Availability>('/appointments/availability', { date: dateKey }), enabled: Boolean(dateKey), staleTime: 10_000 });

  const book = useMutation({
    mutationFn: () => api.post('/appointments', { vehicleId, serviceCategoryId: categoryId, dateKey, slot, notes }),
    onSuccess: () => {
      toast.success('Appointment requested', 'The garage will confirm it shortly. You will be notified.');
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      navigate('/app/appointments');
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields);
        setFormError(e.message);
        if (e.code === 'SLOT_FULL') {
          setSlot('');
          void availability.refetch();
        }
      } else setFormError('Could not book the appointment. Please try again.');
    },
  });

  const submit = () => {
    const e: Record<string, string> = {};
    if (!vehicleId) e.vehicleId = 'Choose a vehicle';
    if (!categoryId) e.serviceCategoryId = 'Choose a service';
    if (!dateKey) e.dateKey = 'Choose a date';
    else if (!slot) e.slot = 'Choose a time slot';
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length === 0) book.mutate();
  };

  const selectedVehicle = vehicles.data?.items.find((v) => v._id === vehicleId);
  const category = shop.data?.categories.find((c) => c._id === categoryId);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Book a service" subtitle="Requests are confirmed by the workshop — usually within a few hours." />
      <QueryView query={vehicles}>
        {(vd) =>
          vd.items.length === 0 ? (
            <Panel>
              <EmptyState title="Add a vehicle first" message="You need at least one vehicle on your profile to book." action={<ButtonLink to="/app/vehicles?new=1">Add vehicle</ButtonLink>} />
            </Panel>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="min-w-0 space-y-5">
                {formError && <Alert>{formError}</Alert>}
                <Panel title="1. Vehicle">
                  <Field label="Vehicle" error={errors.vehicleId}>
                    {(p) => (
                      <Select {...p} value={vehicleId} onChange={(e) => (setVehicleId(e.target.value), setErrors((x) => ({ ...x, vehicleId: '' })))}>
                        <option value="">Choose…</option>
                        {vd.items.map((v) => (
                          <option key={v._id} value={v._id} disabled={Boolean(v.activeJob)}>
                            {v.plateNumber} — {vehicleName(v)}
                            {v.activeJob ? ' (in workshop)' : ''}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </Panel>

                <Panel title="2. Service">
                  {errors.serviceCategoryId && <p className="mb-3 text-[13px] font-medium text-red-700">{errors.serviceCategoryId}</p>}
                  {shop.isPending ? (
                    <Spinner />
                  ) : (
                    <div role="radiogroup" aria-label="Service" className="grid gap-2 sm:grid-cols-2">
                      {shop.data?.categories.map((c) => (
                        <button
                          key={c._id}
                          type="button"
                          role="radio"
                          aria-checked={categoryId === c._id}
                          onClick={() => (setCategoryId(c._id), setErrors((x) => ({ ...x, serviceCategoryId: '' })))}
                          className={clsx('rounded-md border p-3 text-left transition-colors', categoryId === c._id ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white hover:border-zinc-400')}
                        >
                          <span className="block text-sm font-semibold">{c.name}</span>
                          <span className={clsx('mt-0.5 block text-[12px]', categoryId === c._id ? 'text-zinc-300' : 'text-zinc-500')}>
                            from <span className="font-mono">{money(c.basePrice)}</span> · ~{num(c.estimatedHours, 1)} h
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </Panel>

                <Panel title="3. Date & time">
                  {errors.dateKey && <p className="mb-3 text-[13px] font-medium text-red-700">{errors.dateKey}</p>}
                  <div role="radiogroup" aria-label="Date" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
                    {days.map((d) => (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={dateKey === d}
                        onClick={() => (setDateKey(d), setSlot(''), setErrors((x) => ({ ...x, dateKey: '', slot: '' })))}
                        className={clsx('h-14 w-[4.5rem] shrink-0 rounded-md border text-center text-[12px] leading-tight font-semibold', dateKey === d ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-800 hover:border-zinc-400')}
                      >
                        {dateKeyLabel(d).split(' ').map((w, i) => (
                          <span key={i} className="block">
                            {w}
                          </span>
                        ))}
                      </button>
                    ))}
                  </div>
                  {dateKey && (
                    <div className="mt-4">
                      {availability.isPending ? (
                        <Spinner />
                      ) : availability.isError ? (
                        <Alert>Could not load available times.</Alert>
                      ) : availability.data.closed ? (
                        <Alert tone="warning">The workshop is closed on this day.</Alert>
                      ) : (
                        <>
                          <div role="radiogroup" aria-label="Time slot" className={clsx('grid grid-cols-2 gap-2 sm:grid-cols-4', availability.isFetching && 'opacity-60')}>
                            {availability.data.slots.map((s) => (
                              <button
                                key={s.slot}
                                type="button"
                                role="radio"
                                disabled={!s.available}
                                aria-checked={slot === s.slot}
                                onClick={() => (setSlot(s.slot), setErrors((x) => ({ ...x, slot: '' })))}
                                className={clsx(
                                  'rounded-md border px-3 py-2 text-left disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400',
                                  slot === s.slot ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white hover:border-zinc-400',
                                )}
                              >
                                <span className="block font-mono text-sm font-semibold">{s.slot}</span>
                                <span className="block text-[11px]">{s.past ? 'Passed' : s.available ? `${s.remaining} bay${s.remaining === 1 ? '' : 's'} left` : 'Fully booked'}</span>
                              </button>
                            ))}
                          </div>
                          {errors.slot && <p className="mt-2 text-[13px] font-medium text-red-700">{errors.slot}</p>}
                        </>
                      )}
                    </div>
                  )}
                </Panel>

                <Panel title="4. Anything we should know?">
                  <Field label="Notes" hint="Symptoms, noises, warning lights… (optional)" error={errors.notes}>
                    {(p) => <Textarea {...p} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
                  </Field>
                </Panel>
              </div>

              <aside className="lg:sticky lg:top-24 lg:self-start">
                <Panel title="Summary">
                  <dl className="space-y-3 text-sm">
                    <div>
                      <dt className="text-[12px] font-semibold text-zinc-500 uppercase">Vehicle</dt>
                      <dd className="mt-1">{selectedVehicle ? <Plate size="sm">{selectedVehicle.plateNumber}</Plate> : '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-zinc-500 uppercase">Service</dt>
                      <dd>{category?.name ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-zinc-500 uppercase">When</dt>
                      <dd>{dateKey ? `${dateKeyLabel(dateKey)}${slot ? ` · ${slot}` : ''}` : '—'}</dd>
                    </div>
                  </dl>
                  <Button className="mt-5 w-full" loading={book.isPending} onClick={submit} icon={<CalendarCheck2 className="size-4" />}>
                    Request appointment
                  </Button>
                  <p className="mt-2 text-[12px] text-zinc-500">No payment needed now. You approve the estimate before any work.</p>
                </Panel>
              </aside>
            </div>
          )
        }
      </QueryView>
    </div>
  );
}
