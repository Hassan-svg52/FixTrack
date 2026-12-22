import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { Field, Input, Textarea } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Alert, EmptyState, QueryView } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { isEmail, isPhone, useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { date } from '../../lib/format';
import type { Paged, User } from '../../lib/types';

type CustomerRow = User & { vehicleCount: number };

function NewCustomer({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const f = useForm({ name: '', email: '', phone: '', address: '' }, (v) => ({
    name: v.name.trim().length < 2 ? 'Enter the full name' : undefined,
    email: !isEmail(v.email) ? 'Enter a valid email address' : undefined,
    phone: !isPhone(v.phone) ? 'Enter a valid phone number' : undefined,
  }));
  const m = useMutation({
    mutationFn: () => api.post<{ customer: User }>('/users/customers', f.values),
    onSuccess: (d) => {
      toast.success('Customer added', 'A set-password email has been sent.');
      void qc.invalidateQueries({ queryKey: ['customers'] });
      navigate(`/app/customers/${d.customer._id}`);
    },
    onError: f.applyServerError,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add customer"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => f.check() && m.mutate()}>
            Add customer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {f.formError && <Alert>{f.formError}</Alert>}
        <Field label="Full name" error={f.errors.name} required>
          {(p) => <Input {...p} autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" error={f.errors.email} required>
            {(p) => <Input {...p} type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} />}
          </Field>
          <Field label="Phone" error={f.errors.phone} required>
            {(p) => <Input {...p} type="tel" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} />}
          </Field>
        </div>
        <Field label="Address" error={f.errors.address}>
          {(p) => <Textarea {...p} rows={2} value={f.values.address} onChange={(e) => f.set('address', e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

/** FR-2.5 — customer directory with search by name, email, phone or plate. */
export default function Customers() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => (setDebounced(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);
  const q = useQuery({
    queryKey: ['customers', debounced, page],
    queryFn: () => api.get<Paged<CustomerRow>>('/users/customers', { search: debounced || undefined, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="Customers" subtitle="Search by name, email, phone or number plate." actions={<Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add customer</Button>} />
      <label className="relative mb-4 block max-w-md">
        <span className="sr-only">Search customers</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
        <Input className="pl-9" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <Panel bodyClassName="p-0">
        <QueryView query={q}>
          {(d) => (
            <>
              <DataTable
                rows={d.items}
                rowKey={(c) => c._id}
                dim={q.isPlaceholderData}
                onRowClick={(c) => navigate(`/app/customers/${c._id}`)}
                empty={<EmptyState title="No customers found" message={debounced ? 'Try a different search.' : undefined} />}
                mobileTitle={(c) => <span className="text-sm font-semibold">{c.name}</span>}
                columns={[
                  { key: 'name', header: 'Name', hideOnMobile: true, cell: (c) => <span className="font-medium">{c.name}{c.isActive === false && <Badge tone="muted" className="ml-2">Inactive</Badge>}</span> },
                  { key: 'email', header: 'Email', cell: (c) => <span className="break-all">{c.email}</span> },
                  { key: 'phone', header: 'Phone', cell: (c) => <span className="font-mono">{c.phone}</span> },
                  { key: 'vehicles', header: 'Vehicles', align: 'right', cell: (c) => <span className="tnum font-mono">{c.vehicleCount}</span> },
                  { key: 'since', header: 'Since', align: 'right', hideOnMobile: true, cell: (c) => <span className="text-zinc-500">{date(c.createdAt)}</span> },
                ]}
              />
              <Pagination page={page} limit={d.limit} total={d.total} onPage={setPage} />
            </>
          )}
        </QueryView>
      </Panel>
      {adding && <NewCustomer onClose={() => setAdding(false)} />}
    </div>
  );
}
