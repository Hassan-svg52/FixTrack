import { clsx } from 'clsx';
import { Check, CircleSlash } from 'lucide-react';
import { JOB_FLOW, STATUS_HINT, STATUS_LABEL } from '../../lib/constants';
import { dateTime } from '../../lib/format';
import type { JobStatus, StatusLog } from '../../lib/types';

/**
 * FR-5.2 — visual progress through the fixed 8-stage workflow. Horizontal on
 * wide screens, vertical on phones; state is shown by icon + text, not colour alone.
 */
export function StatusStepper({ status, logs }: { status: JobStatus; logs: StatusLog[] }) {
  if (status === 'cancelled') {
    const log = logs.findLast((l) => l.toStatus === 'cancelled');
    return (
      <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4">
        <CircleSlash className="mt-0.5 size-5 shrink-0 text-red-700" aria-hidden />
        <div>
          <p className="font-semibold text-red-900">Job cancelled</p>
          <p className="text-sm text-red-800">{log?.note || STATUS_HINT.cancelled}</p>
        </div>
      </div>
    );
  }

  const currentIndex = JOB_FLOW.indexOf(status);
  const reachedAt = (s: JobStatus) => logs.findLast((l) => l.toStatus === s)?.timestamp;
  const pct = Math.round((currentIndex / (JOB_FLOW.length - 1)) * 100);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">
            Stage {currentIndex + 1} of {JOB_FLOW.length}
          </p>
          <p className="text-lg font-bold text-zinc-950">{STATUS_LABEL[status]}</p>
          <p className="text-sm text-zinc-600">{STATUS_HINT[status]}</p>
        </div>
        <div className="w-full sm:w-48" aria-hidden>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200">
            <div className="h-full rounded-full bg-zinc-900 transition-[width] duration-500" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-right font-mono text-[12px] text-zinc-500">{pct}%</p>
        </div>
      </div>

      <ol aria-label="Repair progress" className="grid gap-0 lg:grid-cols-8">
        {JOB_FLOW.map((s, i) => {
          const done = i < currentIndex || status === 'closed';
          const current = i === currentIndex && status !== 'closed';
          const at = reachedAt(s);
          return (
            <li key={s} aria-current={current ? 'step' : undefined} className="relative flex gap-3 pb-4 last:pb-0 lg:flex-col lg:items-center lg:gap-2 lg:pb-0 lg:text-center">
              {/* connector */}
              {i < JOB_FLOW.length - 1 && (
                <span
                  aria-hidden
                  className={clsx(
                    'absolute top-7 left-[13px] h-[calc(100%-22px)] w-0.5 lg:top-[13px] lg:left-[calc(50%+18px)] lg:h-0.5 lg:w-[calc(100%-36px)]',
                    i < currentIndex || status === 'closed' ? 'bg-zinc-900' : 'bg-zinc-200',
                  )}
                />
              )}
              <span
                className={clsx(
                  'relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 text-[12px] font-bold transition-colors',
                  done && 'border-zinc-900 bg-zinc-900 text-white',
                  current && 'border-signal-500 bg-signal-50 text-signal-700 ring-4 ring-signal-100',
                  !done && !current && 'border-zinc-300 bg-white text-zinc-400',
                )}
              >
                {done ? <Check className="size-4" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <div className="min-w-0 pt-0.5 lg:pt-0">
                <p className={clsx('text-sm leading-tight', current ? 'font-bold text-zinc-950' : done ? 'font-medium text-zinc-800' : 'text-zinc-400')}>
                  {STATUS_LABEL[s]}
                  <span className="sr-only">{done ? ' (completed)' : current ? ' (current)' : ' (upcoming)'}</span>
                </p>
                {at && (done || current) && <p className="mt-0.5 font-mono text-[11px] text-zinc-500">{dateTime(at)}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
