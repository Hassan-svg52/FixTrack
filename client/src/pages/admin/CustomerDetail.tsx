import { useQuery } from '@tanstack/react-query';
import { Car, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Plate, StatusBadge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { DefinitionList, PageHeader, Panel } from '../../components/ui/Panel';
import { EmptyState, QueryView } from '../../components/ui/States';
import { api } from '../../lib/api';
import { date, num, vehicleName } from '../../lib/format';
import type { JobStatus, User, Vehicle } from '../../lib/types';
import { VehicleForm } from '../customer/VehicleForm';

interface CustomerDetailData {
  customer: User;
  vehicles: Vehicle[];
  jobs: { _id: string; roNumber: string; status: JobStatus; intakeDate: string; vehicleId: string; serviceCategoryName: string }[];
}

export default function CustomerDetail() {
  const { id = '' } = useParams();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ['customers', 'detail', id], queryFn: () => api.get<CustomerDetailData>(`/users/customers/${id}`) });
  return (
    <QueryView query={q}>
      {({ customer, vehicles, jobs }) => {
        const plateOf = (vid: string) => vehicles.find((v) => v._id === vid)?.plateNumber;
        return (
          <div>
            <PageHeader eyebrow={<Link to="/app/customers" className="hover:underline">Customers</Link>} title={customer.name} subtitle={`Customer since ${date(customer.createdAt)}`} />
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <Panel title="Contact">
                <DefinitionList
                  items={[
                    { label: 'Email', value: <a className="underline-offset-2 hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a> },
                    { label: 'Phone', value: <a className="font-mono" href={`tel:${customer.phone}`}>{customer.phone}</a> },
                    { label: 'Address', value: customer.address || '—' },
                    { label: 'Status', value: customer.isActive === false ? 'Inactive' : 'Active' },
                  ]}
                />
              </Panel>
              <Panel title="Vehicles" actions={<Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add vehicle</Button>}>
                {vehicles.length === 0 ? (
                  <EmptyState icon={<Car className="size-6" />} title="No vehicles yet" />
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {vehicles.map((v) => (
                      <li key={v._id}>
                        <Link to={`/app/vehicles/${v._id}`} className="block rounded-md border border-zinc-200 p-3 hover:border-zinc-400">
                          <Plate size="sm">{v.plateNumber}</Plate>
                          <p className="mt-1.5 text-sm font-medium">{vehicleName(v)}</p>
                          <p className="text-[12px] text-zinc-500">
                            <span className="font-mono">{num(v.mileage)}</span> km · {v.fuelType}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
            <Panel title="Job history" className="mt-5" bodyClassName="p-0">
              {jobs.length === 0 ? (
                <EmptyState title="No jobs yet" action={<ButtonLink size="sm" to="/app/jobs/new">New job card</ButtonLink>} />
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {jobs.map((j) => (
                    <li key={j._id}>
                      <Link to={`/app/jobs/${j._id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-zinc-50 sm:px-5">
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold">{j.roNumber}</span>
                          {plateOf(String(j.vehicleId)) && <Plate size="sm">{plateOf(String(j.vehicleId))}</Plate>}
                          <span className="text-sm text-zinc-600">{j.serviceCategoryName || 'General'}</span>
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="text-[12px] text-zinc-500">{date(j.intakeDate)}</span>
                          <StatusBadge status={j.status} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            {adding && <VehicleForm open ownerId={customer._id} onClose={() => setAdding(false)} onSaved={() => void q.refetch()} />}
          </div>
        );
      }}
    </QueryView>
  );
}
