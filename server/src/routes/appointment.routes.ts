import { Router } from 'express';
import * as c from '../controllers/appointment.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const appointmentRouter = Router();
appointmentRouter.use(authenticate);

appointmentRouter.get('/availability', c.availability);
appointmentRouter.get('/', authorize('customer', 'admin'), c.list);
appointmentRouter.post('/', authorize('customer'), c.book); // FR-3.1
appointmentRouter.get('/:id', authorize('customer', 'admin'), c.get);
appointmentRouter.patch('/:id/confirm', authorize('admin'), c.confirm); // FR-3.3
appointmentRouter.patch('/:id/reschedule', authorize('admin'), c.reschedule);
appointmentRouter.patch('/:id/reject', authorize('admin'), c.reject);
appointmentRouter.patch('/:id/cancel', authorize('customer'), c.cancel);
appointmentRouter.post('/:id/convert', authorize('admin'), c.convert); // FR-3.4 (manual check-in)
