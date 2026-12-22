import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: 'left' | 'right';
  /** Hidden in the mobile card layout. */
  hideOnMobile?: boolean;
}

/**
 * Real <table> from md up; below that each row becomes a labelled card, so
 * nothing ever scrolls horizontally on a 360 px screen (NFR-3.1).
 */
export function DataTable<T>({ rows, columns, rowKey, onRowClick, mobileTitle, empty, dim }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; mobileTitle?: (r: T) => ReactNode; empty?: ReactNode; dim?: boolean }) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <div className={clsx('transition-opacity', dim && 'opacity-60')}>
      {/* Contained: an unusually wide cell scrolls inside the panel, never the page. */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-left">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={clsx('px-4 py-2.5 text-[12px] font-semibold tracking-wide whitespace-nowrap text-zinc-500 uppercase', c.align === 'right' && 'text-right', c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={onRowClick ? (e) => e.key === 'Enter' && e.target === e.currentTarget && onRowClick(r) : undefined}
                className={clsx('border-b border-zinc-100 last:border-0', onRowClick && 'cursor-pointer hover:bg-zinc-50 focus-visible:bg-zinc-50')}
              >
                {columns.map((c) => (
                  <td key={c.key} className={clsx('px-4 py-3 align-middle', c.align === 'right' && 'text-right tnum', c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-zinc-200 md:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)}>
            <div
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => (e.key === 'Enter' || e.key === ' ') && onRowClick(r) : undefined}
              className={clsx('px-4 py-3.5', onRowClick && 'cursor-pointer active:bg-zinc-50')}
            >
              {mobileTitle && <div className="mb-2 min-w-0">{mobileTitle(r)}</div>}
              <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                {columns
                  .filter((c) => !c.hideOnMobile)
                  .map((c) => (
                    <div key={c.key} className="contents">
                      <dt className="text-[13px] text-zinc-500">{c.header}</dt>
                      <dd className="min-w-0 text-right break-words text-zinc-900">{c.cell(r)}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Pagination({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  return (
    <nav className="flex items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3 text-sm" aria-label="Pagination">
      <p className="text-zinc-600 tnum">
        {(page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} icon={<ChevronLeft className="size-4" />} aria-label="Previous page">
          <span className="hidden sm:inline">Previous</span>
        </Button>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </nav>
  );
}
