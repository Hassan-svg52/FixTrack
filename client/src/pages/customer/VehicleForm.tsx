import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { Alert } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { FUEL_TYPES } from '../../lib/constants';
import type { Vehicle } from '../../lib/types';

const YEAR = new Date().getFullYear();

/** FR-2.1 / FR-2.4 — add a vehicle or update its details & mileage. */
export function VehicleForm({ open, onClose, vehicle, ownerId, onSaved, initialPlate }: { open: boolean; onClose: () => void; vehicle?: Vehicle; ownerId?: string; onSaved?: (v: Vehicle) => void; initialPlate?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const form = useForm(
    {
      plateNumber: vehicle?.plateNumber ?? initialPlate ?? '',
      make: vehicle?.make ?? '',
      model: vehicle?.model ?? '',
      year: vehicle ? String(vehicle.year) : '',
      mileage: vehicle ? String(vehicle.mileage) : '',
      color: vehicle?.color ?? '',
      vin: vehicle?.vin ?? '',
      fuelType: vehicle?.fuelType ?? 'petrol',
    },
    (v) => ({
      plateNumber: !/^[A-Za-z0-9][A-Za-z0-9\s-]{1,13}[A-Za-z0-9]$/.test(v.plateNumber.trim()) ? 'Enter a valid number plate' : '',
      make: v.make.trim() ? '' : 'Enter the make',
      model: v.model.trim() ? '' : 'Enter the model',
      year: !(Number(v.year) >= 1950 && Number(v.year) <= YEAR + 1) ? `Year between 1950 and ${YEAR + 1}` : '',
      mileage: !/^\d+$/.test(v.mileage.trim()) ? 'Enter the current mileage (whole number)' : vehicle && Number(v.mileage) < vehicle.mileage ? `Cannot be below ${vehicle.mileage.toLocaleString()}` : '',
      vin: v.vin && !/^[A-HJ-NPR-Za-hj-npr-z0-9]{11,17}$/.test(v.vin.trim()) ? '11–17 letters/digits (no I, O, Q)' : '',
    }),
  );
  const m = useMutation({
    mutationFn: () => {
      const body = { ...form.values, year: Number(form.values.year), mileage: Number(form.values.mileage), ...(ownerId ? { ownerId } : {}) };
      if (vehicle) {
        const { plateNumber, ...rest } = body;
        return api.patch<{ vehicle: Vehicle }>(`/vehicles/${vehicle._id}`, plateNumber.toUpperCase() === vehicle.plateNumber ? rest : body);
      }
      return api.post<{ vehicle: Vehicle }>('/vehicles', body);
    },
    onSuccess: (d) => {
      toast.success(vehicle ? 'Vehicle updated' : 'Vehicle added');
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      void qc.invalidateQueries({ queryKey: ['vehicle'] });
      onSaved?.(d.vehicle);
      onClose();
    },
    onError: form.applyServerError,
  });
  const f = form.values;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={vehicle ? 'Edit vehicle' : 'Add a vehicle'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={m.isPending} onClick={() => form.check() && m.mutate()}>
            {vehicle ? 'Save changes' : 'Add vehicle'}
          </Button>
        </>
      }
    >
      <form noValidate onSubmit={(e) => (e.preventDefault(), form.check() && m.mutate())} className="grid gap-4 sm:grid-cols-2">
        {form.formError && (
          <div className="sm:col-span-2">
            <Alert>{form.formError}</Alert>
          </div>
        )}
        <Field label="Number plate" error={form.errors.plateNumber} required className="sm:col-span-2" hint={vehicle ? 'Contact the garage to correct a plate' : 'Used to find your vehicle at check-in'}>
          {(p) => <Input {...p} mono className="uppercase" autoCapitalize="characters" disabled={Boolean(vehicle) && !ownerId} value={f.plateNumber} onChange={(e) => form.set('plateNumber', e.target.value)} placeholder="ABC-1234" />}
        </Field>
        <Field label="Make" error={form.errors.make} required>
          {(p) => <Input {...p} value={f.make} onChange={(e) => form.set('make', e.target.value)} placeholder="Toyota" />}
        </Field>
        <Field label="Model" error={form.errors.model} required>
          {(p) => <Input {...p} value={f.model} onChange={(e) => form.set('model', e.target.value)} placeholder="Corolla" />}
        </Field>
        <Field label="Year" error={form.errors.year} required>
          {(p) => <Input {...p} inputMode="numeric" className="tnum" value={f.year} onChange={(e) => form.set('year', e.target.value)} placeholder={String(YEAR - 4)} />}
        </Field>
        <Field label="Mileage (km)" error={form.errors.mileage} required>
          {(p) => <Input {...p} inputMode="numeric" className="tnum" value={f.mileage} onChange={(e) => form.set('mileage', e.target.value)} />}
        </Field>
        <Field label="Fuel">
          {(p) => (
            <Select {...p} value={f.fuelType} onChange={(e) => form.set('fuelType', e.target.value)}>
              {FUEL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t[0]!.toUpperCase() + t.slice(1)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Colour">{(p) => <Input {...p} value={f.color} maxLength={30} onChange={(e) => form.set('color', e.target.value)} />}</Field>
        <Field label="VIN" error={form.errors.vin} hint="Optional" className="sm:col-span-2">
          {(p) => <Input {...p} mono className="uppercase" value={f.vin} maxLength={17} onChange={(e) => form.set('vin', e.target.value)} />}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
