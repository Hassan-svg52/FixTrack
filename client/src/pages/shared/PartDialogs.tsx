import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { Alert } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import type { Part } from '../../lib/types';

export function StockBadge({ part, compact }: { part: Pick<Part, 'stockQty' | 'reorderThreshold'>; compact?: boolean }) {
  if (part.stockQty === 0) return <Badge tone="danger">Out of stock</Badge>;
  if (part.stockQty <= part.reorderThreshold) return <Badge tone="warning">Low</Badge>;
  return compact ? null : <Badge tone="success">{part.stockQty} in stock</Badge>;
}

const isMoney = (s: string) => /^\d+(\.\d{1,2})?$/.test(s.trim());
const isInt = (s: string) => /^\d+$/.test(s.trim());

/** Create or edit catalogue data (stock changes go through StockDialog so they hit the ledger). */
export function PartDialog({ part, onClose, onSaved }: { part?: Part; onClose: () => void; onSaved?: (p: Part) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing = Boolean(part);
  const f = useForm(
    {
      name: part?.name ?? '',
      sku: part?.sku ?? '',
      category: part?.category ?? '',
      brand: part?.brand ?? '',
      unitPrice: part ? String(part.unitPrice) : '',
      costPrice: part?.costPrice != null ? String(part.costPrice) : '',
      stockQty: '0',
      reorderThreshold: part ? String(part.reorderThreshold) : '5',
      location: part?.location ?? '',
    },
    (v) => ({
      name: v.name.trim() ? undefined : 'Enter the part name',
      sku: !/^[A-Za-z0-9][A-Za-z0-9-]{1,29}$/.test(v.sku.trim()) ? '2–30 letters, digits or dashes' : undefined,
      category: v.category.trim() ? undefined : 'Enter a category',
      unitPrice: !isMoney(v.unitPrice) ? 'Enter a price, e.g. 24.50' : undefined,
      costPrice: v.costPrice && !isMoney(v.costPrice) ? 'Enter a valid amount' : undefined,
      stockQty: !editing && !isInt(v.stockQty) ? 'Whole units only' : undefined,
      reorderThreshold: !isInt(v.reorderThreshold) ? 'Whole units only' : undefined,
    }),
  );
  const m = useMutation({
    mutationFn: () => {
      const v = f.values;
      const body = { name: v.name, sku: v.sku, category: v.category, brand: v.brand, location: v.location, unitPrice: Number(v.unitPrice), costPrice: Number(v.costPrice || 0), reorderThreshold: Number(v.reorderThreshold) };
      return editing ? api.patch<{ part: Part }>(`/inventory/${part!._id}`, body) : api.post<{ part: Part }>('/inventory', { ...body, stockQty: Number(v.stockQty) });
    },
    onSuccess: (d) => {
      toast.success(editing ? 'Part updated' : 'Part added');
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      onSaved?.(d.part);
      onClose();
    },
    onError: f.applyServerError,
  });
  const field = (k: keyof typeof f.values, label: string, opts: { mono?: boolean; required?: boolean; hint?: string; inputMode?: 'decimal' | 'numeric' } = {}) => (
    <Field label={label} error={f.errors[k]} required={opts.required} hint={opts.hint}>
      {(p) => <Input {...p} mono={opts.mono} inputMode={opts.inputMode} value={f.values[k]} onChange={(e) => f.set(k, k === 'sku' ? e.target.value.toUpperCase() : e.target.value)} />}
    </Field>
  );
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? `Edit ${part!.name}` : 'Add part'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => f.check() && m.mutate()}>
            {editing ? 'Save' : 'Add part'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {f.formError && <Alert>{f.formError}</Alert>}
        {field('name', 'Name', { required: true })}
        <div className="grid gap-4 sm:grid-cols-3">
          {field('sku', 'SKU', { mono: true, required: true })}
          {field('category', 'Category', { required: true })}
          {field('brand', 'Brand')}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('unitPrice', 'Sell price', { mono: true, required: true, inputMode: 'decimal' })}
          {field('costPrice', 'Cost price', { mono: true, inputMode: 'decimal', hint: 'Visible to admins only' })}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {!editing && field('stockQty', 'Opening stock', { mono: true, required: true, inputMode: 'numeric' })}
          {field('reorderThreshold', 'Reorder at', { mono: true, required: true, inputMode: 'numeric', hint: 'Alert when stock ≤ this' })}
          {field('location', 'Bin / location', { mono: true })}
        </div>
      </div>
    </Modal>
  );
}

