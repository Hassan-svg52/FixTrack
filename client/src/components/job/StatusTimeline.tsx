import { STATUS_LABEL } from '../../lib/constants';
import { dateTime } from '../../lib/format';
import type { StatusLog } from '../../lib/types';

const ROLE: Record<string, string> = { admin: 'Admin', mechanic: 'Mechanic', customer: 'Customer' };

/** FR-4.3 — immutable audit trail: who changed what, and when. */
export function StatusTimeline({ logs }: { logs: StatusLog[] }) {
  return (
    <ol className="space-y-0">
      {[...logs].reverse().map((l, i) => (
        <li key={l._id} className="relative flex gap-3 pb-4 last:pb-0">
          {i < logs.length - 1 && <span className="absolute top-3 left-[5px] h-full w-px bg-zinc-200" aria-hidden />}
          <span className="relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-zinc-900 bg-white" aria-hidden />
          <div className="min-w-0 text-sm">
            <p className="text-zinc-900">
              {l.fromStatus ? (
                <>
                  <span className="text-zinc-500">{STATUS_LABEL[l.fromStatus]} →</span> <span className="font-semibold">{STATUS_LABEL[l.toStatus]}</span>
                </>
              ) : (
                <span className="font-semibold">{STATUS_LABEL[l.toStatus]}</span>
              )}
            </p>
            <p className="text-[12px] text-zinc-500">
              <span className="font-mono">{dateTime(l.timestamp)}</span> · {l.changedByName} ({ROLE[l.changedByRole] ?? l.changedByRole})
            </p>
            {l.note && <p className="mt-0.5 text-[13px] break-words text-zinc-700">“{l.note}”</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
