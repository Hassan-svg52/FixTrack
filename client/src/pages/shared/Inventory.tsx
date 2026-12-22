import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { BarList, ChartFrame, DataTableSimple } from '../../components/charts/Charts';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { Input, Select } from '../../components/ui/Field';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useUser } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { money } from '../../lib/format';
import type { Paged, Part } from '../../lib/types';
import { PartDialog, StockBadge } from './PartDialogs';

type PartList = Paged<Part> & { categories: string[] };
interface TopUsed {
  items: { _id: string; name: string; sku: string; qty: number; revenue: number; jobs: number; stockQty: number }[];
}

function TopUsedReport() {
  const [days, setDays] = useState<'30' | '90' | '365'>('90');
  const q = useQuery({
    queryKey: ['inventory', 'top-used', days],
    queryFn: () => api.get<TopUsed>('/inventory/reports/top-used', { from: new Date(Date.now() - Number(days) * 86_400_000).toISOString(), to: new Date().toISOString(), limit: 10 }),
    placeholderData: keepPreviousData,
  });
  return (
    <ChartFrame
      title="Most-used parts"
      subtitle="Units consumed on jobs"
      dim={q.isFetching && q.isPlaceholderData}
      actions={<Segmented label="Report range" value={days} onChange={setDays} options={[{ value: '30', label: '30d' }, { value: '90', label: '90d' }, { value: '365', label: '1y' }]} />}
      table={<DataTableSimple head={['Part', 'SKU', 'Units', 'Jobs', 'Revenue']} rows={(q.data?.items ?? []).map((p) => [p.name, p.sku, p.qty, p.jobs, money(p.revenue)])} />}
    >
      <QueryView query={q}>{(d) => <BarList data={d.items.map((p) => ({ key: p._id, label: p.name, value: p.qty }))} format={(n) => `${n} u`} detail={(x) => { const p = d.items.find((i) => i._id === x.key); return p ? `${p.sku} · ${p.jobs} jobs · ${money(p.revenue)}` : null; }} />}</QueryView>
    </ChartFrame>
  );
}

/** FR-8 — parts catalogue with live stock levels and low-stock filter. */
export default function Inventory() {
  const user = useUser();
  const isAdmin = user.role === 'admin';
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const lowStock = ['1', 'true'].includes(params.get('lowStock') ?? '');
  const category = params.get('category') ?? '';
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => (setDebounced(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
    setPage(1);
  };

  const q = useQuery({
    queryKey: ['inventory', 'list', lowStock, category, debounced, page],
    queryFn: () => api.get<PartList>('/inventory', { lowStock: lowStock ? 'true' : undefined, includeInactive: isAdmin ? 'true' : undefined, category: category || undefined, search: debounced || undefined, page, limit: 25 }),
    placeholderData: keepPreviousData,
  });
  const low = useQuery({ queryKey: ['inventory', 'low-stock'], queryFn: () => api.get<{ count: number; outOfStock: number }>('/inventory/low-stock') });

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={isAdmin ? 'Stock is deducted automatically when mechanics log parts on a job.' : 'Check availability and request a reorder when something runs short.'}
        actions={isAdmin && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Add part</Button>}
      />

      {!!low.data?.count && !lowStock && (
        <button type="button" onClick={() => setParam('lowStock', '1')} className="mb-4 flex w-full items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 hover:border-amber-400">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <span>
            <strong className="font-semibold">{low.data.count} part{low.data.count === 1 ? '' : 's'} at or below reorder level</strong>
            {low.data.outOfStock > 0 && <> · {low.data.outOfStock} out of stock</>} — show them
          </span>
        </button>
      )}

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <Segmented label="Stock filter" value={lowStock ? 'low' : 'all'} onChange={(v) => setParam('lowStock', v === 'low' ? '1' : '')} options={[{ value: 'all', label: 'All parts' }, { value: 'low', label: 'Low stock', count: low.data?.count }]} />
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="sr-only">Category</span>
            <Select value={category} onChange={(e) => setParam('category', e.target.value)}>
              <option value="">All categories</option>
              {q.data?.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </label>
          <label className="relative block">
            <span className="sr-only">Search parts</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <Input className="pl-9" placeholder="Name, SKU or brand…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
      </div>

      <Panel bodyClassName="p-0">
        <QueryView query={q}>
          {(d) => (
            <>
              <DataTable
                rows={d.items}
                rowKey={(p) => p._id}
                dim={q.isPlaceholderData}
                onRowClick={(p) => navigate(`/app/inventory/${p._id}`)}
                empty={<EmptyState title={lowStock ? 'Nothing is running low' : 'No parts found'} />}
                mobileTitle={(p) => (
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold">{p.name}</span>
                    <StockBadge part={p} />
                  </div>
                )}
                columns={[
                  { key: 'name', header: 'Part', hideOnMobile: true, cell: (p) => <span className="font-medium">{p.name}{!p.active && <Badge tone="muted" className="ml-2">Inactive</Badge>}<span className="block text-[12px] font-normal text-zinc-500">{p.brand || p.category}</span></span> },
                  { key: 'sku', header: 'SKU', cell: (p) => <span className="font-mono text-[13px]">{p.sku}</span> },
                  { key: 'cat', header: 'Category', hideOnMobile: true, cell: (p) => p.category },
                  { key: 'loc', header: 'Bin', cell: (p) => <span className="font-mono text-[13px]">{p.location || '—'}</span> },
                  { key: 'price', header: 'Price', align: 'right', cell: (p) => <span className="tnum font-mono">{money(p.unitPrice)}</span> },
                  {
                    key: 'stock',
                    header: 'Stock',
                    align: 'right',
                    hideOnMobile: true,
                    cell: (p) => (
                      <span className="inline-flex items-center gap-2">
                        <span className="tnum font-mono font-semibold">{p.stockQty}</span>
                        <StockBadge part={p} compact />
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

      {isAdmin && (
        <div className="mt-5">
          <TopUsedReport />
        </div>
      )}
      {creating && <PartDialog onClose={() => setCreating(false)} onSaved={(p) => navigate(`/app/inventory/${p._id}`)} />}
    </div>
  );
}
