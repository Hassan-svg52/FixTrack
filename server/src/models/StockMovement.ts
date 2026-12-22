import { Schema, model } from 'mongoose';
import { shopRef } from './_shared.js';

/** Ledger of every stock change; powers the most-used-parts report (FR-8.5). */
const stockMovementSchema = new Schema(
  {
    shopId: shopRef,
    partId: { type: Schema.Types.ObjectId, ref: 'InventoryPart', required: true },
    type: { type: String, enum: ['consume', 'restock', 'adjust'], required: true },
    /** Signed quantity: negative for consumption. */
    qty: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    unitPrice: { type: Number, default: 0 },
    jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard' },
    estimateId: { type: Schema.Types.ObjectId, ref: 'Estimate' },
    by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
stockMovementSchema.index({ shopId: 1, type: 1, createdAt: -1 });
stockMovementSchema.index({ partId: 1, createdAt: -1 });

export const StockMovement = model('StockMovement', stockMovementSchema);
