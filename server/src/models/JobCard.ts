import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { DVI_RESULTS, JOB_PRIORITIES, JOB_STATUSES, PAYMENT_METHODS } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

const dviItemSchema = new Schema(
  {
    category: { type: String, required: true },
    item: { type: String, required: true },
    result: { type: String, enum: DVI_RESULTS, default: 'unchecked' },
    note: { type: String, default: '' },
  },
  { _id: true },
);

const noteSchema = new Schema(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorName: { type: String, required: true },
    authorRole: { type: String, required: true },
    body: { type: String, required: true },
    /** Internal notes are staff-only and never returned to customers. */
    internal: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const photoSchema = new Schema(
  {
    url: { type: String, required: true },
    storageKey: { type: String, required: true },
    caption: { type: String, default: '' },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    uploadedByName: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const jobCardSchema = new Schema(
  {
    shopId: shopRef,
    roNumber: { type: String, required: true },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'Vehicle', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    appointmentId: { type: Schema.Types.ObjectId, ref: 'Appointment' },
    serviceCategoryId: { type: Schema.Types.ObjectId, ref: 'ServiceCategory' },
    serviceCategoryName: { type: String, default: 'General service' },
    /** FR-4.1 — customer-reported issue(s). */
    reportedIssues: { type: [String], default: [] },
    odometer: { type: Number, required: true, min: 0 },
    intakeDate: { type: Date, required: true, default: Date.now },
    promisedAt: { type: Date },
    priority: { type: String, enum: JOB_PRIORITIES, default: 'normal' },
    status: { type: String, enum: JOB_STATUSES, default: 'received' },
    statusChangedAt: { type: Date, default: Date.now },
    /** FR-7.1 */
    assignedMechanicIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    /** FR-4.5 */
    dviChecklist: { type: [dviItemSchema], default: [] },
    dviUpdatedAt: { type: Date },
    dviUpdatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    /** FR-4.6 */
    notes: { type: [noteSchema], default: [] },
    photos: { type: [photoSchema], default: [] },
    /** FR-9.4 — deposit taken at intake, deducted from the final invoice. */
    advanceAmount: { type: Number, default: 0, min: 0 },
    advanceMethod: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /** FR-7.4 — mechanics credited with completing the work (set at Ready for Pickup). */
    completedByIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    completedAt: { type: Date },
    closedAt: { type: Date },
    closedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    cancelledReason: { type: String, default: '' },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice' },
  },
  { timestamps: true, toJSON: toJSONOptions },
);

jobCardSchema.index({ shopId: 1, roNumber: 1 }, { unique: true });
jobCardSchema.index({ shopId: 1, status: 1, intakeDate: -1 });
jobCardSchema.index({ vehicleId: 1, intakeDate: -1 });
jobCardSchema.index({ customerId: 1, intakeDate: -1 });
jobCardSchema.index({ assignedMechanicIds: 1, status: 1 });
jobCardSchema.index({ shopId: 1, closedAt: -1 });
jobCardSchema.index({ appointmentId: 1 }, { unique: true, partialFilterExpression: { appointmentId: { $type: 'objectId' } } });

export type JobCardShape = InferSchemaType<typeof jobCardSchema>;
export type JobCardDoc = HydratedDocument<JobCardShape>;
export const JobCard = model('JobCard', jobCardSchema);
