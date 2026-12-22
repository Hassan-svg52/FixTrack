import { z } from 'zod';
import { ESTIMATE_KINDS, LINE_ITEM_TYPES } from '../utils/constants.js';
import { objectId, text } from './common.js';

const lineItem = z
  .object({
    type: z.enum(LINE_ITEM_TYPES),
    description: text(200).optional(),
    partId: objectId('part').optional(),
    qty: z.coerce.number({ error: 'Enter a quantity' }).positive('Quantity must be greater than zero').max(1000),
    unitPrice: z.coerce.number().min(0, 'Price cannot be negative').max(1_000_000).optional(),
  })
  .superRefine((l, ctx) => {
    if (l.type === 'part' && !l.partId) ctx.addIssue({ code: 'custom', path: ['partId'], message: 'Select a part from inventory' });
    if (l.type === 'labor' && !l.description) ctx.addIssue({ code: 'custom', path: ['description'], message: 'Describe the labour' });
    if (l.type === 'labor' && l.unitPrice === undefined) ctx.addIssue({ code: 'custom', path: ['unitPrice'], message: 'Enter the hourly rate' });
  });

export const createEstimateSchema = z.object({
  kind: z.enum(ESTIMATE_KINDS).default('primary'),
  lineItems: z.array(lineItem).min(1, 'Add at least one line item').max(50),
  notes: text(1000).default(''),
});

export const updateEstimateSchema = z.object({
  lineItems: z.array(lineItem).min(1, 'Add at least one line item').max(50),
  notes: text(1000).optional(),
});

export const decideSchema = z.object({
  decision: z.enum(['approve', 'reject'], { error: 'Choose approve or reject' }),
  note: text(500).default(''),
});

export const lineParams = z.object({ id: objectId(), lineId: objectId('line') });
