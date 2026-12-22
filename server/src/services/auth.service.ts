import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { User, type UserDoc } from '../models/User.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import type { Role } from '../utils/constants.js';
import { renderEmail, sendEmail } from './email.service.js';
import { getDefaultShop, getShop } from './shop.service.js';
import { revokeToken, signAccessToken } from './token.service.js';

/** NFR-2.1 — bcrypt with ≥ 10 rounds (configurable, validated at boot). */
export const hashPassword = (plain: string) => bcrypt.hash(plain, env.BCRYPT_SALT_ROUNDS);

// Constant-time-ish guard: compare against a dummy hash when the user does not exist.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

export function publicUser(u: Pick<UserDoc, '_id' | 'name' | 'email' | 'phone' | 'role' | 'shopId'> & { address?: string | null; specialization?: string | null; createdAt?: Date }) {
  return {
    _id: String(u._id),
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role as Role,
    shopId: String(u.shopId),
    address: u.address ?? '',
    specialization: u.specialization ?? '',
    createdAt: u.createdAt,
  };
}

function session(user: UserDoc) {
  const { token, expiresAt } = signAccessToken({ id: String(user._id), role: user.role as Role, shopId: user.shopId, tokenVersion: user.tokenVersion ?? 0 });
  return { token, expiresAt, user: publicUser(user) };
}

/** FR-1.1 — customers self-register; staff accounts are admin-created (FR-1.4). */
export async function register(input: { name: string; email: string; phone: string; password: string }) {
  const shop = await getDefaultShop();
  if (await User.exists({ email: input.email })) {
    throw AppError.conflict('An account with this email already exists.', 'DUPLICATE', { email: 'An account with this email already exists. Try signing in.' });
  }
  const user = await User.create({
    shopId: shop._id,
    name: input.name,
    email: input.email,
    phone: input.phone,
    passwordHash: await hashPassword(input.password),
    role: 'customer',
  });
  return session(user);
}

/** FR-1.2 */
export async function login(email: string, password: string) {
  const user = await User.findOne({ email }).select('+passwordHash +tokenVersion');
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new AppError(401, 'Incorrect email or password.', 'INVALID_CREDENTIALS', { password: 'Incorrect email or password.' });
  if (!user.isActive) throw new AppError(403, 'This account has been deactivated. Please contact the garage.', 'ACCOUNT_INACTIVE');
  user.lastLoginAt = new Date();
  await user.save();
  return session(user);
}

/** FR-1.6 — revoke this token server-side (Redis denylist until it would have expired). */
export async function logout(user: AuthUser) {
  await revokeToken(user.jti, user.exp);
}

const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

/** FR-1.5 — time-limited single-use reset link; response never reveals whether the email exists. */
export async function requestPasswordReset(email: string) {
  const user = await User.findOne({ email, isActive: true });
  if (!user) return;
  const token = crypto.randomBytes(32).toString('hex');
  user.resetPasswordTokenHash = hashToken(token);
  user.resetPasswordExpires = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60_000);
  await user.save();

  const shop = await getShop(user.shopId);
  const url = `${env.CLIENT_URL.replace(/\/$/, '')}/reset-password?token=${token}`;
  const mail = renderEmail({
    subject: 'Reset your FixTrack password',
    heading: 'Password reset requested',
    lines: [
      `Hi ${user.name.split(' ')[0]},`,
      `We received a request to reset your password. This link expires in ${env.PASSWORD_RESET_TTL_MINUTES} minutes and can be used once.`,
      'If you did not request this, you can safely ignore this email.',
    ],
    cta: { label: 'Choose a new password', url },
    shopName: shop.name,
  });
  await sendEmail({ to: user.email, ...mail });
}

export async function resetPassword(token: string, password: string) {
  const user = await User.findOne({ resetPasswordTokenHash: hashToken(token), resetPasswordExpires: { $gt: new Date() } }).select(
    '+resetPasswordTokenHash +resetPasswordExpires +tokenVersion',
  );
  if (!user) throw AppError.badRequest('This reset link is invalid or has expired. Please request a new one.', { token: 'Link invalid or expired' });
  user.passwordHash = await hashPassword(password);
  user.resetPasswordTokenHash = undefined;
  user.resetPasswordExpires = undefined;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1; // sign out every existing session
  await user.save();
}

export async function changePassword(userId: Types.ObjectId, current: string, next: string) {
  const user = await User.findById(userId).select('+passwordHash +tokenVersion');
  if (!user) throw AppError.notFound('User');
  if (!(await bcrypt.compare(current, user.passwordHash))) {
    throw AppError.validation({ currentPassword: 'Current password is incorrect' });
  }
  user.passwordHash = await hashPassword(next);
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();
  return session(user);
}
