import { Router } from 'express';
import { appointmentRouter } from './appointment.routes.js';
import { authRouter } from './auth.routes.js';
import { categoryRouter, publicRouter, shopRouter } from './shop.routes.js';
import { searchRouter, userRouter } from './user.routes.js';
import { vehicleRouter } from './vehicle.routes.js';
import { jobRouter } from './job.routes.js';
import { estimateRouter } from './estimate.routes.js';
import { inventoryRouter } from './inventory.routes.js';
import { invoiceRouter } from './invoice.routes.js';
import { notificationRouter } from './notification.routes.js';
import { paymentRouter } from './payment.routes.js';
import { analyticsRouter, feedbackRouter } from './analytics.routes.js';


/** Every API area and where it is mounted; also the source of the generated OpenAPI document. */
export const apiMounts: { path: string; tag: string; router: Router }[] = [
  { path: '/public', tag: 'Public', router: publicRouter },
  { path: '/auth', tag: 'Auth', router: authRouter },
  { path: '/shop', tag: 'Shop', router: shopRouter },
  { path: '/service-categories', tag: 'Service categories', router: categoryRouter },
  { path: '/users', tag: 'Users', router: userRouter },
  { path: '/search', tag: 'Search', router: searchRouter },
  { path: '/vehicles', tag: 'Vehicles', router: vehicleRouter },
  { path: '/appointments', tag: 'Appointments', router: appointmentRouter },
  { path: '/jobs', tag: 'Jobs', router: jobRouter },
  { path: '/estimates', tag: 'Estimates', router: estimateRouter },
  { path: '/inventory', tag: 'Inventory', router: inventoryRouter },
  { path: '/invoices', tag: 'Invoices', router: invoiceRouter },
  { path: '/payments', tag: 'Payments', router: paymentRouter },
  { path: '/notifications', tag: 'Notifications', router: notificationRouter },
  { path: '/analytics', tag: 'Analytics', router: analyticsRouter },
  { path: '/feedback', tag: 'Feedback', router: feedbackRouter },
];

export const apiRouter = Router();
for (const m of apiMounts) apiRouter.use(m.path, m.router);
