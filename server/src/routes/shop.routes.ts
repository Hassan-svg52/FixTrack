import { Router } from 'express';
import * as c from '../controllers/shop.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const publicRouter = Router();
/** Landing page data: garage profile + services. No personal data. */
publicRouter.get('/shop', c.getPublicShop);

export const shopRouter = Router();
shopRouter.use(authenticate);
shopRouter.get('/settings', authorize('admin'), c.getSettings);
shopRouter.patch('/settings', authorize('admin'), c.patchSettings);

export const categoryRouter = Router();
categoryRouter.use(authenticate);
categoryRouter.get('/', c.getCategories);
categoryRouter.post('/', authorize('admin'), c.createCategory);
categoryRouter.patch('/:id', authorize('admin'), c.updateCategory);
