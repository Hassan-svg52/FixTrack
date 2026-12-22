import * as invoiceService from '../services/invoice.service.js';
import * as paymentService from '../services/payment.service.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { checkoutSchema, confirmCheckoutSchema, listInvoicesQuery, paymentSchema } from '../validators/invoice.validators.js';

export const list = handler({ query: listInvoicesQuery }, ({ user, query }) => invoiceService.listInvoices(user, query));
export const get = handler({ params: idParams }, async ({ user, params }) => ({ invoice: await invoiceService.getInvoice(user, params.id) }));
export const pay = handler({ params: idParams, body: paymentSchema }, async ({ user, params, body }) => ({ invoice: await invoiceService.recordPayment(user, params.id, body) }));

/** FR-9.3 — PDF download, ownership-scoped like every other invoice query. */
export const pdf = handler({ params: idParams }, async ({ user, params, res }) => {
  const { filename, doc } = await invoiceService.renderInvoicePdf(user, params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  doc.pipe(res);
  await new Promise<void>((resolve, reject) => {
    res.on('finish', resolve);
    doc.on('error', reject);
  });
});

/** FR-9.2 — online payment by the customer (Stripe, or demo mode before Stripe is connected). */
export const checkout = handler({ params: idParams, body: checkoutSchema }, ({ user, params, body }) => paymentService.startCheckout(user, params.id, body.amount));
export const confirmCheckout = handler({ params: idParams, body: confirmCheckoutSchema }, ({ user, params, body }) => paymentService.confirmCheckout(user, params.id, body.paymentIntentId));
export const demoCheckout = handler({ params: idParams, body: checkoutSchema }, ({ user, params, body }) => paymentService.demoCheckout(user, params.id, body.amount));
