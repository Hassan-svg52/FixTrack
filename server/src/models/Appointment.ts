import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { APPOINTMENT_STATUSES } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

const appointmentSchema = new Schema(
  {
    shopId: shopRef,
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'Vehicle', required: true, index: true },
    serviceCategoryId: { type: Schema.Types.ObjectId, ref: 'ServiceCategory', required: true },
    serviceCategoryName: { type: String, required: true },
    /** Shop-local calendar day, YYYY-MM-DD. */
    dateKey: { type: String, required: true },
    /** Slot start, HH:mm. */
    slot: { type: String, required: true },
    scheduledAt: { type: Date, required: true },
    notes: { type: String, default: '' },
    status: { type: String, enum: APPOINTMENT_STATUSES, default: 'pending' },
    adminNote: { type: String, default: '' },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard' },
    convertedAt: { type: Date },
    history: [
      {
        _id: false,
        action: { type: String, required: true },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        note: { type: String, default: '' },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true, toJSON: toJSONOptions },
);

appointmentSchema.index({ shopId: 1, dateKey: 1, status: 1 });
appointmentSchema.index({ shopId: 1, status: 1, scheduledAt: 1 });

export type AppointmentShape = InferSchemaType<typeof appointmentSchema>;
export type AppointmentDoc = HydratedDocument<AppointmentShape>;
export const Appointment = model('Appointment', appointmentSchema);
