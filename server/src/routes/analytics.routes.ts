import { Router } from 'express';
import * as c from '../controllers/analytics.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const analyticsRouter = Router();
analyticsRouter.use(authenticate, authorize('admin'));
analyticsRouter.get('/dashboard', c.dashboard);
analyticsRouter.get('/revenue', c.revenue); // FR-12.1
analyticsRouter.get('/status', c.statusSnapshot); // FR-12.2
analyticsRouter.get('/services', c.topServices); // FR-12.3
analyticsRouter.get('/turnaround', c.turnaround); // FR-12.4
analyticsRouter.get('/mechanics', c.mechanicPerformance); // FR-7.4
analyticsRouter.get('/feedback', c.feedbackSummary); // FR-11.2

export const feedbackRouter = Router();
feedbackRouter.use(authenticate);
feedbackRouter.get('/', authorize('customer', 'admin'), c.listFeedback);
feedbackRouter.post('/', authorize('customer'), c.submitFeedback); // FR-11.1
