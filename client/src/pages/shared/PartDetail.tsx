import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable } from '../../components/ui/DataTable';
import { DefinitionList, PageHeader, Panel, Stat } from '../../components/ui/Panel';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useState } from 'react';
import { useUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { dateTime, money, relative } from '../../lib/format';
import type { Part, StockMovement } from '../../lib/types';
import { PartDialog, ReorderDialog, StockBadge, StockDialog } from './PartDialogs';

const MOVEMENT_LABEL: Record<StockMovement['type'], string> = { consume: 'Used on job', restock: 'Restock', adjust: 'Correction' };

export default function PartDetail() {
  const { id = '' } = useParams();
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const qc = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<'edit' | 'stock' | 'reorder' | null>(null);
  const q = useQuery({ queryKey: ['inventory', 'part', id], queryFn: () => api.get<{ part: Part; movements: StockMovement[] }>(`/inventory/${id}`) });
  const toggle = useMutation({
    mutationFn: (active: boolean) => api.patch(`/inventory/${id}`, { active }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['inventory'] }),
    onError: (e) => toast.error('Could not update', errorMessage(e)),
  });

  return (
    <QueryView query={q}>
      {({ part, movements }) => {
        const openRequests = part.reorderRequests?.filter((r) => !r.resolved) ?? [];
        return (
          <div>
            <PageHeader
              eyebrow={<Link to="/app/inventory" className="hover:underline">Inventory</Link>}
              title={part.name}
              subtitle={<span className="font-mono">{part.sku}</span>}
              actions={
                isAdmin ? (
                  <>
                    <Button onClick={() => setDialog('stock')}>Update stock</Button>
                    <Button variant="secondary" onClick={() => setDialog('edit')}>
                      Edit
                    </Button>
                    <Button variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate(!part.active)}>
                      {part.active ? 'Deactivate' : 'Reactivate'}
                    </Button>
                  </>
                ) : (
                  <Button onClick={() => setDialog('reorder')}>Request reorder</Button>
                )
              }
            />
            <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="In stock" value={<span className="font-mono">{part.stockQty}</span>} hint={<StockBadge part={part} />} emphasis={part.stockQty <= part.reorderThreshold} />
              <Stat label="Reorder at" value={<span className="font-mono">{part.reorderThreshold}</span>} />
              <Stat label="Sell price" value={<span className="font-mono">{money(part.unitPrice)}</span>} />
              {isAdmin && <Stat label="Cost price" value={<span className="font-mono">{money(part.costPrice ?? 0)}</span>} />}
            </div>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div className="space-y-5">
                <Panel title="Details">
                  <DefinitionList
                    items={[
                      { label: 'Category', value: part.category },
                      { label: 'Brand', value: part.brand || '—' },
                      { label: 'Bin', value: <span className="font-mono">{part.location || '—'}</span> },
                      { label: 'Status', value: part.active ? 'Active' : <Badge tone="muted">Inactive</Badge> },
                      { label: 'Last restocked', value: part.lastRestockedAt ? relative(part.lastRestockedAt) : '—' },
                    ]}
                  />
                </Panel>
                <Panel title="Reorder requests" subtitle={openRequests.length ? `${openRequests.length} open — resolved automatically on restock` : undefined}>
                  {part.reorderRequests?.length ? (
                    <ul className="space-y-3 text-sm">
                      {part.reorderRequests
                        .slice()
                        .reverse()
                        .slice(0, 8)
                        .map((r) => (
                          <li key={r._id} className="flex items-start justify-between gap-2">
                            <span>
                              <span className="font-medium">{r.requestedByName}</span> · <span className="font-mono">{r.qty}</span> u
                              {r.note && <span className="block text-[13px] text-zinc-600">{r.note}</span>}
                              <span className="block text-[12px] text-zinc-500">{relative(r.createdAt)}</span>
                            </span>
                            <Badge tone={r.resolved ? 'muted' : 'warning'}>{r.resolved ? 'Resolved' : 'Open'}</Badge>
                          </li>
                        ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-zinc-500">No requests.</p>
                  )}
                </Panel>
              </div>
              <Panel title="Stock ledger" subtitle="Every change, newest first" bodyClassName="p-0">
                <DataTable
                  rows={movements}
                  rowKey={(m) => m._id}
                  empty={<EmptyState title="No stock movements yet" />}
                  mobileTitle={(m) => (
                    <span className="flex items-center justify-between text-sm font-semibold">
                      {MOVEMENT_LABEL[m.type]}
                      <span className={`tnum font-mono ${m.qty < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</span>
                    </span>
                  )}
                  columns={[
                    { key: 'when', header: 'When', cell: (m) => <span className="whitespace-nowrap text-zinc-600">{dateTime(m.createdAt)}</span> },
                    { key: 'type', header: 'Type', hideOnMobile: true, cell: (m) => MOVEMENT_LABEL[m.type] },
                    { key: 'ref', header: 'Reference', cell: (m) => (m.jobCardId ? <Link className="font-mono underline-offset-2 hover:underline" to={`/app/jobs/${m.jobCardId._id}`}>{m.jobCardId.roNumber}</Link> : <span className="text-zinc-600">{m.note || '—'}</span>) },
                    { key: 'by', header: 'By', cell: (m) => m.by?.name ?? '—' },
                    { key: 'qty', header: 'Change', align: 'right', hideOnMobile: true, cell: (m) => <span className={`tnum font-mono font-semibold ${m.qty < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</span> },
                    { key: 'bal', header: 'Balance', align: 'right', cell: (m) => <span className="tnum font-mono">{m.balanceAfter}</span> },
                  ]}
                />
              </Panel>
            </div>
            {dialog === 'edit' && <PartDialog part={part} onClose={() => setDialog(null)} />}
            {dialog === 'stock' && <StockDialog part={part} onClose={() => setDialog(null)} />}
            {dialog === 'reorder' && <ReorderDialog part={part} onClose={() => setDialog(null)} />}
          </div>
        );
      }}
    </QueryView>
  );
}
