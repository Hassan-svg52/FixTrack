import { z } from 'zod';

/** Strips HTML tags / angle brackets and control characters (NFR-2.3 XSS hardening). */
export function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

export const text = (max = 500) => z.string().max(max, `Must be ${max} characters or fewer`).transform(cleanText);
export const requiredText = (label: string, max = 200) =>
  z
    .string({ error: `${label} is required` })
    .transform(cleanText)
    .pipe(z.string().min(1, `${label} is required`).max(max, `${label} must be ${max} characters or fewer`));

export const objectId = (label = 'id') => z.string().regex(/^[a-f\d]{24}$/i, `Invalid ${label}`);
export const idParams = z.object({ id: objectId() });

export const email = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(120));

/** Accepts international formats: optional +, digits, spaces, dashes, parentheses; 7–15 digits. */
export const phone = z
  .string({ error: 'Phone number is required' })
  .trim()
  .refine((v) => /^\+?[\d\s\-()]{7,20}$/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 7 && (v.match(/\d/g)?.length ?? 0) <= 15, {
    message: 'Enter a valid phone number',
  });

export const password = z
  .string({ error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be 72 characters or fewer')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), { message: 'Password must contain letters and numbers' });

export const plate = z
  .string({ error: 'Number plate is required' })
  .trim()
  .toUpperCase()
  .refine((v) => /^[A-Z0-9][A-Z0-9\s-]{1,13}[A-Z0-9]$/.test(v), { message: 'Enter a valid number plate (letters, digits, spaces or dashes)' });

export const money = z.coerce.number({ error: 'Enter an amount' }).min(0, 'Amount cannot be negative').max(10_000_000, 'Amount is too large');

export const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');
export const isoDate = z.coerce.date({ error: 'Enter a valid date' });

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const searchQuery = z.string().trim().max(80).optional().transform((v) => (v ? cleanText(v) : undefined));

/** Escapes a user string for safe use inside a RegExp. */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
