import { Schema, model, type InferSchemaType } from 'mongoose';
import { shopRef, toJSONOptions } from './_shared.js';

const feedbackSchema = new Schema(
  {
    shopId: shopRef,
    jobCardId: { type: Schema.Types.ObjectId, ref: 'JobCard', required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    mechanicIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: '', maxlength: 1000 },
  },
  { timestamps: true, toJSON: toJSONOptions },
);
feedbackSchema.index({ shopId: 1, createdAt: -1 });

export type FeedbackShape = InferSchemaType<typeof feedbackSchema>;
export const Feedback = model('Feedback', feedbackSchema);
