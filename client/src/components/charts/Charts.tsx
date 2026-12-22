import { clsx } from 'clsx';
import { BarChart3, Table2 } from 'lucide-react';
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface Datum {
  key: string;
  label: string;
  /** Short axis label (falls back to label). */
  short?: string;
  value: number;
}

/** "Nice" axis ticks: 0 … max rounded to 1/2/5×10^n. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(v);
  return out;
}

/**
 * Card wrapper with a chart ⇄ table toggle — every chart has an accessible
 * table view (dataviz a11y pass). While refetching, the frame stays and dims.
 */
export function ChartFrame({ title, subtitle, table, children, dim, actions }: { title: string; subtitle?: ReactNode; table: ReactNode; children: ReactNode; dim?: boolean; actions?: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="min-w-0 rounded-lg border border-zinc-200 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-2 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-zinc-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-zinc-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            aria-pressed={asTable}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-300 px-2.5 text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            {asTable ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}
            {asTable ? 'Chart' : 'Table'}
          </button>
        </div>
      </header>
      <div className={clsx('p-4 transition-opacity sm:p-5', dim && 'opacity-50')}>{asTable ? <div className="max-h-80 overflow-y-auto">{table}</div> : children}</div>
    </section>
  );
}

export function DataTableSimple({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-zinc-200 text-left text-[12px] font-semibold text-zinc-500 uppercase">
          {head.map((h, i) => (
            <th key={h} scope="col" className={clsx('py-2', i > 0 && 'text-right')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-zinc-100 last:border-0">
            {r.map((c, j) => (
              <td key={j} className={clsx('py-1.5', j > 0 && 'tnum text-right font-mono')}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Single-series column chart (revenue over time). Thin columns (≤24 px) with
 * 4 px rounded data-ends, square at the baseline; recessive 1 px grid; one
 * tooltip following pointer or ←/→ keys.
 */
export function ColumnChart({ data, format, height = 200, label }: { data: Datum[]; format: (n: number) => string; height?: number; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const tipId = useId();
  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = useMemo(() => niceTicks(max), [max]);
  const top = ticks[ticks.length - 1] || 1;
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));

  const onKey = (e: KeyboardEvent) => {
    if (!data.length) return;
    if (e.key === 'ArrowRight') setActive((a) => Math.min(data.length - 1, (a ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? data.length) - 1));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };
  const cur = active != null ? data[active] : undefined;

  if (!data.length) return <p className="py-12 text-center text-sm text-zinc-500">No data in this range.</p>;

  return (
    <div className="flex gap-2">
      {/* y-axis */}
      <div className="relative w-12 shrink-0" style={{ height }} aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="tnum absolute right-0 -translate-y-1/2 text-[11px] text-zinc-500" style={{ top: `${(1 - t / top) * 100}%` }}>
            {format(t)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          role="img"
          tabIndex={0}
          aria-label={`${label}. Use left and right arrow keys to read values.`}
          aria-describedby={cur ? tipId : undefined}
          onKeyDown={onKey}
          onMouseLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          className="relative rounded-sm outline-offset-4"
          style={{ height }}
        >
          {ticks.map((t) => (
            <div key={t} className={clsx('absolute inset-x-0 border-t', t === 0 ? 'border-zinc-400' : 'border-grid')} style={{ top: `${(1 - t / top) * 100}%` }} aria-hidden />
          ))}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {data.map((d, i) => (
              <div key={d.key} className="flex h-full min-w-0 flex-1 cursor-default items-end justify-center" onMouseEnter={() => setActive(i)}>
                <div
                  className={clsx('w-full max-w-6 rounded-t-[4px] transition-opacity', active != null && active !== i ? 'bg-series-1/45' : 'bg-series-1')}
                  style={{ height: `${(d.value / top) * 100}%`, minHeight: d.value > 0 ? 2 : 0 }}
                />
              </div>
            ))}
          </div>
          {cur && active != null && (
            <div
              id={tipId}
              role="status"
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-left whitespace-nowrap shadow-md"
              style={{ left: `${Math.min(85, Math.max(15, ((active + 0.5) / data.length) * 100))}%` }}
            >
              <span className="block text-[11px] text-zinc-500">{cur.label}</span>
              <span className="tnum block font-mono text-sm font-semibold text-zinc-900">{format(cur.value)}</span>
            </div>
          )}
        </div>
        {/* x-axis labels */}
        <div className="mt-1.5 flex gap-[2px]" aria-hidden>
          {data.map((d, i) => (
            <span key={d.key} className="min-w-0 flex-1 overflow-visible text-center text-[11px] whitespace-nowrap text-zinc-500">
              {i % labelEvery === 0 ? (d.short ?? d.label) : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Ranked horizontal bars (top services / parts). Values are direct-labelled in
 * text ink; the bar carries magnitude only.
 */
export function BarList({ data, format = (n) => String(n), max: forcedMax, detail }: { data: Datum[]; format?: (n: number) => string; max?: number; detail?: (d: Datum) => ReactNode }) {
  const max = forcedMax ?? Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-8 text-center text-sm text-zinc-500">No data in this range.</p>;
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.key} className="group" title={`${d.label}: ${format(d.value)}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-zinc-800">{d.label}</span>
            <span className="tnum shrink-0 font-mono font-semibold text-zinc-900">{format(d.value)}</span>
          </div>
          {detail && <div className="text-[12px] text-zinc-500">{detail(d)}</div>}
          <div className="mt-1 h-2.5 rounded-r-[4px] bg-zinc-100">
            <div className="h-full rounded-r-[4px] bg-series-1 transition-[width] group-hover:opacity-85" style={{ width: `${Math.max(1, (d.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
