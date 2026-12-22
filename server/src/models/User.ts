import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ROLES } from '../utils/constants.js';
import { shopRef, toJSONOptions } from './_shared.js';

const userSchema = new Schema(
  {
    shopId: shopRef,
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true },
    /** NFR-2.1 — bcrypt hash only; never selected by default. */
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true, default: 'customer' },
    isActive: { type: Boolean, default: true },
    /** Incremented to revoke every outstanding JWT for this user (password reset, deactivation). */
    tokenVersion: { type: Number, default: 0, select: false },
    resetPasswordTokenHash: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    specialization: { type: String, default: '' },
    address: { type: String, default: '' },
    lastLoginAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, toJSON: toJSONOptions, toObject: toJSONOptions },
);

userSchema.index({ shopId: 1, role: 1, isActive: 1 });
userSchema.index({ shopId: 1, phone: 1 });
userSchema.index({ shopId: 1, name: 1 });

export type UserShape = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserShape>;
export const User = model('User', userSchema);
