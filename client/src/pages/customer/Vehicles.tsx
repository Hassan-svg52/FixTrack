import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Car, Gauge, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Plate, StatusBadge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/Panel';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { num, relative, vehicleName } from '../../lib/format';
import type { Paged, Vehicle } from '../../lib/types';
import { VehicleForm } from './VehicleForm';

export default function Vehicles() {
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const adding = params.get('new') === '1';
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['vehicles', 'mine'], queryFn: () => api.get<Paged<Vehicle>>('/vehicles', { limit: 50 }) });
  const archive = useMutation({
    mutationFn: (id: string) => api.delete(`/vehicles/${id}`),
    onSuccess: () => {
      toast.success('Vehicle removed');
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: (e) => toast.error('Could not remove vehicle', errorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        title="My vehicles"
        subtitle="Keep mileage up to date for accurate service reminders."
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setParams({ new: '1' })}>
            Add vehicle
          </Button>
        }
      />
      <QueryView query={q}>
        {(d) =>
          d.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-300 bg-white">
              <EmptyState icon={<Car className="size-5" />} title="No vehicles yet" message="Add a vehicle to book a service and track repairs." action={<Button onClick={() => setParams({ new: '1' })}>Add vehicle</Button>} />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {d.items.map((v) => (
                <article key={v._id} className="flex flex-col rounded-lg border border-zinc-200 bg-white">
                  <div className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <Plate size="lg">{v.plateNumber}</Plate>
                      <p className="mt-2 truncate font-semibold text-zinc-900">{vehicleName(v)}</p>
                      <p className="text-[13px] text-zinc-500 capitalize">
                        {[v.color, v.fuelType].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {v.activeJob && <StatusBadge status={v.activeJob.status} />}
                  </div>
                  <div className="flex items-center gap-2 border-t border-zinc-100 px-4 py-2.5 text-sm text-zinc-700">
                    <Gauge className="size-4 text-zinc-400" aria-hidden />
                    <span className="font-mono">{num(v.mileage)} km</span>
                    <span className="text-[12px] text-zinc-500">· updated {relative(v.mileageUpdatedAt)}</span>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2 border-t border-zinc-100 p-3">
                    <ButtonLink to={`/app/vehicles/${v._id}`} size="sm" variant="secondary">
                      Service history
                    </ButtonLink>
                    {v.activeJob ? (
                      <ButtonLink to={`/app/jobs/${v.activeJob._id}`} size="sm">
                        Track {v.activeJob.roNumber}
                      </ButtonLink>
                    ) : (
                      <ButtonLink to={`/app/book?vehicle=${v._id}`} size="sm" variant="ghost">
                        Book
                      </ButtonLink>
                    )}
                    <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(v)} aria-label={`Edit ${v.plateNumber}`}>
                      Edit
                    </Button>
                    {!v.activeJob && (
                      <Button size="sm" variant="ghost" className="ml-auto text-zinc-500" loading={archive.isPending && archive.variables === v._id} onClick={() => window.confirm(`Remove ${v.plateNumber} from your profile? Its service history is kept by the garage.`) && archive.mutate(v._id)}>
                        Remove
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )
        }
      </QueryView>
      {adding && <VehicleForm open onClose={() => setParams({})} />}
      {editing && <VehicleForm open vehicle={editing} onClose={() => setEditing(null)} />}
      <p className="mt-6 text-[13px] text-zinc-500">
        Looking for a past repair? Open <Link className="underline" to="/app/invoices">invoices</Link> or a vehicle’s service history.
      </p>
    </div>
  );
}
