import { Schema, model, type InferSchemaType } from 'mongoose';
import { shopRef, toJSONOptions } from './_shared.js';

const serviceCategorySchema = new Schema(
  {
    shopId: shopRef,
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: '' },
    basePrice: { type: Number, default: 0, min: 0 },
    estimatedHours: { type: Number, default: 1, min: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: toJSONOptions },
);
serviceCategorySchema.index({ shopId: 1, slug: 1 }, { unique: true });

export type ServiceCategoryShape = InferSchemaType<typeof serviceCategorySchema>;
export const ServiceCategory = model('ServiceCategory', serviceCategorySchema);
