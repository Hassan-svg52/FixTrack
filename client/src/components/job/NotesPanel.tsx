import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { dateTime } from '../../lib/format';
import type { Job, Role } from '../../lib/types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Checkbox, Field, Textarea } from '../ui/Field';
import { Panel } from '../ui/Panel';
import { Alert } from '../ui/States';
import { useForm } from '../../hooks/useForm';

/** FR-4.6 — technician notes; internal notes never reach the customer (filtered server-side). */
export function NotesPanel({ job, role }: { job: Job; role: Role }) {
  const qc = useQueryClient();
  const staff = role !== 'customer';
  const [internal, setInternal] = useState(true);
  const form = useForm({ body: '' }, (v) => ({ body: v.body.trim() ? '' : 'Write a note first' }));
  const add = useMutation({
    mutationFn: () => api.post(`/jobs/${job._id}/notes`, { body: form.values.body.trim(), internal }),
    onSuccess: () => {
      form.reset({ body: '' });
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
    },
    onError: form.applyServerError,
  });

  if (!staff && job.notes.length === 0) return null;

  return (
    <Panel title={staff ? 'Technician notes' : 'Updates from the workshop'}>
      {job.notes.length === 0 ? (
        <p className="text-sm text-zinc-500">No notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {[...job.notes].reverse().map((n) => (
            <li key={n._id} className="rounded-md border border-zinc-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-zinc-900">
                  {n.authorName} <span className="font-normal text-zinc-500">· {dateTime(n.createdAt)}</span>
                </p>
                {staff && (n.internal ? <Badge tone="muted">Internal</Badge> : <Badge tone="info">Shared with customer</Badge>)}
              </div>
              <p className="mt-1 text-sm break-words whitespace-pre-line text-zinc-800">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
      {staff && !['closed', 'cancelled'].includes(job.status) && (
        <form noValidate onSubmit={(e) => (e.preventDefault(), form.check() && add.mutate())} className="mt-4 space-y-3 border-t border-zinc-200 pt-4">
          {form.formError && <Alert>{form.formError}</Alert>}
          <Field label="Add a note" error={form.errors.body}>
            {(p) => <Textarea {...p} value={form.values.body} maxLength={1000} onChange={(e) => form.set('body', e.target.value)} placeholder="Findings, measurements, supplier ETA…" />}
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Checkbox label="Internal only" description={internal ? 'Visible to staff only' : 'Customer will see this and be notified'} checked={internal} onChange={setInternal} />
            <Button type="submit" size="sm" loading={add.isPending} icon={internal ? <Lock className="size-3.5" /> : undefined}>
              Add note
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}
