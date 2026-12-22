import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { toJSONOptions } from './_shared.js';

const shopSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    tagline: { type: String, default: '' },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    currency: { type: String, default: 'USD' },
    /** Percentage, e.g. 8 = 8 % */
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    /** FR-3.2 — maximum vehicles that can be booked per day (service bays × turns). */
    dailyCapacity: { type: Number, default: 8, min: 1 },
    /** FR-3.2 — maximum bookings per individual time slot. */
    slotCapacity: { type: Number, default: 2, min: 1 },
    slots: { type: [String], default: ['09:00', '11:00', '13:00', '15:00'] },
    /** 0 = Sunday … 6 = Saturday */
    workingDays: { type: [Number], default: [1, 2, 3, 4, 5, 6] },
    openingHours: { type: String, default: 'Mon–Sat, 9:00–18:00' },
  },
  { timestamps: true, toJSON: toJSONOptions },
);

export type ShopDoc = HydratedDocument<InferSchemaType<typeof shopSchema>>;
export const Shop = model('Shop', shopSchema);
