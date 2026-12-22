import { z } from 'zod';
import { requiredText, text } from './common.js';

const slot = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:mm');

export const updateShopSchema = z
  .object({
    name: requiredText('Shop name', 80),
    tagline: text(160),
    address: text(200),
    phone: text(30),
    email: z.union([z.literal(''), z.email('Enter a valid email address')]),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code (e.g. USD)'),
    taxRate: z.coerce.number().min(0, 'Tax cannot be negative').max(50, 'Tax rate looks too high'),
    dailyCapacity: z.coerce.number().int().min(1, 'At least 1 vehicle per day').max(200),
    slotCapacity: z.coerce.number().int().min(1, 'At least 1 vehicle per slot').max(50),
    slots: z
      .array(slot)
      .min(1, 'Add at least one time slot')
      .max(24)
      .transform((s) => [...new Set(s)].sort()),
    workingDays: z.array(z.coerce.number().int().min(0).max(6)).min(1, 'Select at least one working day'),
    openingHours: text(80),
  })
  .partial();

export const categorySchema = z.object({
  name: requiredText('Name', 60),
  description: text(300).default(''),
  basePrice: z.coerce.number().min(0, 'Price cannot be negative').default(0),
  estimatedHours: z.coerce.number().min(0).max(100).default(1),
  active: z.boolean().default(true),
});
export const updateCategorySchema = categorySchema.partial();
