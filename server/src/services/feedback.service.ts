import { Feedback } from '../models/Feedback.js';
import { JobCard } from '../models/JobCard.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { CacheNS, invalidate } from './cache.service.js';
import { notifyAdmins } from './notification.service.js';

/** FR-11.1 — one rating per closed job, by the job's own customer. */
export async function submitFeedback(customer: AuthUser, input: { jobCardId: string; rating: number; comment: string }) {
  const job = await JobCard.findOne({ _id: input.jobCardId, shopId: customer.shopId, customerId: customer._id }).lean();
  if (!job) throw AppError.notFound('Job card');
  if (job.status !== 'closed') throw AppError.conflict('You can rate a service once the job has been delivered and closed.', 'NOT_CLOSED');
  if (await Feedback.exists({ jobCardId: job._id })) throw AppError.conflict('You have already rated this service. Thank you!', 'DUPLICATE');

  const feedback = await Feedback.create({
    shopId: customer.shopId,
    jobCardId: job._id,
    customerId: customer._id,
    mechanicIds: job.completedByIds?.length ? job.completedByIds : job.assignedMechanicIds,
    rating: input.rating,
    comment: input.comment,
  });
  await invalidate(CacheNS.analytics(String(customer.shopId)));
  await notifyAdmins({
    shopId: customer.shopId,
    type: 'feedback_received',
    title: `${'★'.repeat(input.rating)}${'☆'.repeat(5 - input.rating)} feedback on ${job.roNumber}`,
    message: input.comment ? `${customer.name}: "${input.comment.slice(0, 160)}"` : `${customer.name} rated the service ${input.rating}/5.`,
    link: '/app/feedback',
  });
  return feedback;
}

export async function listFeedback(user: AuthUser, opts: { page: number; limit: number; rating?: number }) {
  const filter: Record<string, unknown> = { shopId: user.shopId };
  if (user.role === 'customer') filter.customerId = user._id;
  if (opts.rating) filter.rating = opts.rating;
  const [items, total] = await Promise.all([
    Feedback.find(filter)
      .sort({ createdAt: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .populate('customerId', 'name')
      .populate('mechanicIds', 'name')
      .populate({ path: 'jobCardId', select: 'roNumber serviceCategoryName vehicleId closedAt', populate: { path: 'vehicleId', select: 'plateNumber make model' } })
      .lean(),
    Feedback.countDocuments(filter),
  ]);
  return { items, total, page: opts.page, limit: opts.limit };
}
