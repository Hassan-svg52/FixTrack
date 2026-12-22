import { z } from 'zod';
import { objectId, pagination, plate, requiredText, searchQuery, text } from './common.js';

const currentYear = new Date().getFullYear();

export const createVehicleSchema = z.object({
  plateNumber: plate,
  make: requiredText('Make', 40),
  model: requiredText('Model', 60),
  year: z.coerce
    .number({ error: 'Enter the model year' })
    .int('Enter a whole year')
    .min(1950, 'Year must be 1950 or later')
    .max(currentYear + 1, `Year cannot be after ${currentYear + 1}`),
  mileage: z.coerce.number({ error: 'Enter the current mileage' }).int('Enter a whole number').min(0, 'Mileage cannot be negative').max(3_000_000),
  color: text(30).default(''),
  vin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[A-HJ-NPR-Z0-9]{11,17}$/.test(v), 'VIN must be 11–17 letters/digits (no I, O or Q)')
    .default(''),
  fuelType: z.enum(['petrol', 'diesel', 'hybrid', 'electric', 'cng', 'other']).default('petrol'),
  /** Admin only: register the vehicle for a customer. */
  ownerId: objectId('owner').optional(),
});

export const updateVehicleSchema = createVehicleSchema.omit({ ownerId: true, plateNumber: true }).partial().extend({
  plateNumber: plate.optional(),
});

export const listVehiclesQuery = pagination.extend({ search: searchQuery, ownerId: objectId('owner').optional() });
export const plateParams = z.object({ plate: z.string().trim().min(2).max(20) });
