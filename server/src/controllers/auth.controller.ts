import { User } from '../models/User.js';
import * as authService from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';
import { handler } from '../utils/validate.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
} from '../validators/auth.validators.js';

export const register = handler({ body: registerSchema }, async ({ body, res }) => {
  res.status(201);
  return authService.register(body);
});

export const login = handler({ body: loginSchema }, ({ body }) => authService.login(body.email, body.password));

export const me = handler({}, async ({ user }) => {
  const doc = await User.findById(user._id).lean();
  if (!doc) throw AppError.notFound('User');
  return { user: authService.publicUser(doc) };
});

export const logout = handler({}, async ({ user }) => {
  await authService.logout(user);
  return { message: 'Signed out.' };
});

export const forgotPassword = handler({ body: forgotPasswordSchema }, async ({ body }) => {
  await authService.requestPasswordReset(body.email);
  return { message: 'If an account exists for that email, a reset link has been sent.' };
});

export const resetPassword = handler({ body: resetPasswordSchema }, async ({ body }) => {
  await authService.resetPassword(body.token, body.password);
  return { message: 'Your password has been reset. Please sign in.' };
});

export const changePassword = handler({ body: changePasswordSchema }, ({ user, body }) =>
  authService.changePassword(user._id, body.currentPassword, body.newPassword),
);

/** FR-2.4 — edit own profile. */
export const updateProfile = handler({ body: updateProfileSchema }, async ({ user, body }) => {
  const doc = await User.findByIdAndUpdate(user._id, { $set: body }, { returnDocument: 'after', runValidators: true }).lean();
  if (!doc) throw AppError.notFound('User');
  return { user: authService.publicUser(doc) };
});
