import type { Types } from 'mongoose';
import { Estimate, type EstimateDoc } from '../models/Estimate.js';
import { InventoryPart } from '../models/InventoryPart.js';
import { StockMovement } from '../models/StockMovement.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { computeTotals, round2 } from '../utils/money.js';
import { runTransaction } from '../utils/transaction.js';
import { CacheNS, invalidate } from './cache.service.js';
import { checkLowStock } from './inventory.service.js';
import { actorFrom, broadcastJob, invalidateJobCaches, loadJob, transitionJob } from './jobcard.service.js';
import { adminIds, notify } from './notification.service.js';
import { formatMoney } from './invoice.service.js';
import { getShop } from './shop.service.js';

export interface LineInput {
  type: 'labor' | 'part';
  description?: string;
  partId?: string;
  qty: number;
  unitPrice?: number;
}

/** Resolves part lines against inventory (name, SKU, default price) and prices every line. */
async function buildLines(shopId: Types.ObjectId, lines: LineInput[]) {
  const partIds = lines.filter((l) => l.type === 'part').map((l) => l.partId!);
  const parts = await InventoryPart.find({ _id: { $in: partIds }, shopId, active: true }).lean();
  const byId = new Map(parts.map((p) => [String(p._id), p]));
  const fields: Record<string, string> = {};

  const built = lines.map((l, i) => {
    if (l.type === 'labor') {
      if (!l.description) fields[`lineItems.${i}.description`] = 'Describe the labour';
      if (l.unitPrice === undefined) fields[`lineItems.${i}.unitPrice`] = 'Enter the hourly rate';
      return { type: 'labor' as const, description: l.description ?? '', qty: l.qty, unitPrice: l.unitPrice ?? 0, total: round2(l.qty * (l.unitPrice ?? 0)) };
    }
    const part = byId.get(String(l.partId));
    if (!part) {
      fields[`lineItems.${i}.partId`] = 'Select a part from inventory';
      return null;
    }
    if (!Number.isInteger(l.qty)) fields[`lineItems.${i}.qty`] = 'Parts are counted in whole units';
    const unitPrice = l.unitPrice ?? part.unitPrice;
    return { type: 'part' as const, description: part.name, partId: part._id, sku: part.sku, qty: l.qty, unitPrice, total: round2(l.qty * unitPrice), used: false };
  });
  if (Object.keys(fields).length) throw AppError.validation(fields);
  return built.filter((b): b is NonNullable<typeof b> => b !== null);
}

function applyTotals(est: EstimateDoc, taxRate: number) {
  const t = computeTotals(est.lineItems, taxRate);
  est.subtotalLabor = t.subtotalLabor;
  est.subtotalParts = t.subtotalParts;
  est.taxRate = taxRate;
  est.tax = t.tax;
  est.total = t.total;
}

async function assertStaffOnJob(user: AuthUser, jobId: string | Types.ObjectId) {
  return loadJob(user, jobId); // jobScope already restricts mechanics to their assigned jobs
}

/** FR-6.1 (primary) / FR-6.5 (add-on) — create a draft estimate. */
export async function createEstimate(user: AuthUser, jobId: string, input: { kind: 'primary' | 'addon'; lineItems: LineInput[]; notes: string }) {
  const job = await assertStaffOnJob(user, jobId);
  if (input.kind === 'primary') {
    if (!['received', 'diagnosed'].includes(job.status)) {
      throw AppError.conflict('A primary estimate can only be created before it is sent (Received or Diagnosed). Revise the existing estimate instead.', 'INVALID_STATE');
    }
    if (await Estimate.exists({ jobCardId: job._id, kind: 'primary' })) {
      throw AppError.conflict('This job already has an estimate. Edit it instead of creating another.', 'ESTIMATE_EXISTS');
    }
  } else {
    if (!['approved', 'in_repair'].includes(job.status)) {
      throw AppError.conflict('Add-on estimates are for extra work discovered once the repair is approved or underway.', 'INVALID_STATE');
    }
    if (await Estimate.exists({ jobCardId: job._id, kind: 'addon', status: { $in: ['draft', 'sent'] } })) {
      throw AppError.conflict('There is already an add-on estimate awaiting completion. Finish that one first.', 'ADDON_PENDING');
    }
  }
  const shop = await getShop(user.shopId);
  const est = new Estimate({
    shopId: user.shopId,
    jobCardId: job._id,
    kind: input.kind,
    lineItems: await buildLines(user.shopId, input.lineItems),
    notes: input.notes,
    createdBy: user._id,
  });
  applyTotals(est, shop.taxRate);
  await est.save();
  broadcastJob(job, 'estimate');
  return est;
}

