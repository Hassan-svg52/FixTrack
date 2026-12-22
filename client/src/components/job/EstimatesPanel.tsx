import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, FilePlus2, PackageCheck, Pencil, Send, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { clsx } from 'clsx';
import { useToast } from '../../context/ToastContext';
import { ApiError, api, errorMessage } from '../../lib/api';
import { dateTime, money } from '../../lib/format';
import type { Estimate, EstimateStatus, JobDetail, LineItem, Role } from '../../lib/types';
import { Badge, Mono } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Field, Input, Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { Alert, EmptyState } from '../ui/States';
import { EstimateEditor } from './EstimateEditor';

const EST_TONE: Record<EstimateStatus, 'muted' | 'warning' | 'success' | 'danger'> = { draft: 'muted', sent: 'warning', approved: 'success', rejected: 'danger' };
const EST_LABEL: Record<EstimateStatus, string> = { draft: 'Draft', sent: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected' };

function Lines({ est, canUse, onUse, onReorder, using }: { est: Estimate; canUse: boolean; onUse: (l: LineItem) => void; onReorder: (l: LineItem) => void; using: string | null }) {
  return (
    <div className="overflow-hidden rounded-md border border-zinc-200">
      <ul className="divide-y divide-zinc-100">
        {est.lineItems.map((l) => (
          <li key={l._id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-3 py-2.5 text-sm sm:grid-cols-[4.5rem_minmax(0,1fr)_6rem_6.5rem] sm:items-center">
            <span className="hidden text-[11px] font-semibold tracking-wide text-zinc-500 uppercase sm:block">{l.type === 'labor' ? 'Labour' : 'Part'}</span>
            <div className="min-w-0">
              <p className="break-words text-zinc-900">{l.description}</p>
              <p className="text-[12px] text-zinc-500">
                <span className="sm:hidden">{l.type === 'labor' ? 'Labour · ' : 'Part · '}</span>
                {l.sku && <Mono>{l.sku} · </Mono>}
                <span className="tnum">
                  {l.qty}
                  {l.type === 'labor' ? ' h' : ''} × {money(l.unitPrice)}
                </span>
                {l.type === 'part' && l.stockQty !== undefined && !l.used && <span className={clsx(l.stockQty < l.qty && 'font-semibold text-red-700')}> · {l.stockQty} in stock</span>}
              </p>
              {l.type === 'part' && est.status === 'approved' && (
                <div className="mt-1.5">
                  {l.used ? (
                    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-green-800">
                      <PackageCheck className="size-3.5" aria-hidden /> Fitted {l.usedAt ? `· ${dateTime(l.usedAt)}` : ''}
                    </span>
                  ) : canUse ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" loading={using === l._id} onClick={() => onUse(l)} icon={<PackageCheck className="size-4" />}>
                        Confirm used
                      </Button>
                      {(l.stockQty ?? 0) < l.qty && (
                        <Button size="sm" variant="ghost" onClick={() => onReorder(l)}>
                          Request reorder
                        </Button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[12px] text-zinc-500">Not yet fitted</span>
                  )}
                </div>
              )}
            </div>
            <span className="hidden text-right text-zinc-600 tnum sm:block">
              {l.qty}
              {l.type === 'labor' ? ' h' : ''}
            </span>
            <span className="col-start-2 row-start-1 text-right font-mono text-zinc-900 sm:col-start-auto sm:row-auto">{money(l.total)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-1 border-t border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm">
        {[
          ['Labour', est.subtotalLabor],
          ['Parts', est.subtotalParts],
          [`Tax (${est.taxRate}%)`, est.tax],
        ].map(([k, v]) => (
          <div key={k as string} className="flex justify-between text-zinc-600">
            <dt>{k}</dt>
            <dd className="font-mono">{money(v as number)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-zinc-200 pt-1.5 font-semibold text-zinc-950">
          <dt>Total</dt>
          <dd className="font-mono">{money(est.total)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** FR-6 — estimate list with role-specific actions; FR-8.2/8.4 part usage confirmation. */
export function EstimatesPanel({ detail, role }: { detail: JobDetail; role: Role }) {
  const { job, estimates } = detail;
  const qc = useQueryClient();
  const toast = useToast();
  const [editor, setEditor] = useState<{ kind: 'primary' | 'addon'; estimate?: Estimate } | null>(null);
  const [decision, setDecision] = useState<{ est: Estimate; decision: 'approve' | 'reject' } | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [reorder, setReorder] = useState<LineItem | null>(null);
  const [reorderQty, setReorderQty] = useState('1');
  const [using, setUsing] = useState<string | null>(null);
  const [usageError, setUsageError] = useState<{ line: LineItem; message: string } | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ['job', job._id] });
  const staff = role !== 'customer';
  const primary = estimates.find((e) => e.kind === 'primary');
  const pendingAddon = estimates.some((e) => e.kind === 'addon' && (e.status === 'draft' || e.status === 'sent'));
  const canCreatePrimary = staff && !primary && ['received', 'diagnosed'].includes(job.status);
  const canCreateAddon = staff && primary?.status === 'approved' && ['approved', 'in_repair'].includes(job.status) && !pendingAddon;

  const send = useMutation({
    mutationFn: (id: string) => api.post(`/estimates/${id}/send`),
    onSuccess: () => {
      toast.success('Estimate sent', 'The customer has been notified by email and in the app.');
      void refresh();
    },
    onError: (e) => toast.error('Could not send estimate', errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/estimates/${id}`),
    onSuccess: () => void refresh(),
    onError: (e) => toast.error('Could not delete draft', errorMessage(e)),
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: 'approve' | 'reject'; note: string }) => api.post(`/estimates/${v.id}/decision`, { decision: v.decision, note: v.note }),
    onSuccess: (_d, v) => {
      toast.success(v.decision === 'approve' ? 'Estimate approved' : 'Estimate rejected', v.decision === 'approve' ? 'The workshop can now start the work.' : 'The workshop will revise and resend it.');
      setDecision(null);
      void refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields.note) setNoteError(e.fields.note);
      else toast.error('Could not record decision', errorMessage(e));
    },
  });
  const usePart = useMutation({
    mutationFn: (v: { estId: string; line: LineItem }) => api.post<{ part: { name: string; stockQty: number } }>(`/estimates/${v.estId}/lines/${v.line._id}/use`),
    onMutate: (v) => {
      setUsing(v.line._id);
      setUsageError(null);
    },
    onSettled: () => setUsing(null),
    onSuccess: (d) => {
      toast.success('Part fitted', `${d.part.name}: ${d.part.stockQty} left in stock.`);
      void refresh();
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (e, v) => {
      setUsageError({ line: v.line, message: errorMessage(e) });
      void refresh();
    },
  });
  const requestReorder = useMutation({
    mutationFn: (v: { partId: string; qty: number }) => api.post(`/inventory/${v.partId}/reorder-requests`, { qty: v.qty, jobCardId: job._id, note: `Needed for ${job.roNumber}` }),
    onSuccess: () => {
      toast.success('Reorder requested', 'The admin has been notified.');
      setReorder(null);
      setUsageError(null);
    },
    onError: (e) => toast.error('Could not request reorder', errorMessage(e)),
  });

  const openDecision = (est: Estimate, d: 'approve' | 'reject') => {
    setNote('');
    setNoteError('');
    setDecision({ est, decision: d });
  };
  const submitDecision = () => {
    if (!decision) return;
    if ((decision.decision === 'reject' || role === 'admin') && note.trim().length < 3) {
      setNoteError(role === 'admin' ? 'Record how the customer gave this decision' : 'Tell the workshop why, so they can revise it');
      return;
    }
    decide.mutate({ id: decision.est._id, decision: decision.decision, note: note.trim() });
  };

  return (
    <Panel
      title="Estimates"
      subtitle={role === 'customer' ? 'Nothing beyond inspection starts until you approve.' : 'Line-itemised labour and parts.'}
      actions={
        <>
          {canCreatePrimary && (
            <Button size="sm" icon={<FilePlus2 className="size-4" />} onClick={() => setEditor({ kind: 'primary' })}>
              Create estimate
            </Button>
          )}
          {canCreateAddon && (
            <Button size="sm" variant="secondary" icon={<FilePlus2 className="size-4" />} onClick={() => setEditor({ kind: 'addon' })}>
              Add-on estimate
            </Button>
          )}
        </>
      }
    >
      {estimates.length === 0 ? (
        <EmptyState
          title={role === 'customer' ? 'No estimate yet' : 'No estimate created'}
          message={role === 'customer' ? 'You will be notified as soon as the technician sends one for your approval.' : job.status === 'received' ? 'Record the diagnosis, then build the estimate.' : undefined}
        />
      ) : (
        <div className="space-y-6">
          {usageError && (
            <Alert tone="error" title="Part could not be marked as used">
              {usageError.message}{' '}
              {usageError.line.partId && (
                <button type="button" className="font-semibold underline" onClick={() => (setReorder(usageError.line), setReorderQty(String(usageError.line.qty)))}>
                  Request reorder
                </button>
              )}
            </Alert>
          )}
          {estimates.map((est) => {
            const canUse = staff && est.status === 'approved' && job.status === 'in_repair';
            return (
              <article key={est._id} className="space-y-3">
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-900">{est.kind === 'addon' ? 'Add-on estimate' : 'Estimate'}</h3>
                    {est.revision > 1 && <Badge tone="muted">Rev. {est.revision}</Badge>}
                    <Badge tone={EST_TONE[est.status]}>{EST_LABEL[est.status]}</Badge>
                  </div>
                  <p className="text-[12px] text-zinc-500">
                    {est.decidedAt ? `Decided ${dateTime(est.decidedAt)}` : est.sentAt ? `Sent ${dateTime(est.sentAt)}` : `Created ${dateTime(est.createdAt)}`}
                  </p>
                </header>
                {est.notes && <p className="rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-700">{est.notes}</p>}
                {est.status === 'rejected' && est.customerNote && (
                  <Alert tone="warning" title="Rejected by customer">
                    “{est.customerNote}”{staff && ' — revise and resend to continue.'}
                  </Alert>
                )}
                <Lines est={est} canUse={canUse} using={using} onUse={(line) => usePart.mutate({ estId: est._id, line })} onReorder={(l) => (setReorder(l), setReorderQty(String(l.qty)))} />

                <div className="flex flex-wrap gap-2">
                  {role === 'customer' && est.status === 'sent' && (
                    <>
                      <Button variant="success" icon={<CheckCircle2 className="size-4" />} onClick={() => openDecision(est, 'approve')}>
                        Approve {money(est.total)}
                      </Button>
                      <Button variant="secondary" icon={<XCircle className="size-4" />} onClick={() => openDecision(est, 'reject')}>
                        Reject
                      </Button>
                    </>
                  )}
                  {staff && (est.status === 'draft' || est.status === 'rejected') && (
                    <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditor({ kind: est.kind, estimate: est })}>
                      {est.status === 'rejected' ? 'Revise' : 'Edit'}
                    </Button>
                  )}
                  {staff && est.status === 'draft' && (
                    <Button size="sm" icon={<Send className="size-4" />} loading={send.isPending && send.variables === est._id} onClick={() => send.mutate(est._id)}>
                      Send to customer
                    </Button>
                  )}
                  {staff && est.status === 'draft' && est.revision === 1 && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => remove.mutate(est._id)}>
                      Delete draft
                    </Button>
                  )}
                  {role === 'admin' && est.status === 'sent' && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => openDecision(est, 'approve')}>
                        Record approval
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openDecision(est, 'reject')}>
                        Record rejection
                      </Button>
                    </>
                  )}
                </div>
                {est.revisions.length > 0 && (
                  <details className="text-[13px] text-zinc-600">
                    <summary className="cursor-pointer font-medium text-zinc-700">Previous revisions ({est.revisions.length})</summary>
                    <ul className="mt-2 space-y-1">
                      {est.revisions.map((r) => (
                        <li key={r.revision}>
                          Rev. {r.revision}: <span className="font-mono">{money(r.total)}</span> — {r.status}
                          {r.customerNote && ` (“${r.customerNote}”)`}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}

      {editor && <EstimateEditor open onClose={() => setEditor(null)} jobId={job._id} kind={editor.kind} estimate={editor.estimate} />}

      <Modal
        open={Boolean(decision)}
        onClose={() => setDecision(null)}
        size="sm"
        title={decision?.decision === 'approve' ? `Approve ${money(decision?.est.total)}?` : 'Reject this estimate?'}
        description={
          role === 'admin'
            ? 'You are recording the customer’s decision on their behalf. It is logged with your name.'
            : decision?.decision === 'approve'
              ? 'The workshop will start the work listed in this estimate.'
              : 'The workshop will revise the estimate and send it again.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecision(null)}>
              Back
            </Button>
            <Button variant={decision?.decision === 'approve' ? 'success' : 'danger'} loading={decide.isPending} onClick={submitDecision}>
              {decision?.decision === 'approve' ? 'Approve estimate' : 'Reject estimate'}
            </Button>
          </>
        }
      >
        <Field
          label={role === 'admin' ? 'How did the customer decide?' : decision?.decision === 'reject' ? 'Reason' : 'Message to the workshop (optional)'}
          error={noteError}
          required={role === 'admin' || decision?.decision === 'reject'}
        >
          {(p) => <Textarea {...p} value={note} maxLength={500} placeholder={role === 'admin' ? 'e.g. Approved by phone at 10:40' : decision?.decision === 'reject' ? 'e.g. Please quote without the rotor replacement' : ''} onChange={(e) => (setNote(e.target.value), setNoteError(''))} />}
        </Field>
      </Modal>

      <Modal
        open={Boolean(reorder)}
        onClose={() => setReorder(null)}
        size="sm"
        title="Request a reorder"
        description={reorder ? `${reorder.description} — the admin will be notified.` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReorder(null)}>
              Cancel
            </Button>
            <Button loading={requestReorder.isPending} onClick={() => reorder?.partId && Number(reorderQty) >= 1 && requestReorder.mutate({ partId: reorder.partId, qty: Number(reorderQty) })}>
              Send request
            </Button>
          </>
        }
      >
        <Field label="Quantity needed" error={Number(reorderQty) >= 1 ? undefined : 'At least 1'}>
          {(p) => <Input {...p} inputMode="numeric" className="tnum" value={reorderQty} onChange={(e) => setReorderQty(e.target.value)} />}
        </Field>
        <p className="mt-3 flex items-start gap-2 text-[13px] text-zinc-500">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Stock is never allowed below zero; the part can be marked as used once restocked.
        </p>
      </Modal>
    </Panel>
  );
}
