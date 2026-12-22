import { Router } from 'express';
import * as c from '../controllers/estimate.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const estimateRouter = Router();
estimateRouter.use(authenticate);

estimateRouter.put('/:id', authorize('admin', 'mechanic'), c.update);
estimateRouter.delete('/:id', authorize('admin', 'mechanic'), c.remove);
estimateRouter.post('/:id/send', authorize('admin', 'mechanic'), c.send); // FR-6.2
estimateRouter.post('/:id/decision', authorize('customer', 'admin'), c.decide); // FR-6.3
estimateRouter.post('/:id/lines/:lineId/use', authorize('admin', 'mechanic'), c.usePart); // FR-8.2/8.4
