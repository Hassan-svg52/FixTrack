import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ApiError, api } from '../../lib/api';
import { money } from '../../lib/format';
import type { Estimate, Paged, Part } from '../../lib/types';
import { Button } from '../ui/Button';
import { Field, Input, Select, Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { Alert } from '../ui/States';

interface Row {
  key: number;
  type: 'labor' | 'part';
  description: string;
  partId: string;
  qty: string;
  unitPrice: string;
}

let seq = 0;
const newRow = (type: Row['type']): Row => ({ key: ++seq, type, description: '', partId: '', qty: '1', unitPrice: type === 'labor' ? '2500' : '' });

/** FR-6.1 / FR-6.5 — build or revise a line-itemised labour + parts estimate. */
export function EstimateEditor({ open, onClose, jobId, kind, estimate }: { open: boolean; onClose: () => void; jobId: string; kind: 'primary' | 'addon'; estimate?: Estimate }) {
  const qc = useQueryClient();
  const parts = useQuery({ queryKey: ['inventory', 'picker'], queryFn: () => api.get<Paged<Part>>('/inventory', { limit: 100 }), enabled: open, staleTime: 60_000 });
  const [rows, setRows] = useState<Row[]>(() =>
    estimate
      ? estimate.lineItems.map((l) => ({ key: ++seq, type: l.type, description: l.type === 'labor' ? l.description : '', partId: l.partId ?? '', qty: String(l.qty), unitPrice: String(l.unitPrice) }))
      : [newRow('labor'), newRow('part')],
  );
  const [notes, setNotes] = useState(estimate?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const partById = useMemo(() => new Map((parts.data?.items ?? []).map((p) => [p._id, p])), [parts.data]);
  const grouped = useMemo(() => {
    const g = new Map<string, Part[]>();
    for (const p of parts.data?.items ?? []) g.set(p.category, [...(g.get(p.category) ?? []), p]);
    return [...g.entries()];
  }, [parts.data]);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const lineTotal = (r: Row) => {
    const price = r.type === 'part' && r.unitPrice === '' ? (partById.get(r.partId)?.unitPrice ?? 0) : Number(r.unitPrice) || 0;
    return (Number(r.qty) || 0) * price;
  };
  const subtotal = rows.reduce((s, r) => s + lineTotal(r), 0);

  const validate = () => {
    const e: Record<string, string> = {};
    if (rows.length === 0) e.lineItems = 'Add at least one line item';
    rows.forEach((r, i) => {
      if (!(Number(r.qty) > 0)) e[`lineItems.${i}.qty`] = 'Qty > 0';
      if (r.type === 'part' && !Number.isInteger(Number(r.qty))) e[`lineItems.${i}.qty`] = 'Whole units';
      if (r.type === 'labor' && !r.description.trim()) e[`lineItems.${i}.description`] = 'Describe the labour';
      if (r.type === 'labor' && !(Number(r.unitPrice) >= 0 && r.unitPrice !== '')) e[`lineItems.${i}.unitPrice`] = 'Enter a rate';
      if (r.type === 'part' && !r.partId) e[`lineItems.${i}.partId`] = 'Choose a part';
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = useMutation({
    mutationFn: () => {
      const lineItems = rows.map((r) =>
        r.type === 'labor'
          ? { type: 'labor', description: r.description.trim(), qty: Number(r.qty), unitPrice: Number(r.unitPrice) }
          : { type: 'part', partId: r.partId, qty: Number(r.qty), ...(r.unitPrice !== '' ? { unitPrice: Number(r.unitPrice) } : {}) },
      );
      return estimate ? api.put<{ estimate: Estimate }>(`/estimates/${estimate._id}`, { lineItems, notes }) : api.post<{ estimate: Estimate }>(`/jobs/${jobId}/estimates`, { kind, lineItems, notes });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['job', jobId] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setFormError(err.message);
      } else setFormError('Could not save the estimate. Please try again.');
    },
  });

  const title = estimate ? (estimate.status === 'rejected' ? `Revise estimate (new rev. ${estimate.revision + 1})` : 'Edit estimate') : kind === 'addon' ? 'New add-on estimate' : 'New estimate';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      description={kind === 'addon' ? 'Only these extra items will need the customer’s approval.' : 'Saved as a draft — send it to the customer when ready.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => validate() && save.mutate()}>
            Save draft
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {formError && <Alert>{formError}</Alert>}
        {errors.lineItems && <Alert>{errors.lineItems}</Alert>}
        {estimate?.status === 'rejected' && estimate.customerNote && (
          <Alert tone="warning" title="Customer's reason for rejecting">
            “{estimate.customerNote}”
          </Alert>
        )}
        <ul className="space-y-3">
          {rows.map((r, i) => {
            const part = partById.get(r.partId);
            return (
              <li key={r.key} className="rounded-md border border-zinc-200 bg-zinc-50/60 p-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[7rem_minmax(0,1fr)_5rem_7rem_auto] sm:items-start">
                  <Field label="Type" className="col-span-1">
                    {(p) => (
                      <Select {...p} value={r.type} onChange={(e) => update(r.key, { ...newRow(e.target.value as Row['type']), key: r.key })}>
                        <option value="labor">Labour</option>
                        <option value="part">Part</option>
                      </Select>
                    )}
                  </Field>
                  {r.type === 'labor' ? (
                    <Field label="Description" error={errors[`lineItems.${i}.description`]} className="col-span-2 sm:col-span-1 sm:row-start-1 sm:col-start-2">
                      {(p) => <Input {...p} value={r.description} placeholder="e.g. Replace front pads" onChange={(e) => update(r.key, { description: e.target.value })} />}
                    </Field>
                  ) : (
                    <Field
                      label="Part"
                      error={errors[`lineItems.${i}.partId`]}
                      hint={part ? `${part.stockQty} in stock${part.stockQty <= part.reorderThreshold ? ' · low' : ''}` : parts.isPending ? 'Loading parts…' : undefined}
                      className="col-span-2 sm:col-span-1 sm:row-start-1 sm:col-start-2"
                    >
                      {(p) => (
                        <Select {...p} value={r.partId} onChange={(e) => update(r.key, { partId: e.target.value, unitPrice: '' })}>
                          <option value="">Choose a part…</option>
                          {grouped.map(([cat, list]) => (
                            <optgroup key={cat} label={cat}>
                              {list.map((pt) => (
                                <option key={pt._id} value={pt._id}>
                                  {pt.name} · {pt.sku} · {money(pt.unitPrice)} ({pt.stockQty} left)
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}
                  <Field label={r.type === 'labor' ? 'Hours' : 'Qty'} error={errors[`lineItems.${i}.qty`]}>
                    {(p) => <Input {...p} inputMode="decimal" className="tnum" value={r.qty} onChange={(e) => update(r.key, { qty: e.target.value })} />}
                  </Field>
                  <Field label={r.type === 'labor' ? 'Rate / h' : 'Unit price'} error={errors[`lineItems.${i}.unitPrice`]}>
                    {(p) => <Input {...p} inputMode="decimal" className="tnum" value={r.unitPrice} placeholder={part ? String(part.unitPrice) : ''} onChange={(e) => update(r.key, { unitPrice: e.target.value })} />}
                  </Field>
                  <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1 sm:flex-col sm:items-end sm:pt-6">
                    <span className="font-mono text-sm text-zinc-900">{money(lineTotal(r))}</span>
                    <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="rounded p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-700" aria-label={`Remove line ${i + 1}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setRows((r) => [...r, newRow('labor')])}>
            Labour
          </Button>
          <Button variant="secondary" size="sm" icon={<Plus className="size-4" />} onClick={() => setRows((r) => [...r, newRow('part')])}>
            Part
          </Button>
        </div>
        <Field label="Notes for the customer" hint="Optional — explain why the work is needed">
          {(p) => <Textarea {...p} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
        <div className="flex items-center justify-between border-t border-zinc-200 pt-3 text-sm">
          <span className="text-zinc-600">Subtotal (tax added on save)</span>
          <span className="font-mono text-base font-semibold">{money(subtotal)}</span>
        </div>
      </div>
    </Modal>
  );
}
