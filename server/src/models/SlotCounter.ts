import { Schema, model } from 'mongoose';
import { shopRef } from './_shared.js';

/**
 * FR-3.2 — atomic capacity counters per (day, slot). slot "*" holds the whole
 * day's bay count. A conditional $inc with upsert plus the unique index makes
 * over-booking impossible even under concurrent requests.
 */
const slotCounterSchema = new Schema(
  {
    shopId: shopRef,
    dateKey: { type: String, required: true },
    slot: { type: String, required: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);
slotCounterSchema.index({ shopId: 1, dateKey: 1, slot: 1 }, { unique: true });

export const SlotCounter = model('SlotCounter', slotCounterSchema);
