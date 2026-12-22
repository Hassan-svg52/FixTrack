import { Router } from 'express';
import * as c from '../controllers/notification.controller.js';
import { authenticate } from '../middleware/auth.js';

export const notificationRouter = Router();
notificationRouter.use(authenticate);
notificationRouter.get('/', c.list);
notificationRouter.post('/read', c.markRead);
