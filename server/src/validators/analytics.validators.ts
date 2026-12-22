import { z } from 'zod';
import { isoDate, objectId, pagination, text } from './common.js';

const baseRange = z.object({
  from: isoDate.default(() => new Date(Date.now() - 29 * 86_400_000)),
  to: isoDate.default(() => new Date()),
});

function checkRange(q: { from: Date; to: Date }, ctx: z.RefinementCtx) {
  if (q.from > q.to) ctx.addIssue({ code: 'custom', path: ['from'], message: '"From" must be on or before "to"' });
  else if (+q.to - +q.from > 3 * 366 * 86_400_000) ctx.addIssue({ code: 'custom', path: ['from'], message: 'Choose a range of 3 years or less' });
}

export const rangeQuery = baseRange.extend({ granularity: z.enum(['day', 'week', 'month']).default('day') }).superRefine(checkRange);
export const perfQuery = baseRange.extend({ granularity: z.enum(['week', 'month']).default('week') }).superRefine(checkRange);
export const plainRangeQuery = baseRange.superRefine(checkRange);

export const feedbackSchema = z.object({
  jobCardId: objectId('job'),
  rating: z.coerce.number({ error: 'Choose a rating' }).int().min(1, 'Choose 1 to 5 stars').max(5, 'Choose 1 to 5 stars'),
  comment: text(1000).default(''),
});

export const listFeedbackQuery = pagination.extend({ rating: z.coerce.number().int().min(1).max(5).optional() });
