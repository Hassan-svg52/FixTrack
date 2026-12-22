import { z } from 'zod';
import { email, password, phone, requiredText, text } from './common.js';

export const registerSchema = z.object({
  name: requiredText('Full name', 80).pipe(z.string().min(2, 'Enter your full name')),
  email,
  phone,
  password,
});

export const loginSchema = z.object({
  email,
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required').max(200),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, 'This reset link is invalid. Please request a new one.'),
  password,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: password,
});

export const updateProfileSchema = z
  .object({
    name: requiredText('Full name', 80),
    phone,
    address: text(200),
  })
  .partial();
