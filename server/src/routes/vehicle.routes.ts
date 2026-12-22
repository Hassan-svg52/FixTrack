import { Router } from 'express';
import * as c from '../controllers/vehicle.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const vehicleRouter = Router();
vehicleRouter.use(authenticate);

vehicleRouter.get('/lookup/:plate', authorize('admin', 'mechanic'), c.lookup); // FR-2.2
vehicleRouter.get('/', c.list);
vehicleRouter.post('/', authorize('customer', 'admin'), c.create); // FR-2.1
vehicleRouter.get('/:id', c.get);
vehicleRouter.patch('/:id', authorize('customer', 'admin'), c.update); // FR-2.4
vehicleRouter.delete('/:id', authorize('customer', 'admin'), c.archive);
vehicleRouter.get('/:id/history', c.history); // FR-2.3
