import * as analytics from '../services/analytics.service.js';
import * as feedbackService from '../services/feedback.service.js';
import { handler } from '../utils/validate.js';
import { feedbackSchema, listFeedbackQuery, perfQuery, plainRangeQuery, rangeQuery } from '../validators/analytics.validators.js';

export const dashboard = handler({ query: rangeQuery }, ({ user, query }) => analytics.dashboard(user.shopId, query, query.granularity));
export const revenue = handler({ query: rangeQuery }, ({ user, query }) => analytics.revenue(user.shopId, query, query.granularity));
export const statusSnapshot = handler({}, ({ user }) => analytics.statusSnapshot(user.shopId));
export const topServices = handler({ query: plainRangeQuery }, async ({ user, query }) => ({ items: await analytics.topServices(user.shopId, query) }));
export const turnaround = handler({ query: plainRangeQuery }, ({ user, query }) => analytics.turnaround(user.shopId, query));
export const mechanicPerformance = handler({ query: perfQuery }, ({ user, query }) => analytics.mechanicPerformance(user.shopId, query, query.granularity));
export const feedbackSummary = handler({}, ({ user }) => analytics.feedbackSummary(user.shopId));

export const submitFeedback = handler({ body: feedbackSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { feedback: await feedbackService.submitFeedback(user, body) };
});
export const listFeedback = handler({ query: listFeedbackQuery }, ({ user, query }) => feedbackService.listFeedback(user, query));
