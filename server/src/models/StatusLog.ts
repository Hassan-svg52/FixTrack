import { Schema, model, type InferSchemaType } from 'mongoose';
import { JOB_STATUSES, ROLES } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

/**
 * FR-4.3 — append-only audit trail of every status transition. Updates and
 * deletes are rejected at the model layer so history cannot be rewritten.
 */
const statusLogSchema = new Schema(
  {
    shopId: shopRef,
    jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard', required: true },
    fromStatus: { type: String, enum: [...JOB_STATUSES, null], default: null },
    toStatus: { type: String, enum: JOB_STATUSES, required: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedByName: { type: String, required: true },
    changedByRole: { type: String, enum: ROLES, required: true },
    note: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now, immutable: true },
  },
  { toJSON: toJSONOptions },
);

statusLogSchema.index({ jobCardId: 1, timestamp: 1 });

const immutableError = () => new Error('StatusLog entries are immutable (audit trail).');

statusLogSchema.pre('save', function (this: { isNew: boolean }) {
  if (!this.isNew) throw immutableError();
});
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const) {
  statusLogSchema.pre(op, function () {
    throw immutableError();
  });
}

export type StatusLogShape = InferSchemaType<typeof statusLogSchema>;
export const StatusLog = model('StatusLog', statusLogSchema);
