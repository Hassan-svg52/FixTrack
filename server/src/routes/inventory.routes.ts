import { Router } from 'express';
import * as c from '../controllers/inventory.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const inventoryRouter = Router();
inventoryRouter.use(authenticate, authorize('admin', 'mechanic'));

inventoryRouter.get('/', c.list);
inventoryRouter.get('/low-stock', c.lowStock); // FR-8.3
inventoryRouter.get('/reports/top-used', authorize('admin'), c.topUsed); // FR-8.5
inventoryRouter.post('/', authorize('admin'), c.create); // FR-8.1
inventoryRouter.get('/:id', c.get);
inventoryRouter.patch('/:id', authorize('admin'), c.update);
inventoryRouter.post('/:id/stock', authorize('admin'), c.adjust);
inventoryRouter.post('/:id/reorder-requests', c.reorder); // FR-8.4
