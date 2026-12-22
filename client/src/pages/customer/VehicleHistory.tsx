import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Wrench } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Badge, Plate, StatusBadge } from '../../components/ui/Badge';
import { DefinitionList, PageHeader, Panel } from '../../components/ui/Panel';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE } from '../../lib/constants';
import { date, money, num, refName, vehicleName } from '../../lib/format';
import type { HistoryEntry, Vehicle } from '../../lib/types';

/** FR-2.3 — newest-first service history: every job, parts replaced, cost and date. */
export function HistoryList({ history }: { history: HistoryEntry[] }) {
  if (history.length === 0) return <EmptyState icon={<Wrench className="size-5" />} title="No service history yet" message="Completed repairs will appear here." />;
  return (
    <ol className="space-y-4">
      {history.map((h) => (
        <li key={h.jobCardId} className="rounded-lg border border-zinc-200 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 p-4">
            <div className="min-w-0">
              <p className="font-semibold text-zinc-900">{h.serviceCategoryName}</p>
              <p className="text-[13px] text-zinc-500">
                <span className="font-mono">{h.roNumber}</span> · {date(h.intakeDate)} · <span className="font-mono">{num(h.odometer)} km</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={h.status} />
              {h.paymentStatus && <Badge tone={PAYMENT_STATUS_TONE[h.paymentStatus]}>{PAYMENT_STATUS_LABEL[h.paymentStatus]}</Badge>}
            </div>
          </div>
          <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 space-y-2 text-sm">
              {h.reportedIssues.length > 0 && <p className="text-zinc-700">Reported: {h.reportedIssues.join('; ')}</p>}
              {h.labor.length > 0 && <p className="text-zinc-700">Work: {h.labor.map((l) => l.description).join('; ')}</p>}
              {h.partsReplaced.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5">
                  {h.partsReplaced.map((p, i) => (
                    <li key={i} className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[12px] text-zinc-700">
                      {p.qty} × {p.name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-zinc-500">No parts replaced</p>
              )}
              {h.mechanics.length > 0 && <p className="text-[12px] text-zinc-500">Technician: {h.mechanics.join(', ')}</p>}
            </div>
            <div className="text-left sm:text-right">
              <p className="text-[12px] text-zinc-500">{h.invoiceNumber ?? 'Estimated'}</p>
              <p className="font-mono text-lg font-semibold">{money(h.total)}</p>
              <Link to={`/app/jobs/${h.jobCardId}`} className="text-[13px] font-semibold text-zinc-700 hover:underline">
                Open job
              </Link>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function VehicleHistory() {
  const { id = '' } = useParams();
  const user = useUser();
  const q = useQuery({ queryKey: ['vehicle', id, 'history'], queryFn: () => api.get<{ vehicle: Vehicle; history: HistoryEntry[] }>(`/vehicles/${id}/history`) });
  return (
    <div>
      <Link to={user.role === 'customer' ? '/app/vehicles' : '/app/customers'} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> Back
      </Link>
      <QueryView query={q}>
        {({ vehicle, history }) => (
          <>
            <PageHeader eyebrow={<Plate size="lg">{vehicle.plateNumber}</Plate>} title={vehicleName(vehicle)} subtitle={`${history.length} visit${history.length === 1 ? '' : 's'} on record`} />
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <HistoryList history={history} />
              <Panel title="Vehicle">
                <DefinitionList
                  items={[
                    { label: 'Mileage', value: <span className="font-mono">{num(vehicle.mileage)} km</span> },
                    { label: 'Fuel', value: <span className="capitalize">{vehicle.fuelType}</span> },
                    ...(vehicle.color ? [{ label: 'Colour', value: vehicle.color }] : []),
                    ...(vehicle.vin ? [{ label: 'VIN', value: <span className="font-mono">{vehicle.vin}</span> }] : []),
                    ...(user.role !== 'customer' ? [{ label: 'Owner', value: refName(vehicle.ownerId) }] : []),
                    { label: 'Lifetime spend', value: <span className="font-mono">{money(history.reduce((s, h) => s + h.total, 0))}</span> },
                  ]}
                />
              </Panel>
            </div>
          </>
        )}
      </QueryView>
    </div>
  );
}
