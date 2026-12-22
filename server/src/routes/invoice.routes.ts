import { Router } from 'express';
import * as c from '../controllers/invoice.controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

export const invoiceRouter = Router();
invoiceRouter.use(authenticate, authorize('customer', 'admin'));

invoiceRouter.get('/', c.list); // FR-9.3 (customers: own only)
invoiceRouter.get('/:id', c.get);
invoiceRouter.get('/:id/pdf', c.pdf); // FR-9.1
invoiceRouter.post('/:id/payments', authorize('admin'), c.pay); // FR-9.2

// FR-9.2 — online payment: the customer pays their own invoice.
invoiceRouter.post('/:id/checkout', authorize('customer'), c.checkout);
invoiceRouter.post('/:id/checkout/confirm', authorize('customer'), c.confirmCheckout);
invoiceRouter.post('/:id/checkout/demo', authorize('customer'), c.demoCheckout);