async function loadEstimate(user: AuthUser, id: string) {
  const est = await Estimate.findOne({ _id: id, shopId: user.shopId });
  if (!est) throw AppError.notFound('Estimate');
  const job = await loadJob(user, est.jobCardId); // enforces customer ownership / mechanic assignment
  return { est, job };
}

/**
 * Edit line items. A rejected estimate is snapshotted into `revisions` and
 * becomes a new draft revision (FR-6.3 — "revise and resubmit").
 */
export async function updateEstimate(user: AuthUser, id: string, input: { lineItems: LineInput[]; notes?: string }) {
  const { est, job } = await loadEstimate(user, id);
  if (user.role === 'customer') throw AppError.forbidden();
  if (!['draft', 'rejected'].includes(est.status)) {
    throw AppError.conflict(est.status === 'sent' ? 'This estimate is awaiting the customer. It can be revised if they reject it.' : 'An approved estimate cannot be changed — create an add-on estimate for extra work.', 'INVALID_STATE');
  }
  if (est.status === 'rejected') {
    est.revisions.push({
      revision: est.revision,
      total: est.total,
      status: 'rejected',
      customerNote: est.customerNote,
      decidedAt: est.decidedAt,
      lineItems: est.lineItems.map((l) => ({ type: l.type, description: l.description, qty: l.qty, unitPrice: l.unitPrice, total: l.total })),
    });
    est.revision += 1;
    est.status = 'draft';
    est.customerNote = '';
    est.decidedAt = undefined;
    est.decidedBy = undefined;
  }
  est.set('lineItems', await buildLines(user.shopId, input.lineItems));
  if (input.notes !== undefined) est.notes = input.notes;
  applyTotals(est, (await getShop(user.shopId)).taxRate);
  await est.save();
  broadcastJob(job, 'estimate');
  return est;
}

/** FR-6.2 — send to the customer (in-app + email); a primary estimate moves the job to "Estimate Sent". */
export async function sendEstimate(user: AuthUser, id: string) {
  const { est, job } = await loadEstimate(user, id);
  if (user.role === 'customer') throw AppError.forbidden();
  if (est.status !== 'draft') throw AppError.conflict(est.status === 'sent' ? 'This estimate has already been sent.' : `A ${est.status} estimate cannot be sent. Revise it first.`, 'INVALID_STATE');
  if (est.lineItems.length === 0) throw AppError.validation({ lineItems: 'Add at least one line item before sending' });
  if (est.kind === 'primary' && !['diagnosed', 'estimate_sent'].includes(job.status)) {
    throw AppError.conflict('Record the diagnosis (move the job to Diagnosed) before sending the estimate.', 'NOT_DIAGNOSED');
  }

  const updated = await Estimate.findOneAndUpdate({ _id: est._id, status: 'draft' }, { $set: { status: 'sent', sentAt: new Date(), sentBy: user._id } }, { returnDocument: 'after' });
  if (!updated) throw AppError.conflict('This estimate changed a moment ago. Refresh and try again.', 'STALE');

  if (est.kind === 'primary' && job.status === 'diagnosed') {
    await transitionJob(actorFrom(user), job._id, 'estimate_sent', updated.revision > 1 ? `Revised estimate (rev. ${updated.revision}) sent` : 'Estimate sent to customer', { system: true });
  } else {
    broadcastJob(job, 'estimate');
  }

  const shop = await getShop(user.shopId);
  const label = est.kind === 'addon' ? 'Add-on estimate' : updated.revision > 1 ? `Revised estimate (rev. ${updated.revision})` : 'Estimate';
  await notify({
    shopId: user.shopId,
    userIds: [job.customerId],
    type: 'estimate_ready',
    title: `${label} ready for ${job.roNumber}`,
    message: `${formatMoney(updated.total, shop.currency)} — please review and approve or reject.`,
    link: `/app/jobs/${job._id}`,
    email: {
      subject: `${label} for ${job.roNumber} awaiting your approval`,
      lines: [
        `${label} for ${job.roNumber} is ready: ${formatMoney(updated.total, shop.currency)} including tax.`,
        ...updated.lineItems.slice(0, 8).map((l) => `• ${l.description} — ${l.qty} × ${formatMoney(l.unitPrice, shop.currency)}`),
        est.kind === 'addon' ? 'Only these additional items need your approval; the rest of the work continues as agreed.' : 'No work beyond inspection will start until you approve.',
      ],
      ctaLabel: 'Review estimate',
    },
    sms: `${label} for ${job.roNumber}: ${formatMoney(updated.total, shop.currency)}. Please review in FixTrack.`,
  });
  return updated;
}

