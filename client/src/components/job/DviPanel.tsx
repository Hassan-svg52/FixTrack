import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { DVI_LABEL, DVI_TONE } from '../../lib/constants';
import { dateTime } from '../../lib/format';
import type { DviItem, DviResult, Job } from '../../lib/types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';

const RESULTS: DviResult[] = ['pass', 'attention', 'fail'];
const ACTIVE: Record<DviResult, string> = { unchecked: '', pass: 'bg-green-700 text-white border-green-700', attention: 'bg-amber-400 text-zinc-950 border-amber-400', fail: 'bg-red-700 text-white border-red-700' };

/** FR-4.5 — digital vehicle inspection: pass / attention / fail per item. */
export function DviPanel({ job, editable }: { job: Job; editable: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<DviItem[]>(job.dviChecklist);
  const summary = useMemo(() => {
    const c = { pass: 0, attention: 0, fail: 0, unchecked: 0 };
    job.dviChecklist.forEach((i) => c[i.result]++);
    return c;
  }, [job.dviChecklist]);

  const save = useMutation({
    mutationFn: () => api.put(`/jobs/${job._id}/dvi`, { items: items.map(({ category, item, result, note }) => ({ category, item, result, note })) }),
    onSuccess: () => {
      toast.success('Inspection saved');
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
    },
    onError: (e) => toast.error('Could not save inspection', errorMessage(e)),
  });

  const list = editing ? items : job.dviChecklist;
  const groups = [...new Set(list.map((i) => i.category))];

  return (
    <Panel
      title="Vehicle inspection (DVI)"
      subtitle={job.dviUpdatedAt ? `Updated ${dateTime(job.dviUpdatedAt)}` : 'Not yet inspected'}
      actions={
        editable &&
        (editing ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => (setEditing(false), setItems(job.dviChecklist))}>
              Cancel
            </Button>
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>
              Save inspection
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => (setItems(job.dviChecklist), setEditing(true))}>
            Edit inspection
          </Button>
        ))
      }
    >
      {!editing && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Badge tone="success">{summary.pass} pass</Badge>
          <Badge tone="warning">{summary.attention} attention</Badge>
          <Badge tone="danger">{summary.fail} fail</Badge>
          {summary.unchecked > 0 && <Badge tone="muted">{summary.unchecked} not checked</Badge>}
        </div>
      )}
      <div className="space-y-5">
        {groups.map((g) => (
          <div key={g}>
            <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">{g}</h3>
            <ul className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
              {list.map((it, idx) =>
                it.category !== g ? null : (
                  <li key={it._id ?? `${g}-${idx}`} className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 text-sm text-zinc-900">{it.item}</span>
                      {editing ? (
                        <div role="radiogroup" aria-label={`${it.item} result`} className="flex gap-1">
                          {RESULTS.map((r) => (
                            <button
                              key={r}
                              type="button"
                              role="radio"
                              aria-checked={it.result === r}
                              onClick={() => setItems((all) => all.map((x, i) => (i === idx ? { ...x, result: r } : x)))}
                              className={clsx('h-8 rounded border px-2.5 text-[12px] font-semibold', it.result === r ? ACTIVE[r] : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50')}
                            >
                              {DVI_LABEL[r]}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <Badge tone={DVI_TONE[it.result]}>{DVI_LABEL[it.result]}</Badge>
                      )}
                    </div>
                    {editing ? (
                      <input
                        aria-label={`${it.item} note`}
                        value={it.note}
                        maxLength={300}
                        placeholder="Note (optional)"
                        onChange={(e) => setItems((all) => all.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)))}
                        className="mt-2 h-8 w-full rounded border border-zinc-300 px-2 text-[13px] focus:border-zinc-900 focus:outline-none"
                      />
                    ) : (
                      it.note && <p className="mt-1 text-[13px] text-zinc-600">{it.note}</p>
                    )}
                  </li>
                ),
              )}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  );
}
