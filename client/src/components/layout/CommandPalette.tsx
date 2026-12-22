import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CalendarClock, ClipboardList, CornerDownLeft, Package, Plus, Receipt, Search, UserRound, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { api } from '../../lib/api';
import { STATUS_LABEL } from '../../lib/constants';
import { vehicleName } from '../../lib/format';
import type { JobStatus, PersonLite, VehicleLite } from '../../lib/types';
import { Plate } from '../ui/Badge';
import { Spinner } from '../ui/Spinner';

interface SearchResult {
  customers: PersonLite[];
  vehicles: (VehicleLite & { ownerId?: PersonLite })[];
  jobs: { _id: string; roNumber: string; status: JobStatus; vehicleId?: VehicleLite; customerId?: PersonLite }[];
}

interface Item {
  key: string;
  group: string;
  to: string;
  icon?: LucideIcon;
  title: React.ReactNode;
  detail?: string;
}

const QUICK: Item[] = [
  { key: 'new-job', group: 'Quick actions', to: '/app/jobs/new', icon: Plus, title: 'New job card', detail: 'Check a vehicle in' },
  { key: 'appts', group: 'Quick actions', to: '/app/appointments', icon: CalendarClock, title: 'Appointments' },
  { key: 'jobs', group: 'Quick actions', to: '/app/jobs', icon: ClipboardList, title: 'Job cards' },
  { key: 'inventory', group: 'Quick actions', to: '/app/inventory', icon: Package, title: 'Inventory' },
  { key: 'invoices', group: 'Quick actions', to: '/app/invoices', icon: Receipt, title: 'Invoices' },
];

/** The search box in the top bar; opens the palette on click or ⌘K / Ctrl+K. */
export function SearchTrigger() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 w-full max-w-md items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-3 text-left text-sm text-zinc-500 transition-colors hover:border-zinc-300 hover:bg-white"
        aria-label="Search customers, plates and job cards"
      >
        <Search className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">Search customers, plates, RO numbers…</span>
        <kbd className="hidden shrink-0 rounded border border-zinc-200 bg-white px-1.5 font-mono text-[11px] text-zinc-500 sm:inline">{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && <CommandPalette onClose={() => setOpen(false)} />}
    </>
  );
}

function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 180);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    input.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const search = useQuery({ queryKey: ['search', q], queryFn: () => api.get<SearchResult>('/search', { q }), enabled: q.length >= 2, staleTime: 30_000 });

  const items = useMemo<Item[]>(() => {
    if (q.length < 2) return QUICK;
    const d = search.data;
    if (!d) return [];
    return [
      ...d.jobs.map((j) => ({ key: `j${j._id}`, group: 'Job cards', to: `/app/jobs/${j._id}`, icon: ClipboardList, title: <span className="font-mono">{j.roNumber}</span>, detail: [STATUS_LABEL[j.status], j.vehicleId?.plateNumber, j.customerId?.name].filter(Boolean).join(' · ') })),
      ...d.vehicles.map((v) => ({ key: `v${v._id}`, group: 'Vehicles', to: `/app/vehicles/${v._id}`, title: <Plate size="sm">{v.plateNumber}</Plate>, detail: [vehicleName(v), v.ownerId?.name].filter(Boolean).join(' · ') })),
      ...d.customers.map((c) => ({ key: `c${c._id}`, group: 'Customers', to: `/app/customers/${c._id}`, icon: UserRound, title: c.name, detail: [c.phone, c.email].filter(Boolean).join(' · ') })),
    ];
  }, [q, search.data]);
  const current = Math.min(active, Math.max(0, items.length - 1));

  const go = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    navigate(item.to);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((current + 1) % Math.max(1, items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((current - 1 + items.length) % Math.max(1, items.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(items[current]);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[12vh]" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-zinc-950/50" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Search" className="relative w-full max-w-xl overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-zinc-200 px-4">
          {search.isFetching ? <Spinner className="size-4 text-zinc-400" /> : <Search className="size-4 text-zinc-400" />}
          <input
            ref={input}
            value={text}
            onChange={(e) => (setText(e.target.value), setActive(0))}
            placeholder="Search by name, phone, plate or RO number…"
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={items[current] ? `palette-${items[current].key}` : undefined}
          />
          <kbd className="rounded border border-zinc-200 px-1.5 font-mono text-[11px] text-zinc-500">Esc</kbd>
        </div>
        <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {q.length >= 2 && search.isSuccess && items.length === 0 && <li className="px-3 py-8 text-center text-sm text-zinc-500">Nothing matches “{q}”.</li>}
          {q.length >= 2 && search.isError && <li className="px-3 py-8 text-center text-sm text-red-700">Search is unavailable right now.</li>}
          {items.map((item, i) => {
            const header = i === 0 || items[i - 1]!.group !== item.group ? item.group : null;
            const Icon = item.icon;
            return (
              <li key={item.key} role="presentation">
                {header && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{header}</p>}
                <div
                  id={`palette-${item.key}`}
                  role="option"
                  aria-selected={i === current}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(item)}
                  className={clsx('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2', i === current ? 'bg-zinc-100' : '')}
                >
                  {Icon && (
                    <span className="grid size-7 shrink-0 place-items-center rounded-md border border-zinc-200 bg-white text-zinc-600">
                      <Icon className="size-4" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-zinc-900">{item.title}</span>
                    {item.detail && <span className="block truncate text-[12px] text-zinc-500">{item.detail}</span>}
                  </span>
                  {i === current && <CornerDownLeft className="size-4 shrink-0 text-zinc-400" />}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-zinc-200 bg-zinc-50 px-4 py-2 text-[11px] text-zinc-500">
          <span>↑↓ to move</span>
          <span>↵ to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
