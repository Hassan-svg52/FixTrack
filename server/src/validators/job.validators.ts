import { z } from 'zod';
import { DVI_RESULTS, JOB_PRIORITIES, JOB_STATUSES, PAYMENT_METHODS } from '../utils/constants.js';
import { isoDate, money, objectId, pagination, requiredText, searchQuery, text } from './common.js';

const issues = z
  .array(requiredText('Issue', 300))
  .min(1, 'Describe at least one reported issue')
  .max(10, 'Up to 10 issues');

export const createJobSchema = z.object({
  vehicleId: objectId('vehicle'),
  serviceCategoryId: objectId('service').optional(),
  reportedIssues: issues,
  odometer: z.coerce.number({ error: 'Enter the odometer reading' }).int('Whole numbers only').min(0, 'Odometer cannot be negative').max(3_000_000),
  intakeDate: isoDate.optional(),
  promisedAt: isoDate.optional(),
  priority: z.enum(JOB_PRIORITIES).default('normal'),
  mechanicIds: z.array(objectId('mechanic')).max(5, 'Assign at most 5 mechanics').default([]),
  advanceAmount: money.default(0),
  advanceMethod: z.enum(PAYMENT_METHODS).optional(),
});

export const updateJobSchema = z
  .object({
    reportedIssues: issues,
    priority: z.enum(JOB_PRIORITIES),
    promisedAt: isoDate.nullable(),
    odometer: z.coerce.number().int().min(0),
    advanceAmount: money,
    advanceMethod: z.enum(PAYMENT_METHODS).nullable(),
  })
  .partial();

export const listJobsQuery = pagination.extend({
  status: z.enum(JOB_STATUSES).optional(),
  scope: z.enum(['open', 'closed', 'all']).optional(),
  mechanicId: objectId('mechanic').optional(),
  search: searchQuery,
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const transitionSchema = z.object({
  to: z.enum(JOB_STATUSES, { error: 'Choose the next status' }),
  note: text(500).default(''),
});

export const assignSchema = z.object({ mechanicIds: z.array(objectId('mechanic')).max(5, 'Assign at most 5 mechanics') });

export const dviSchema = z.object({
  items: z
    .array(
      z.object({
        category: requiredText('Category', 40),
        item: requiredText('Item', 80),
        result: z.enum(DVI_RESULTS),
        note: text(300).default(''),
      }),
    )
    .min(1, 'The checklist needs at least one item')
    .max(60),
});

export const noteSchema = z.object({
  body: requiredText('Note', 1000),
  internal: z.boolean().default(true),
});

export const photoBodySchema = z.object({ caption: text(140).default('') });
export const photoParams = z.object({ id: objectId(), photoId: objectId('photo') });
