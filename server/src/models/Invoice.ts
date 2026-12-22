import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { LINE_ITEM_TYPES, PAYMENT_METHODS, PAYMENT_SOURCES, PAYMENT_STATUSES } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

const invoiceSchema = new Schema(
  {
    shopId: shopRef,
    invoiceNumber: { type: String, required: true },
    jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard', required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'Vehicle', required: true },
    currency: { type: String, default: 'USD' },
    lineItems: [
      {
        _id: false,
        type: { type: String, enum: LINE_ITEM_TYPES, required: true },
        description: { type: String, required: true },
        sku: { type: String, default: '' },
        qty: { type: Number, required: true },
        unitPrice: { type: Number, required: true },
        total: { type: Number, required: true },
      },
    ],
    subtotalLabor: { type: Number, required: true },
    subtotalParts: { type: Number, required: true },
    subtotal: { type: Number, required: true },
    taxRate: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    total: { type: Number, required: true },
    /** FR-9.4 */
    advanceDeducted: { type: Number, default: 0 },
    amountDue: { type: Number, required: true },
    amountPaid: { type: Number, default: 0 },
    balance: { type: Number, required: true },
    /** FR-9.2 */
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid' },
    paymentMethod: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
    payments: [
      {
        amount: { type: Number, required: true, min: 0.01 },
        method: { type: String, enum: PAYMENT_METHODS, required: true },
        reference: { type: String, default: '' },
        /** counter = recorded by the admin; stripe/demo = paid online by the customer. */
        source: { type: String, enum: PAYMENT_SOURCES, default: 'counter' },
        paidAt: { type: Date, default: Date.now },
        recordedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    issuedAt: { type: Date, default: Date.now },
    paidAt: { type: Date },
    pdfUrl: { type: String, default: '' },
  },
  { timestamps: true, toJSON: toJSONOptions },
);

invoiceSchema.index({ shopId: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ shopId: 1, paymentStatus: 1, paidAt: -1 });
invoiceSchema.index({ customerId: 1, issuedAt: -1 });
// Online payments are applied once per Stripe PaymentIntent (webhook and client confirm may both arrive).
invoiceSchema.index({ 'payments.reference': 1 }, { sparse: true });

export type InvoiceShape = InferSchemaType<typeof invoiceSchema>;
export type InvoiceDoc = HydratedDocument<InvoiceShape>;
export const Invoice = model('Invoice', invoiceSchema);
