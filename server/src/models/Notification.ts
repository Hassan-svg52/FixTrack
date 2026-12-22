import { Schema, model, type InferSchemaType } from 'mongoose';
import { NOTIFICATION_TYPES } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

const notificationSchema = new Schema(
  {
    shopId: shopRef,
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    /** Client route to open, e.g. /app/jobs/<id> */
    link: { type: String, default: '' },
    read: { type: Boolean, default: false },
    readAt: { type: Date },
    channels: {
      email: { type: String, enum: ['skipped', 'sent', 'failed'], default: 'skipped' },
      sms: { type: String, enum: ['skipped', 'sent', 'failed'], default: 'skipped' },
    },
  },
  { timestamps: true, toJSON: toJSONOptions },
);

notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });
// Keep the in-app feed lean: notifications expire after 180 days.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 });

export type NotificationShape = InferSchemaType<typeof notificationSchema>;
export const Notification = model('Notification', notificationSchema);
