import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { shopRef, toJSONOptions } from './_shared.js';

const inventoryPartSchema = new Schema(
  {
    shopId: shopRef,
    name: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    category: { type: String, required: true, trim: true },
    brand: { type: String, default: '' },
    unitPrice: { type: Number, required: true, min: 0 },
    costPrice: { type: Number, default: 0, min: 0 },
    /** Never negative — enforced by schema and by conditional atomic updates. */
    stockQty: { type: Number, required: true, min: 0, default: 0 },
    /** FR-8.3 — alert when stockQty <= reorderThreshold. */
    reorderThreshold: { type: Number, required: true, min: 0, default: 5 },
    location: { type: String, default: '' },
    active: { type: Boolean, default: true },
    lastRestockedAt: { type: Date },
    lowStockAlertedAt: { type: Date },
    /** FR-8.4 — reorder notes raised when a part could not be used due to stock. */
    reorderRequests: [
      {
        requestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        requestedByName: String,
        jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard' },
        qty: Number,
        note: String,
        resolved: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true, toJSON: toJSONOptions },
);

inventoryPartSchema.index({ shopId: 1, sku: 1 }, { unique: true });
inventoryPartSchema.index({ shopId: 1, category: 1, name: 1 });
inventoryPartSchema.index({ shopId: 1, active: 1, stockQty: 1 });

export type InventoryPartShape = InferSchemaType<typeof inventoryPartSchema>;
export type InventoryPartDoc = HydratedDocument<InventoryPartShape>;
export const InventoryPart = model('InventoryPart', inventoryPartSchema);