/**
 * FR-6.3 — customer approves or rejects. Approving the primary estimate moves
 * the job to "Approved" (the gate for In Repair, FR-6.4). Admins may record a
 * decision given in person/by phone, with a mandatory note for the audit trail.
 */
export async function decideEstimate(user: AuthUser, id: string, input: { decision: 'approve' | 'reject'; note: string }) {
  const { est, job } = await loadEstimate(user, id);
  if (user.role === 'mechanic') throw AppError.forbidden('Only the customer (or an admin on their behalf) can decide on an estimate.');
  if (user.role === 'admin' && input.note.trim().length < 3) throw AppError.validation({ note: 'Record how the customer gave this decision (e.g. "Approved by phone")' });
  if (input.decision === 'reject' && user.role === 'customer' && input.note.trim().length < 3) {
    throw AppError.validation({ note: 'Let the garage know why, so they can revise the estimate' });
  }
  const status = input.decision === 'approve' ? 'approved' : 'rejected';
  const updated = await Estimate.findOneAndUpdate(
    { _id: est._id, status: 'sent' },
    { $set: { status, decidedAt: new Date(), decidedBy: user._id, customerNote: input.note } },
    { returnDocument: 'after' },
  );
  if (!updated) throw AppError.conflict(est.status === 'sent' ? 'This estimate changed a moment ago. Refresh and try again.' : `This estimate has already been ${est.status}.`, 'INVALID_STATE');

  if (status === 'approved' && est.kind === 'primary' && job.status === 'estimate_sent') {
    const by = user.role === 'admin' ? `Approved on behalf of customer: ${input.note}` : input.note || 'Estimate approved by customer';
    await transitionJob(actorFrom(user), job._id, 'approved', by, { system: true });
  } else {
    broadcastJob(job, 'estimate');
  }

  const staff = [...(await adminIds(user.shopId)), ...job.assignedMechanicIds];
  const shop = await getShop(user.shopId);
  await notify({
    shopId: user.shopId,
    userIds: staff,
    type: status === 'approved' ? 'estimate_approved' : 'estimate_rejected',
    title: `${est.kind === 'addon' ? 'Add-on estimate' : 'Estimate'} ${status} — ${job.roNumber}`,
    message:
      status === 'approved'
        ? `${formatMoney(updated.total, shop.currency)} approved.${est.kind === 'primary' ? ' Repair can start.' : ' Add-on work can proceed.'}`
        : `Rejected: ${input.note || 'no reason given'}. Revise and resubmit before work continues.`,
    link: `/app/jobs/${job._id}`,
  });
  await invalidateJobCaches(job);
  return updated;
}

/**
 * FR-8.2 / FR-8.4 / NFR-4.3 — confirm a part was fitted. Stock deduction and the
 * line-item update commit together; the conditional `$inc` refuses to go below
 * zero, so concurrent confirmations can never oversell a part.
 */
