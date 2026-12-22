import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { shopRef, toJSONOptions } from './_shared.js';

/** Canonical plate key: upper-case, alphanumerics only ("abc-123 " → "ABC123"). */
export function normalizePlate(plate: string): string {
  return plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const vehicleSchema = new Schema(
  {
    shopId: shopRef,
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plateNumber: { type: String, required: true, trim: true, uppercase: true },
    /** FR-2.2 — unique lookup key per shop. */
    plateNormalized: { type: String, required: true },
    make: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
    year: { type: Number, required: true, min: 1950 },
    color: { type: String, default: '' },
    vin: { type: String, default: '', uppercase: true, trim: true },
    fuelType: { type: String, enum: ['petrol', 'diesel', 'hybrid', 'electric', 'cng', 'other'], default: 'petrol' },
    mileage: { type: Number, required: true, min: 0 },
    mileageUpdatedAt: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: toJSONOptions },
);

vehicleSchema.index({ shopId: 1, plateNormalized: 1 }, { unique: true });
vehicleSchema.index({ shopId: 1, make: 1, model: 1 });

vehicleSchema.pre('validate', function (this: { plateNumber?: string; plateNormalized?: string }) {
  if (this.plateNumber) this.plateNormalized = normalizePlate(this.plateNumber);
});

export type VehicleShape = InferSchemaType<typeof vehicleSchema>;
export type VehicleDoc = HydratedDocument<VehicleShape>;
export const Vehicle = model('Vehicle', vehicleSchema);
