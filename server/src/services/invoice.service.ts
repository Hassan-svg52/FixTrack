import PDFDocument from 'pdfkit';
import type { ClientSession, Types } from 'mongoose';
import { nextSequence } from '../models/Counter.js';
import { Estimate } from '../models/Estimate.js';
import { Invoice, type InvoiceDoc } from '../models/Invoice.js';
import { JobCard, type JobCardDoc } from '../models/JobCard.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import type { PaymentMethod, PaymentSource } from '../utils/constants.js';
import { emitTo, rooms, SocketEvents } from '../sockets/emitter.js';
import { computeTotals, round2 } from '../utils/money.js';
import { runTransaction } from '../utils/transaction.js';
import { CacheNS, invalidate } from './cache.service.js';
import { notify } from './notification.service.js';
import { getShop } from './shop.service.js';

export function paymentStatusFor(amountDue: number, amountPaid: number) {
  if (amountDue <= 0 || amountPaid >= amountDue) return 'paid' as const;
  return amountPaid > 0 ? ('partially_paid' as const) : ('unpaid' as const);
}

/** FR-9.1 / FR-9.4 — built from every approved estimate (primary + approved add-ons), minus the intake deposit. */
export async function createInvoiceForJob(job: JobCardDoc, session?: ClientSession) {
  const existing = await Invoice.findOne({ jobCardId: job._id }).session(session ?? null);
  if (existing) return existing;

  const shop = await getShop(job.shopId);
  const estimates = await Estimate.find({ jobCardId: job._id, status: 'approved' }).sort({ createdAt: 1 }).session(session ?? null).lean();
  const lines = estimates.flatMap((e) =>
    e.lineItems.map((l) => ({
      type: l.type,
      description: e.kind === 'addon' ? `${l.description} (add-on)` : l.description,
      sku: l.sku ?? '',
      qty: l.qty,
      unitPrice: l.unitPrice,
      total: round2(l.qty * l.unitPrice),
    })),
  );
  const totals = computeTotals(lines, shop.taxRate);
  const advance = round2(Math.min(job.advanceAmount ?? 0, totals.total));
  const amountDue = round2(totals.total - advance);
  const issuedAt = new Date();
  const seq = await nextSequence(job.shopId, `invoice-${issuedAt.getFullYear()}`, session);
  const status = paymentStatusFor(amountDue, 0);

  const [invoice] = await Invoice.create(
    [
      {
        shopId: job.shopId,
        invoiceNumber: `INV-${issuedAt.getFullYear()}-${String(seq).padStart(6, '0')}`,
        jobCardId: job._id,
        customerId: job.customerId,
        vehicleId: job.vehicleId,
        currency: shop.currency,
        lineItems: lines,
        ...totals,
        taxRate: shop.taxRate,
        advanceDeducted: advance,
        amountDue,
        amountPaid: 0,
        balance: amountDue,
        paymentStatus: status,
        paymentMethod: status === 'paid' && job.advanceMethod ? job.advanceMethod : null,
        issuedAt,
        paidAt: status === 'paid' ? issuedAt : undefined,
      },
    ],
    { session },
  );
  invoice!.pdfUrl = `/api/invoices/${invoice!._id}/pdf`;
  await invoice!.save({ session });
  await JobCard.updateOne({ _id: job._id }, { $set: { invoiceId: invoice!._id } }, { session });
  return invoice!;
}

/** FR-10.1 — invoice generated email + in-app notification. */
export async function sendInvoiceNotification(invoice: InvoiceDoc) {
  const shop = await getShop(invoice.shopId);
  const money = (n: number) => formatMoney(n, shop.currency);
  await notify({
    shopId: invoice.shopId,
    userIds: [invoice.customerId],
    type: 'invoice_generated',
    title: `Invoice ${invoice.invoiceNumber} issued`,
    message: `Total ${money(invoice.total)}${invoice.advanceDeducted ? `, less ${money(invoice.advanceDeducted)} deposit` : ''} — ${money(invoice.balance)} due.`,
    link: `/app/invoices/${invoice._id}`,
    email: {
      subject: `Invoice ${invoice.invoiceNumber} from ${shop.name}`,
      lines: [
        `Thank you for choosing ${shop.name}. Your invoice ${invoice.invoiceNumber} is ready.`,
        `Total: ${money(invoice.total)}`,
        ...(invoice.advanceDeducted ? [`Deposit already paid: ${money(invoice.advanceDeducted)}`] : []),
        `Balance due: ${money(invoice.balance)}`,
        'You can download the PDF invoice from your FixTrack account at any time.',
      ],
      ctaLabel: 'View & download invoice',
    },
  });
  await invalidate(CacheNS.analytics(String(invoice.shopId)), CacheNS.vehicle(String(invoice.vehicleId)));
}

