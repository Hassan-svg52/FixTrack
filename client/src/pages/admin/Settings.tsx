import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable } from '../../components/ui/DataTable';
import { Checkbox, Field, Input, Textarea } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Alert, EmptyState, QueryView } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { WEEKDAYS } from '../../lib/constants';
import { money, num, setCurrency } from '../../lib/format';
import type { ServiceCategory, ShopSettings } from '../../lib/types';

function ShopForm({ shop }: { shop: ShopSettings }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [newSlot, setNewSlot] = useState('');
  const f = useForm(
    {
      name: shop.name,
      tagline: shop.tagline,
      address: shop.address,
      phone: shop.phone,
      email: shop.email,
      openingHours: shop.openingHours,
      currency: shop.currency,
      taxRate: String(shop.taxRate),
      dailyCapacity: String(shop.dailyCapacity),
      slotCapacity: String(shop.slotCapacity),
      slots: shop.slots,
      workingDays: shop.workingDays,
    },
    (v) => ({
      name: v.name.trim() ? undefined : 'Enter the shop name',
      currency: !/^[A-Za-z]{3}$/.test(v.currency.trim()) ? '3-letter code, e.g. PKR' : undefined,
      taxRate: !(Number(v.taxRate) >= 0 && Number(v.taxRate) <= 50) || v.taxRate.trim() === '' ? '0–50 %' : undefined,
      dailyCapacity: !/^\d+$/.test(v.dailyCapacity) || Number(v.dailyCapacity) < 1 ? 'At least 1' : undefined,
      slotCapacity: !/^\d+$/.test(v.slotCapacity) || Number(v.slotCapacity) < 1 ? 'At least 1' : Number(v.slotCapacity) > Number(v.dailyCapacity) ? 'Cannot exceed daily capacity' : undefined,
      slots: v.slots.length === 0 ? 'Add at least one slot' : undefined,
      workingDays: v.workingDays.length === 0 ? 'Select at least one day' : undefined,
    }),
  );
  const m = useMutation({
    mutationFn: () => {
      const v = f.values;
      return api.patch<{ shop: ShopSettings }>('/shop/settings', { ...v, currency: v.currency.toUpperCase(), taxRate: Number(v.taxRate), dailyCapacity: Number(v.dailyCapacity), slotCapacity: Number(v.slotCapacity) });
    },
    onSuccess: (d) => {
      setCurrency(d.shop.currency);
      toast.success('Settings saved');
      void qc.invalidateQueries({ queryKey: ['shop-settings'] });
      void qc.invalidateQueries({ queryKey: ['public-shop'] });
    },
    onError: f.applyServerError,
  });
  const addSlot = () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(newSlot)) return f.setErrors((e) => ({ ...e, slots: 'Use 24-hour HH:mm' }));
    f.set('slots', [...new Set([...f.values.slots, newSlot])].sort());
    setNewSlot('');
  };
  const text = (k: 'name' | 'tagline' | 'phone' | 'email' | 'openingHours', label: string) => (
    <Field label={label} error={f.errors[k]} required={k === 'name'}>
      {(p) => <Input {...p} value={f.values[k]} onChange={(e) => f.set(k, e.target.value)} />}
    </Field>
  );
  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (f.check()) m.mutate();
      }}
    >
      {f.formError && <Alert>{f.formError}</Alert>}
      <Panel title="Workshop profile" subtitle="Shown on the public page, emails and invoices.">
        <div className="grid gap-4 sm:grid-cols-2">
          {text('name', 'Name')}
          {text('tagline', 'Tagline')}
          {text('phone', 'Phone')}
          {text('email', 'Email')}
          {text('openingHours', 'Opening hours (display)')}
          <Field label="Address" error={f.errors.address}>
            {(p) => <Textarea {...p} rows={2} value={f.values.address} onChange={(e) => f.set('address', e.target.value)} />}
          </Field>
        </div>
      </Panel>
      <Panel title="Billing">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Currency" error={f.errors.currency} required>
            {(p) => <Input {...p} mono maxLength={3} value={f.values.currency} onChange={(e) => f.set('currency', e.target.value.toUpperCase())} />}
          </Field>
          <Field label="Tax rate (%)" error={f.errors.taxRate} hint="Applied to new estimates & invoices" required>
            {(p) => <Input {...p} mono inputMode="decimal" value={f.values.taxRate} onChange={(e) => f.set('taxRate', e.target.value)} />}
          </Field>
        </div>
      </Panel>
      <Panel title="Booking capacity" subtitle="Online bookings are refused once a slot or the day is full.">
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Vehicles per day" error={f.errors.dailyCapacity} required>
              {(p) => <Input {...p} mono inputMode="numeric" value={f.values.dailyCapacity} onChange={(e) => f.set('dailyCapacity', e.target.value.replace(/\D/g, ''))} />}
            </Field>
            <Field label="Vehicles per slot" error={f.errors.slotCapacity} required>
              {(p) => <Input {...p} mono inputMode="numeric" value={f.values.slotCapacity} onChange={(e) => f.set('slotCapacity', e.target.value.replace(/\D/g, ''))} />}
            </Field>
          </div>
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-zinc-800">Working days</legend>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d, i) => {
                const on = f.values.workingDays.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => f.set('workingDays', on ? f.values.workingDays.filter((x) => x !== i) : [...f.values.workingDays, i].sort())}
                    className={clsx('h-9 w-12 rounded-md border text-[13px] font-semibold', on ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 bg-white text-zinc-700')}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            {f.errors.workingDays && <p className="mt-1.5 text-[13px] font-medium text-red-700">{f.errors.workingDays}</p>}
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-zinc-800">Drop-off slots</legend>
            <div className="flex flex-wrap items-center gap-2">
              {f.values.slots.map((s) => (
                <span key={s} className="inline-flex h-9 items-center gap-1 rounded-md border border-zinc-300 bg-zinc-50 pr-1 pl-3 font-mono text-sm">
                  {s}
                  <button type="button" aria-label={`Remove ${s}`} className="rounded p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900" onClick={() => f.set('slots', f.values.slots.filter((x) => x !== s))}>
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
              <span className="inline-flex items-center gap-1">
                <label className="sr-only" htmlFor="new-slot">
                  New slot
                </label>
                <Input id="new-slot" type="time" className="h-9 w-32" value={newSlot} onChange={(e) => setNewSlot(e.target.value)} />
                <Button size="sm" variant="secondary" onClick={addSlot} icon={<Plus className="size-4" />}>
                  Add
                </Button>
              </span>
            </div>
            {f.errors.slots && <p className="mt-1.5 text-[13px] font-medium text-red-700">{f.errors.slots}</p>}
          </fieldset>
        </div>
      </Panel>
      <div className="flex justify-end">
        <Button type="submit" loading={m.isPending}>
          Save settings
        </Button>
      </div>
    </form>
  );
}

function CategoryDialog({ category, onClose }: { category?: ServiceCategory; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const f = useForm(
    { name: category?.name ?? '', description: category?.description ?? '', basePrice: category ? String(category.basePrice) : '', estimatedHours: category ? String(category.estimatedHours) : '1', active: category?.active ?? true },
    (v) => ({
      name: v.name.trim().length < 2 ? 'Enter a name' : undefined,
      basePrice: !/^\d+(\.\d{1,2})?$/.test(v.basePrice) ? 'Enter a price' : undefined,
      estimatedHours: !(Number(v.estimatedHours) >= 0 && Number(v.estimatedHours) <= 100) || v.estimatedHours === '' ? '0–100 hours' : undefined,
    }),
  );
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f.values, basePrice: Number(f.values.basePrice), estimatedHours: Number(f.values.estimatedHours) };
      return category ? api.patch(`/service-categories/${category._id}`, body) : api.post('/service-categories', body);
    },
    onSuccess: () => {
      toast.success(category ? 'Service updated' : 'Service added');
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['public-shop'] });
      onClose();
    },
    onError: f.applyServerError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={category ? `Edit ${category.name}` : 'Add service'}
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
        <Field label="Name" error={f.errors.name} required>
          {(p) => <Input {...p} value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />}
        </Field>
        <Field label="Description" error={f.errors.description}>
          {(p) => <Textarea {...p} rows={2} maxLength={300} value={f.values.description} onChange={(e) => f.set('description', e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From price" error={f.errors.basePrice} required>
            {(p) => <Input {...p} mono inputMode="decimal" value={f.values.basePrice} onChange={(e) => f.set('basePrice', e.target.value)} />}
          </Field>
          <Field label="Typical hours" error={f.errors.estimatedHours} required>
            {(p) => <Input {...p} mono inputMode="decimal" value={f.values.estimatedHours} onChange={(e) => f.set('estimatedHours', e.target.value)} />}
          </Field>
        </div>
        <Checkbox label="Offered for online booking" checked={f.values.active} onChange={(v) => f.set('active', v)} />
      </div>
    </Modal>
  );
}

/** Shop configuration (FR-3 capacity, FR-9 tax/currency) and service catalogue. */
export default function Settings() {
  const shop = useQuery({ queryKey: ['shop-settings'], queryFn: () => api.get<{ shop: ShopSettings }>('/shop/settings') });
  const cats = useQuery({ queryKey: ['categories', 'all'], queryFn: () => api.get<{ categories: ServiceCategory[] }>('/service-categories', { all: 'true' }) });
  const [dialog, setDialog] = useState<{ category?: ServiceCategory } | null>(null);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" subtitle="Workshop profile, billing and booking rules." />
      <div className="space-y-5">
        <QueryView query={shop}>{(d) => <ShopForm key={d.shop._id} shop={d.shop} />}</QueryView>
        <Panel title="Services" subtitle="Categories customers can book and intake can select." actions={<Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setDialog({})}>Add service</Button>} bodyClassName="p-0">
          <QueryView query={cats}>
            {(d) => (
              <DataTable
                rows={d.categories}
                rowKey={(c) => c._id}
                onRowClick={(c) => setDialog({ category: c })}
                empty={<EmptyState title="No services yet" />}
                mobileTitle={(c) => <span className="text-sm font-semibold">{c.name}</span>}
                columns={[
                  { key: 'name', header: 'Service', hideOnMobile: true, cell: (c) => <span className="font-medium">{c.name}<span className="block max-w-sm truncate text-[12px] font-normal text-zinc-500">{c.description}</span></span> },
                  { key: 'price', header: 'From', align: 'right', cell: (c) => <span className="tnum font-mono">{money(c.basePrice)}</span> },
                  { key: 'hours', header: 'Hours', align: 'right', cell: (c) => <span className="tnum font-mono">{num(c.estimatedHours, 1)}</span> },
                  { key: 'active', header: 'Status', align: 'right', cell: (c) => <Badge tone={c.active === false ? 'muted' : 'success'}>{c.active === false ? 'Hidden' : 'Active'}</Badge> },
                ]}
              />
            )}
          </QueryView>
        </Panel>
      </div>
      {dialog && <CategoryDialog category={dialog.category} onClose={() => setDialog(null)} />}
    </div>
  );
}
