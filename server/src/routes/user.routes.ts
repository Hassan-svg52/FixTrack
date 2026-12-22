import { Router } from 'express';
import * as c from '../controllers/user.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const userRouter = Router();
userRouter.use(authenticate);

// FR-1.4 / FR-7.3 — staff management
userRouter.get('/mechanics', authorize('admin'), c.listMechanics);
userRouter.post('/mechanics', authorize('admin'), c.createMechanic);
userRouter.patch('/mechanics/:id', authorize('admin'), c.updateMechanic);

// FR-2.5 — customer records
userRouter.get('/customers', authorize('admin', 'mechanic'), c.listCustomers);
userRouter.post('/customers', authorize('admin'), c.createCustomer);
userRouter.get('/customers/:id', authorize('admin', 'mechanic'), c.getCustomer);

export const searchRouter = Router();
searchRouter.get('/', authenticate, authorize('admin', 'mechanic'), c.search);