export function invoiceScope(user: AuthUser): Record<string, unknown> {
  return user.role === 'customer' ? { shopId: user.shopId, customerId: user._id } : { shopId: user.shopId };
}

export async function listInvoices(user: AuthUser, opts: { paymentStatus?: string; search?: string; page: number; limit: number }) {
  const filter: Record<string, unknown> = invoiceScope(user);
  if (opts.paymentStatus) filter.paymentStatus = opts.paymentStatus;
  if (opts.search) filter.invoiceNumber = { $regex: opts.search.toUpperCase().replace(/[^A-Z0-9-]/g, '') };
  const scope = invoiceScope(user);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const [items, total, outstanding, byStatus, collected] = await Promise.all([
    Invoice.find(filter)
      .sort({ issuedAt: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .populate('vehicleId', 'plateNumber make model')
      .populate('customerId', 'name phone')
      .populate('jobCardId', 'roNumber')
      .select('-payments.recordedBy')
      .lean(),
    Invoice.countDocuments(filter),
    Invoice.aggregate<{ _id: null; balance: number }>([{ $match: { ...filter, paymentStatus: { $ne: 'paid' } } }, { $group: { _id: null, balance: { $sum: '$balance' } } }]),
    // Register-wide figures for the summary cards; they ignore the status filter and search.
    Invoice.aggregate<{ _id: string; count: number; balance: number }>([{ $match: scope }, { $group: { _id: '$paymentStatus', count: { $sum: 1 }, balance: { $sum: '$balance' } } }]),
    Invoice.aggregate<{ _id: null; amount: number; online: number }>([
      { $match: { ...scope, 'payments.paidAt': { $gte: monthStart } } },
      { $unwind: '$payments' },
      { $match: { 'payments.paidAt': { $gte: monthStart } } },
      { $group: { _id: null, amount: { $sum: '$payments.amount' }, online: { $sum: { $cond: [{ $in: ['$payments.source', ['stripe', 'demo']] }, '$payments.amount', 0] } } } },
    ]),
  ]);
  const count = (s: string) => byStatus.find((b) => b._id === s)?.count ?? 0;
  const summary = {
    outstanding: round2(byStatus.filter((b) => b._id !== 'paid').reduce((a, b) => a + b.balance, 0)),
    unpaid: count('unpaid'),
    partiallyPaid: count('partially_paid'),
    paid: count('paid'),
    collectedThisMonth: round2(collected[0]?.amount ?? 0),
    collectedOnlineThisMonth: round2(collected[0]?.online ?? 0),
  };
  return { items, total, page: opts.page, limit: opts.limit, outstandingBalance: round2(outstanding[0]?.balance ?? 0), summary };
}

export async function getInvoice(user: AuthUser, id: string) {
  const invoice = await Invoice.findOne({ _id: id, ...invoiceScope(user) })
    .populate('vehicleId', 'plateNumber make model year')
    .populate('customerId', 'name phone email address')
    .populate('jobCardId', 'roNumber intakeDate closedAt odometer')
    .lean();
  if (!invoice) throw AppError.notFound('Invoice');
  return invoice;
}

export interface ApplyPaymentInput {
  amount: number;
  method: PaymentMethod;
  reference: string;
  source: PaymentSource;
  paidAt?: Date;
  /** The admin who took the payment, or the customer who paid online. */
  actorId: Types.ObjectId | string;
}

/**
 * FR-9.2 — the single place a payment touches an invoice; status and balance are derived, never typed in.
 * Online payments carry the Stripe PaymentIntent id as reference and are applied at most once, so the
 * webhook and the browser's confirm call can both arrive without double-counting.
 */
export async function applyPayment(shopId: Types.ObjectId | string, id: string, input: ApplyPaymentInput): Promise<{ invoice: InvoiceDoc; applied: boolean }> {
  const result = await runTransaction(async (session) => {
    const invoice = await Invoice.findOne({ _id: id, shopId }).session(session ?? null);
    if (!invoice) throw AppError.notFound('Invoice');
    if (input.source !== 'counter' && input.reference && invoice.payments.some((p) => p.reference === input.reference)) {
      return { invoice, applied: false };
    }
    if (invoice.paymentStatus === 'paid') throw AppError.conflict('This invoice is already fully paid.', 'ALREADY_PAID');
    const amount = round2(input.amount);
    if (amount <= 0) throw AppError.validation({ amount: 'Enter an amount greater than zero' });
    if (amount > invoice.balance + 0.001) {
      throw AppError.validation({ amount: `Amount exceeds the outstanding balance of ${formatMoney(invoice.balance, invoice.currency)}` });
    }
    const amountPaid = round2(invoice.amountPaid + amount);
    const balance = round2(Math.max(0, invoice.amountDue - amountPaid));
    const status = paymentStatusFor(invoice.amountDue, amountPaid);
    const paidAt = input.paidAt ?? new Date();
    // Optimistic concurrency: only apply if nobody recorded a payment in between.
    const doc = await Invoice.findOneAndUpdate(
      { _id: invoice._id, amountPaid: invoice.amountPaid },
      {
        $set: { amountPaid, balance, paymentStatus: status, paymentMethod: input.method, ...(status === 'paid' ? { paidAt } : {}) },
        $push: { payments: { amount, method: input.method, reference: input.reference, source: input.source, paidAt, recordedBy: input.actorId } },
      },
      { returnDocument: 'after', session },
    );
    if (!doc) throw AppError.conflict('Another payment was recorded at the same time. Refresh and try again.', 'STALE');
    return { invoice: doc, applied: true };
  });
  if (!result.applied) return result;

  const updated = result.invoice;
  const amount = round2(input.amount);
  const money = (n: number) => formatMoney(n, updated.currency);
  const settled = updated.paymentStatus === 'paid' ? 'Invoice fully paid — thank you!' : `Balance: ${money(updated.balance)}.`;
  await invalidate(CacheNS.analytics(String(updated.shopId)), CacheNS.vehicle(String(updated.vehicleId)));
  emitTo([rooms.user(String(updated.customerId)), rooms.admins(String(updated.shopId))], SocketEvents.invoiceUpdated, { invoiceId: String(updated._id), paymentStatus: updated.paymentStatus, balance: updated.balance });

  if (input.source === 'counter') {
    await notify({
      shopId: updated.shopId,
      userIds: [updated.customerId],
      type: 'payment_recorded',
      title: `Payment received for ${updated.invoiceNumber}`,
      message: `${money(amount)} received by ${input.method.replace('_', ' ')}. ${settled}`,
      link: `/app/invoices/${updated._id}`,
    });
  } else {
    const [customer, admins] = await Promise.all([
      User.findById(updated.customerId).select('name').lean(),
      User.find({ shopId: updated.shopId, role: 'admin', isActive: true }).select('_id').lean(),
    ]);
    await notify({
      shopId: updated.shopId,
      userIds: [updated.customerId],
      type: 'payment_recorded',
      title: `Payment confirmed for ${updated.invoiceNumber}`,
      message: `${money(amount)} paid online by card. ${settled}`,
      link: `/app/invoices/${updated._id}`,
      email: {
        subject: `Payment receipt for ${updated.invoiceNumber}`,
        lines: [`We received your online payment of ${money(amount)} for invoice ${updated.invoiceNumber}.`, `Reference: ${input.reference}`, settled],
        ctaLabel: 'View invoice',
      },
    });
    await notify({
      shopId: updated.shopId,
      userIds: admins.map((a) => a._id),
      type: 'payment_received',
      title: `Online payment · ${updated.invoiceNumber}`,
      message: `${customer?.name ?? 'A customer'} paid ${money(amount)} by card${input.source === 'demo' ? ' (demo mode)' : ''}. ${updated.paymentStatus === 'paid' ? 'Invoice settled.' : `Balance ${money(updated.balance)}.`}`,
      link: `/app/invoices/${updated._id}`,
    });
  }
  return result;
}

/** FR-9.2 — a payment taken at the counter (cash, card terminal, bank transfer). */
export async function recordPayment(admin: AuthUser, id: string, input: { amount: number; method: PaymentMethod; reference: string; paidAt?: Date }) {
  const { invoice } = await applyPayment(admin.shopId, id, { ...input, source: 'counter', actorId: admin._id });
  return invoice;
}

export function formatMoney(n: number, currency: string) {
  try {
    // Pakistani rupees read as "Rs 6,500": Pakistani locale, no paisa.
    if (currency.toUpperCase() === 'PKR') return new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 }).format(n);
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

const METHOD_LABEL: Record<string, string> = { cash: 'Cash', card: 'Card', bank_transfer: 'Bank transfer' };
const STATUS_LABEL: Record<string, string> = { unpaid: 'UNPAID', partially_paid: 'PARTIALLY PAID', paid: 'PAID' };

/** FR-9.1 / FR-9.3 — server-rendered PDF, streamed to the response. */
export async function renderInvoicePdf(user: AuthUser, id: string): Promise<{ filename: string; doc: PDFKit.PDFDocument }> {
  const invoice = await Invoice.findOne({ _id: id, ...invoiceScope(user) }).lean();
  if (!invoice) throw AppError.notFound('Invoice');
  const [shop, job, vehicle, customer] = await Promise.all([
    getShop(invoice.shopId),
    JobCard.findById(invoice.jobCardId).select('roNumber intakeDate closedAt odometer').lean(),
    Vehicle.findById(invoice.vehicleId).select('plateNumber make model year vin').lean(),
    User.findById(invoice.customerId).select('name email phone address').lean(),
  ]);
  const money = (n: number) => formatMoney(n, invoice.currency);
  const date = (d?: Date | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Invoice ${invoice.invoiceNumber}`, Author: shop.name } });
  const left = 48;
  const right = doc.page.width - 48;
  const width = right - left;
  const ink = '#18181b';
  const muted = '#71717a';
  const rule = '#d4d4d8';

  // Header band
  doc.rect(0, 0, doc.page.width, 6).fill('#f59e0b');
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(18).text(shop.name, left, 36);
  doc.font('Helvetica').fontSize(9).fillColor(muted).text([shop.address, shop.phone, shop.email].filter(Boolean).join('  ·  '), left, 60, { width: width - 180 });
  doc.font('Helvetica-Bold').fontSize(22).fillColor(ink).text('INVOICE', right - 180, 34, { width: 180, align: 'right' });
  doc.font('Courier-Bold').fontSize(11).text(invoice.invoiceNumber, right - 180, 62, { width: 180, align: 'right' });

  // Status stamp
  const statusText = STATUS_LABEL[invoice.paymentStatus] ?? invoice.paymentStatus.toUpperCase();
  const stampColor = invoice.paymentStatus === 'paid' ? '#15803d' : invoice.paymentStatus === 'partially_paid' ? '#b45309' : '#b91c1c';
  doc.font('Helvetica-Bold').fontSize(9);
  const stampW = doc.widthOfString(statusText) + 16;
  doc.roundedRect(right - stampW, 80, stampW, 18, 3).lineWidth(1.2).stroke(stampColor);
  doc.fillColor(stampColor).text(statusText, right - stampW, 85, { width: stampW, align: 'center' });

  // Meta blocks
  let y = 118;
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.8).stroke(rule);
  y += 12;
  const col = width / 3;
  const block = (x: number, title: string, lines: string[], mono = false) => {
    doc.font('Helvetica-Bold').fontSize(8).fillColor(muted).text(title.toUpperCase(), x, y, { width: col - 10, characterSpacing: 0.5 });
    let yy = y + 13;
    lines.forEach((l, i) => {
      doc.font(mono && i === 0 ? 'Courier-Bold' : i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(ink).text(l, x, yy, { width: col - 10 });
      yy = doc.y + 1;
    });
  };
  block(left, 'Bill to', [customer?.name ?? 'Customer', customer?.email ?? '', customer?.phone ?? '', customer?.address ?? ''].filter(Boolean));
  block(left + col, 'Vehicle', [vehicle?.plateNumber ?? '', `${vehicle?.year ?? ''} ${vehicle?.make ?? ''} ${vehicle?.model ?? ''}`.trim(), job?.odometer ? `Odometer: ${job.odometer.toLocaleString()} km` : '', vehicle?.vin ? `VIN: ${vehicle.vin}` : ''].filter(Boolean), true);
  block(left + col * 2, 'Repair order', [job?.roNumber ?? '', `Issued: ${date(invoice.issuedAt)}`, `Checked in: ${date(job?.intakeDate)}`, `Completed: ${date(job?.closedAt)}`], true);

  // Line items table
  y = 236;
  const cols = [
    { label: 'Type', x: left, w: 46, align: 'left' as const },
    { label: 'Description', x: left + 50, w: width - 50 - 230, align: 'left' as const },
    { label: 'Qty', x: right - 226, w: 50, align: 'right' as const },
    { label: 'Unit price', x: right - 170, w: 80, align: 'right' as const },
    { label: 'Amount', x: right - 84, w: 84, align: 'right' as const },
  ];
  doc.rect(left, y, width, 20).fill('#f4f4f5');
  doc.font('Helvetica-Bold').fontSize(8).fillColor(muted);
  cols.forEach((c) => doc.text(c.label.toUpperCase(), c.x + (c.align === 'left' ? 6 : 0), y + 6, { width: c.w - 6, align: c.align }));
  y += 26;

  for (const l of invoice.lineItems) {
    const descH = doc.font('Helvetica').fontSize(9.5).heightOfString(l.description + (l.sku ? `\n${l.sku}` : ''), { width: cols[1]!.w });
    const rowH = Math.max(16, descH + 6);
    if (y + rowH > doc.page.height - 200) {
      doc.addPage();
      y = 60;
    }
    doc.font('Helvetica').fontSize(8).fillColor(muted).text(l.type === 'labor' ? 'LABOUR' : 'PART', cols[0]!.x + 6, y + 1, { width: cols[0]!.w });
    doc.font('Helvetica').fontSize(9.5).fillColor(ink).text(l.description, cols[1]!.x + 6, y, { width: cols[1]!.w - 6 });
    if (l.sku) doc.font('Courier').fontSize(8).fillColor(muted).text(l.sku, cols[1]!.x + 6, doc.y, { width: cols[1]!.w - 6 });
    doc.font('Courier').fontSize(9.5).fillColor(ink);
    doc.text(l.type === 'labor' ? `${l.qty} h` : String(l.qty), cols[2]!.x, y, { width: cols[2]!.w, align: 'right' });
    doc.text(money(l.unitPrice), cols[3]!.x, y, { width: cols[3]!.w, align: 'right' });
    doc.text(money(l.total), cols[4]!.x, y, { width: cols[4]!.w, align: 'right' });
    y += rowH;
    doc.moveTo(left, y - 3).lineTo(right, y - 3).lineWidth(0.5).stroke('#e4e4e7');
  }

  // Totals
  y += 8;
  const tx = right - 250;
  const row = (label: string, value: string, bold = false, color = ink) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10.5 : 9.5).fillColor(bold ? ink : muted).text(label, tx, y, { width: 150 });
    doc.font(bold ? 'Courier-Bold' : 'Courier').fontSize(bold ? 10.5 : 9.5).fillColor(color).text(value, tx + 150, y, { width: 100, align: 'right' });
    y += bold ? 18 : 15;
  };
  row('Labour subtotal', money(invoice.subtotalLabor));
  row('Parts subtotal', money(invoice.subtotalParts));
  row('Subtotal', money(invoice.subtotal));
  row(`Tax (${invoice.taxRate}%)`, money(invoice.tax));
  doc.moveTo(tx, y).lineTo(right, y).lineWidth(0.8).stroke(rule);
  y += 6;
  row('Total', money(invoice.total), true);
  if (invoice.advanceDeducted > 0) row('Less: deposit at intake', `-${money(invoice.advanceDeducted)}`);
  row('Amount due', money(invoice.amountDue), true);
  if (invoice.amountPaid > 0) row('Paid', `-${money(invoice.amountPaid)}`);
  doc.rect(tx - 6, y - 2, 256, 22).fill('#18181b');
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#fafafa').text('Balance', tx, y + 4, { width: 150 });
  doc.font('Courier-Bold').text(money(invoice.balance), tx + 150, y + 4, { width: 96, align: 'right' });
  y += 34;

  if (invoice.payments.length) {
    doc.font('Helvetica-Bold').fontSize(8).fillColor(muted).text('PAYMENTS', left, y);
    y += 12;
    for (const p of invoice.payments) {
      doc.font('Helvetica').fontSize(9).fillColor(ink).text(`${date(p.paidAt)}  ·  ${METHOD_LABEL[p.method] ?? p.method}${p.reference ? `  ·  Ref ${p.reference}` : ''}`, left, y, { width: 300 });
      doc.font('Courier').text(money(p.amount), left + 300, y, { width: 80, align: 'right' });
      y += 13;
    }
  }

  doc.font('Helvetica').fontSize(8).fillColor(muted).text(`Thank you for your business. Questions about this invoice? Contact ${shop.phone || shop.email || shop.name}.`, left, doc.page.height - 70, { width, align: 'center' });

  doc.end();
  return { filename: `${invoice.invoiceNumber}.pdf`, doc };
}

export type InvoiceId = Types.ObjectId | string;
