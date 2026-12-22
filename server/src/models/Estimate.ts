import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ESTIMATE_KINDS, ESTIMATE_STATUSES, LINE_ITEM_TYPES } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

const lineItemSchema = new Schema({
  type: { type: String, enum: LINE_ITEM_TYPES, required: true },
  description: { type: String, required: true, trim: true },
  partId: { type: Schema.Types.ObjectId, ref: 'InventoryPart' },
  sku: { type: String, default: '' },
  qty: { type: Number, required: true, min: 0.01 },
  unitPrice: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  /** FR-8.2 — stock is deducted only when the part's use is confirmed on the job. */
  used: { type: Boolean, default: false },
  usedAt: { type: Date },
  usedBy: { type: Schema.Types.ObjectId, ref: 'User' },
});

const estimateSchema = new Schema(
  {
    shopId: shopRef,
    jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard', required: true },
    /** FR-6.5 — add-on estimates carry only the newly discovered items. */
    kind: { type: String, enum: ESTIMATE_KINDS, default: 'primary' },
    revision: { type: Number, default: 1 },
    status: { type: String, enum: ESTIMATE_STATUSES, default: 'draft' },
    lineItems: { type: [lineItemSchema], default: [] },
    subtotalLabor: { type: Number, default: 0 },
    subtotalParts: { type: Number, default: 0 },
    taxRate: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sentAt: { type: Date },
    sentBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    customerNote: { type: String, default: '' },
    /** Snapshot of each rejected revision for dispute resolution. */
    revisions: [
      {
        _id: false,
        revision: Number,
        total: Number,
        status: String,
        customerNote: String,
        decidedAt: Date,
        lineItems: [{ _id: false, type: { type: String }, description: String, qty: Number, unitPrice: Number, total: Number }],
      },
    ],
  },
  { timestamps: true, toJSON: toJSONOptions },
);

estimateSchema.index({ jobCardId: 1, kind: 1, createdAt: 1 });
estimateSchema.index({ shopId: 1, status: 1 });
estimateSchema.index({ 'lineItems.partId': 1 });

export type EstimateShape = InferSchemaType<typeof estimateSchema>;
export type EstimateDoc = HydratedDocument<EstimateShape>;
export const Estimate = model('Estimate', estimateSchema);