export async function confirmPartUsage(user: AuthUser, estimateId: string, lineId: string) {
  const { est, job } = await loadEstimate(user, estimateId);
  if (user.role === 'customer') throw AppError.forbidden();
  if (est.status !== 'approved') throw AppError.conflict('Parts can only be used from an approved estimate.', 'ESTIMATE_NOT_APPROVED');
  if (job.status !== 'in_repair') throw AppError.conflict('Parts can only be marked as used while the job is In Repair.', 'INVALID_STATE');
  const line = est.lineItems.id(lineId);
  if (!line || line.type !== 'part' || !line.partId) throw AppError.notFound('Part line');
  if (line.used) throw AppError.conflict('This part has already been marked as used.', 'ALREADY_USED');
  const qty = line.qty;
  const partId = line.partId;

  const part = await runTransaction(async (session) => {
    const marked = await Estimate.updateOne(
      { _id: est._id, status: 'approved', lineItems: { $elemMatch: { _id: line._id, used: false } } },
      { $set: { 'lineItems.$.used': true, 'lineItems.$.usedAt': new Date(), 'lineItems.$.usedBy': user._id } },
      { session },
    );
    if (marked.modifiedCount !== 1) throw AppError.conflict('This part has already been marked as used.', 'ALREADY_USED');

    const updatedPart = await InventoryPart.findOneAndUpdate(
      { _id: partId, shopId: user.shopId, stockQty: { $gte: qty } },
      { $inc: { stockQty: -qty } },
      { returnDocument: 'after', session },
    );
    if (!updatedPart) {
      if (!session) await Estimate.updateOne({ _id: est._id, 'lineItems._id': line._id }, { $set: { 'lineItems.$.used': false }, $unset: { 'lineItems.$.usedAt': 1, 'lineItems.$.usedBy': 1 } });
      const current = await InventoryPart.findById(partId).select('stockQty name').lean();
      throw new AppError(
        409,
        current?.stockQty
          ? `Only ${current.stockQty} × ${current.name} in stock (need ${qty}). Raise a reorder note so the admin can restock.`
          : `${current?.name ?? 'This part'} is out of stock. Raise a reorder note so the admin can restock.`,
        'OUT_OF_STOCK',
        { stock: String(current?.stockQty ?? 0) },
      );
    }
    await StockMovement.create(
      [
        {
          shopId: user.shopId,
          partId,
          type: 'consume',
          qty: -qty,
          balanceAfter: updatedPart.stockQty,
          unitPrice: line.unitPrice,
          jobCardId: job._id,
          estimateId: est._id,
          by: user._id,
          note: `Used on ${job.roNumber}`,
        },
      ],
      { session },
    );
    return updatedPart;
  });

  await invalidate(CacheNS.inventory(String(user.shopId)), CacheNS.analytics(String(user.shopId)), CacheNS.vehicle(String(job.vehicleId)));
  await checkLowStock(part);
  broadcastJob(job, 'parts');
  return { estimate: await Estimate.findById(est._id).lean(), part: { _id: part._id, name: part.name, stockQty: part.stockQty, reorderThreshold: part.reorderThreshold } };
}

export async function listForJob(user: AuthUser, jobId: string) {
  const job = await loadJob(user, jobId);
  const estimates = await Estimate.find({ jobCardId: job._id, ...(user.role === 'customer' ? { status: { $ne: 'draft' } } : {}) })
    .sort({ createdAt: 1 })
    .lean();
  // Attach live stock so staff can see shortages before confirming usage.
  if (user.role !== 'customer') {
    const partIds = estimates.flatMap((e) => e.lineItems.filter((l) => l.partId).map((l) => l.partId!));
    const parts = await InventoryPart.find({ _id: { $in: partIds } }).select('stockQty reorderThreshold').lean();
    const stock = new Map(parts.map((p) => [String(p._id), p.stockQty]));
    return estimates.map((e) => ({ ...e, lineItems: e.lineItems.map((l) => ({ ...l, stockQty: l.partId ? (stock.get(String(l.partId)) ?? 0) : undefined })) }));
  }
  return estimates;
}

export async function deleteDraft(user: AuthUser, id: string) {
  const { est, job } = await loadEstimate(user, id);
  if (user.role === 'customer') throw AppError.forbidden();
  if (est.status !== 'draft' || est.revision > 1) throw AppError.conflict('Only a never-sent draft can be deleted.', 'INVALID_STATE');
  await est.deleteOne();
  broadcastJob(job, 'estimate');
}
