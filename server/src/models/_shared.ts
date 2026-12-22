import { Schema } from 'mongoose';

/** NFR-5.6: every core collection carries shopId so multi-shop is a data extension, not a rewrite. */
export const shopRef = { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true } as const;

/** Removes internal fields from JSON output and exposes `id`. */
export const toJSONOptions = {
  virtuals: true,
  versionKey: false,
  transform(_doc: unknown, ret: Record<string, unknown>) {
    delete ret.passwordHash;
    delete ret.resetPasswordTokenHash;
    delete ret.resetPasswordExpires;
    delete ret.tokenVersion;
    return ret;
  },
};
