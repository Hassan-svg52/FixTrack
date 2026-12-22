import { z } from 'zod';
import { isoDate, money, objectId, pagination, requiredText, searchQuery, text } from './common.js';

export const createPartSchema = z.object({
  name: requiredText('Part name', 120),
  sku: z
    .string({ error: 'SKU is required' })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, 'SKU: 2–30 letters, digits or dashes'),
  category: requiredText('Category', 40),
  brand: text(60).default(''),
  unitPrice: money,
  costPrice: money.default(0),
  stockQty: z.coerce.number({ error: 'Enter the opening stock' }).int('Whole units only').min(0, 'Stock cannot be negative').max(1_000_000),
  reorderThreshold: z.coerce.number({ error: 'Enter a reorder threshold' }).int('Whole units only').min(0, 'Threshold cannot be negative').max(100_000),
  location: text(30).default(''),
});

export const updatePartSchema = createPartSchema.omit({ stockQty: true }).partial().extend({ active: z.boolean().optional() });

export const adjustStockSchema = z.object({
  type: z.enum(['restock', 'adjust']),
  qty: z.coerce.number({ error: 'Enter a quantity' }).int('Whole units only').min(-100_000).max(100_000),
  note: text(200).default(''),
});

export const listPartsQuery = pagination.extend({
  search: searchQuery,
  category: text(40).optional(),
  lowStock: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  includeInactive: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

export const topUsedQuery = z
  .object({
    from: isoDate.default(() => new Date(Date.now() - 90 * 86_400_000)),
    to: isoDate.default(() => new Date()),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .refine((q) => q.from <= q.to, { message: '"From" must be before "to"', path: ['from'] });

export const reorderSchema = z.object({
  qty: z.coerce.number({ error: 'Enter a quantity' }).int().min(1, 'At least 1').max(10_000),
  note: text(300).default(''),
  jobCardId: objectId('job').optional(),
});
