import { Schema, model, type ClientSession, type Types } from 'mongoose';
import { shopRef } from './_shared.js';

/** Monotonic human-readable sequences (RO-000123, INV-2026-000045). */
const counterSchema = new Schema({
  shopId: shopRef,
  name: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
counterSchema.index({ shopId: 1, name: 1 }, { unique: true });

export const Counter = model('Counter', counterSchema);

export async function nextSequence(shopId: Types.ObjectId | string, name: string, session?: ClientSession): Promise<number> {
  const doc = await Counter.findOneAndUpdate(
    { shopId, name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
  );
  return doc.seq;
}