/** FR-8.3 — restock or correct a count; every change lands in the stock ledger. */
export function StockDialog({ part, onClose }: { part: Part; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const f = useForm({ type: 'restock' as 'restock' | 'adjust', qty: '', note: '' }, (v) => {
    const n = Number(v.qty);
    if (!/^-?\d+$/.test(v.qty.trim()) || n === 0) return { qty: 'Enter a whole, non-zero quantity' };
    if (v.type === 'restock' && n < 0) return { qty: 'Restock must be positive — use "Correction" to remove units' };
    if (part.stockQty + n < 0) return { qty: `Only ${part.stockQty} in stock` };
    if (v.type === 'adjust' && v.note.trim().length < 3) return { note: 'Explain the correction (e.g. damaged, recount)' };
    return {};
  });
  const m = useMutation({
    mutationFn: () => api.post<{ part: Part }>(`/inventory/${part._id}/stock`, { type: f.values.type, qty: Number(f.values.qty), note: f.values.note }),
    onSuccess: (d) => {
      toast.success('Stock updated', `${d.part.name}: ${d.part.stockQty} in stock`);
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
    onError: f.applyServerError,
  });
  const after = part.stockQty + (Number(f.values.qty) || 0);
  return (
    <Modal
      open
      onClose={onClose}
      title="Update stock"
      description={`${part.name} · ${part.sku} · ${part.stockQty} in stock`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => f.check() && m.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {f.formError && <Alert>{f.formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            {(p) => (
              <Select {...p} value={f.values.type} onChange={(e) => f.set('type', e.target.value as 'restock' | 'adjust')}>
                <option value="restock">Restock (delivery)</option>
                <option value="adjust">Correction (+/−)</option>
              </Select>
            )}
          </Field>
          <Field label="Quantity" error={f.errors.qty} hint={f.values.qty && !f.errors.qty ? `New balance: ${after}` : f.values.type === 'adjust' ? 'Negative to remove' : undefined} required>
            {(p) => <Input {...p} mono inputMode="numeric" autoFocus value={f.values.qty} onChange={(e) => f.set('qty', e.target.value.replace(/[^\d-]/g, ''))} />}
          </Field>
        </div>
        <Field label="Note" error={f.errors.note} required={f.values.type === 'adjust'}>
          {(p) => <Textarea {...p} rows={2} maxLength={200} placeholder={f.values.type === 'restock' ? 'Supplier / PO number' : 'Reason'} value={f.values.note} onChange={(e) => f.set('note', e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

/** FR-8.4 — mechanic flags a shortage for the admin. */
export function ReorderDialog({ part, onClose, jobCardId }: { part: Pick<Part, '_id' | 'name' | 'sku' | 'stockQty'>; onClose: () => void; jobCardId?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const f = useForm({ qty: '1', note: '' }, (v) => ({ qty: !/^\d+$/.test(v.qty) || Number(v.qty) < 1 ? 'At least 1' : undefined }));
  const m = useMutation({
    mutationFn: () => api.post(`/inventory/${part._id}/reorder-requests`, { qty: Number(f.values.qty), note: f.values.note, ...(jobCardId ? { jobCardId } : {}) }),
    onSuccess: () => {
      toast.success('Reorder requested', 'The workshop admin has been notified.');
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
    onError: f.applyServerError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Request reorder"
      description={`${part.name} · ${part.sku} · ${part.stockQty} in stock`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => f.check() && m.mutate()}>
            Send request
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {f.formError && <Alert>{f.formError}</Alert>}
        <Field label="Quantity needed" error={f.errors.qty} required>
          {(p) => <Input {...p} mono inputMode="numeric" value={f.values.qty} onChange={(e) => f.set('qty', e.target.value.replace(/\D/g, ''))} />}
        </Field>
        <Field label="Note" error={f.errors.note}>
          {(p) => <Textarea {...p} rows={2} maxLength={300} placeholder="Which job needs it, urgency…" value={f.values.note} onChange={(e) => f.set('note', e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}
