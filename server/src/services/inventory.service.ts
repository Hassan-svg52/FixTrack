import type { Types } from 'mongoose';
import { InventoryPart, type InventoryPartDoc } from '../models/InventoryPart.js';
import { JobCard } from '../models/JobCard.js';
import { StockMovement } from '../models/StockMovement.js';
import { emitTo, rooms, SocketEvents } from '../sockets/emitter.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { endOfDay, startOfDay } from '../utils/dates.js';
import { round2 } from '../utils/money.js';
import { runTransaction } from '../utils/transaction.js';
import { escapeRegex } from '../validators/common.js';
import { CacheNS, cached, invalidate, keyOf } from './cache.service.js';
import { notifyAdmins } from './notification.service.js';

const invalidateInventory = (shopId: Types.ObjectId | string) => invalidate(CacheNS.inventory(String(shopId)), CacheNS.analytics(String(shopId)));

export async function listParts(user: AuthUser, opts: { search?: string; category?: string; lowStock?: boolean; includeInactive?: boolean; page: number; limit: number }) {
  const filter: Record<string, unknown> = { shopId: user.shopId };
  if (!opts.includeInactive || user.role !== 'admin') filter.active = true;
  if (opts.category) filter.category = opts.category;
  if (opts.lowStock) filter.$expr = { $lte: ['$stockQty', '$reorderThreshold'] };
  if (opts.search) {
    const rx = new RegExp(escapeRegex(opts.search), 'i');
    filter.$or = [{ name: rx }, { sku: rx }, { brand: rx }];
  }
  const [items, total, categories] = await Promise.all([
    InventoryPart.find(filter)
      .sort({ category: 1, name: 1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .select(user.role === 'admin' ? '' : '-costPrice -reorderRequests')
      .lean(),
    InventoryPart.countDocuments(filter),
    InventoryPart.distinct('category', { shopId: user.shopId }),
  ]);
  return { items, total, page: opts.page, limit: opts.limit, categories: categories.sort() };
}

export async function getPart(user: AuthUser, id: string) {
  const part = await InventoryPart.findOne({ _id: id, shopId: user.shopId }).populate('reorderRequests.jobCardId', 'roNumber').lean();
  if (!part) throw AppError.notFound('Part');
  const movements = await StockMovement.find({ partId: part._id })
    .sort({ createdAt: -1 })
    .limit(30)
    .populate('by', 'name')
    .populate('jobCardId', 'roNumber')
    .lean();
  return { part, movements };
}

/** FR-8.1 */
export async function createPart(admin: AuthUser, input: { name: string; sku: string; category: string; brand: string; unitPrice: number; costPrice: number; stockQty: number; reorderThreshold: number; location: string }) {
  const part = await runTransaction(async (session) => {
    const [doc] = await InventoryPart.create([{ ...input, shopId: admin.shopId, lastRestockedAt: input.stockQty > 0 ? new Date() : undefined }], { session });
    if (input.stockQty > 0) {
      await StockMovement.create([{ shopId: admin.shopId, partId: doc!._id, type: 'restock', qty: input.stockQty, balanceAfter: input.stockQty, by: admin._id, note: 'Opening stock' }], { session });
    }
    return doc!;
  });
  await invalidateInventory(admin.shopId);
  await checkLowStock(part);
  return part;
}

/** FR-8.1 — edit details. Stock is changed only through restock/adjust so every change is ledgered. */
export async function updatePart(admin: AuthUser, id: string, patch: Partial<{ name: string; sku: string; category: string; brand: string; unitPrice: number; costPrice: number; reorderThreshold: number; location: string; active: boolean }>) {
  const part = await InventoryPart.findOneAndUpdate({ _id: id, shopId: admin.shopId }, { $set: patch }, { returnDocument: 'after', runValidators: true });
  if (!part) throw AppError.notFound('Part');
  await invalidateInventory(admin.shopId);
  if (patch.reorderThreshold !== undefined) await checkLowStock(part);
  return part;
}

/** Restock (positive) or correction (signed) — atomic, never below zero, ledgered. */
export async function adjustStock(admin: AuthUser, id: string, input: { type: 'restock' | 'adjust'; qty: number; note: string }) {
  if (input.type === 'restock' && input.qty <= 0) throw AppError.validation({ qty: 'Restock quantity must be positive' });
  if (input.qty === 0) throw AppError.validation({ qty: 'Enter a non-zero quantity' });

  const part = await runTransaction(async (session) => {
    const filter: Record<string, unknown> = { _id: id, shopId: admin.shopId };
    if (input.qty < 0) filter.stockQty = { $gte: -input.qty };
    const set: Record<string, unknown> = {};
    if (input.type === 'restock') set.lastRestockedAt = new Date();
    const doc = await InventoryPart.findOneAndUpdate(filter, { $inc: { stockQty: input.qty }, ...(Object.keys(set).length ? { $set: set } : {}) }, { returnDocument: 'after', session });
    if (!doc) {
      const exists = await InventoryPart.exists({ _id: id, shopId: admin.shopId });
      if (!exists) throw AppError.notFound('Part');
      throw AppError.validation({ qty: 'Adjustment would make stock negative' });
    }
    if (doc.stockQty > doc.reorderThreshold) {
      doc.lowStockAlertedAt = undefined;
      // Restocking resolves outstanding reorder notes.
      if (input.type === 'restock') doc.reorderRequests.forEach((r) => (r.resolved = true));
      await doc.save({ session });
    }
    await StockMovement.create([{ shopId: admin.shopId, partId: doc._id, type: input.type, qty: input.qty, balanceAfter: doc.stockQty, by: admin._id, note: input.note }], { session });
    return doc;
  });
  await invalidateInventory(admin.shopId);
  await checkLowStock(part);
  return part;
}

/**
 * FR-8.3 — dashboard banner (socket push + summary endpoint) and an admin
 * notification/email once per low-stock episode (re-armed by restocking).
 */
export async function checkLowStock(part: InventoryPartDoc) {
  if (!part.active || part.stockQty > part.reorderThreshold || part.lowStockAlertedAt) return;
  const claimed = await InventoryPart.updateOne({ _id: part._id, lowStockAlertedAt: { $exists: false } }, { $set: { lowStockAlertedAt: new Date() } });
  if (claimed.modifiedCount !== 1) return;
  const payload = { _id: String(part._id), name: part.name, sku: part.sku, stockQty: part.stockQty, reorderThreshold: part.reorderThreshold };
  emitTo([rooms.admins(String(part.shopId))], SocketEvents.inventoryLow, payload);
  await notifyAdmins({
    shopId: part.shopId,
    type: 'low_stock',
    title: part.stockQty === 0 ? `Out of stock: ${part.name}` : `Low stock: ${part.name}`,
    message: `${part.stockQty} left (reorder threshold ${part.reorderThreshold}). SKU ${part.sku}.`,
    link: '/app/inventory?lowStock=true',
    email: {
      subject: `${part.stockQty === 0 ? 'Out of stock' : 'Low stock'}: ${part.name} (${part.sku})`,
      lines: [`${part.name} (SKU ${part.sku}) is down to ${part.stockQty} unit${part.stockQty === 1 ? '' : 's'}, at or below its reorder threshold of ${part.reorderThreshold}.`, 'Please reorder to avoid delaying jobs.'],
      ctaLabel: 'Open inventory',
    },
  });
}

export async function lowStockSummary(shopId: Types.ObjectId) {
  return cached(CacheNS.inventory(String(shopId)), 'low-stock', 120, async () => {
    const items = await InventoryPart.find({ shopId, active: true, $expr: { $lte: ['$stockQty', '$reorderThreshold'] } })
      .sort({ stockQty: 1, name: 1 })
      .select('name sku category stockQty reorderThreshold reorderRequests')
      .lean();
    return {
      count: items.length,
      outOfStock: items.filter((i) => i.stockQty === 0).length,
      items: items.map((i) => ({
        _id: i._id,
        name: i.name,
        sku: i.sku,
        category: i.category,
        stockQty: i.stockQty,
        reorderThreshold: i.reorderThreshold,
        openReorderRequests: i.reorderRequests.filter((r) => !r.resolved).length,
      })),
    };
  });
}

/** FR-8.5 — most-used parts over a date range (aggregation on the stock ledger). */
export async function topUsedParts(shopId: Types.ObjectId, opts: { from: Date; to: Date; limit: number }) {
  const from = startOfDay(opts.from);
  const to = endOfDay(opts.to);
  return cached(CacheNS.inventory(String(shopId)), `top:${keyOf({ from: from.toISOString(), to: to.toISOString(), limit: opts.limit })}`, 300, async () => {
    const rows = await StockMovement.aggregate<{ _id: Types.ObjectId; qty: number; revenue: number; jobs: number; name: string; sku: string; category: string; stockQty: number }>([
      { $match: { shopId, type: 'consume', createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: '$partId', qty: { $sum: { $abs: '$qty' } }, revenue: { $sum: { $multiply: [{ $abs: '$qty' }, '$unitPrice'] } }, jobSet: { $addToSet: '$jobCardId' } } },
      { $sort: { qty: -1, revenue: -1 } },
      { $limit: opts.limit },
      { $lookup: { from: 'inventoryparts', localField: '_id', foreignField: '_id', as: 'part' } },
      { $unwind: '$part' },
      { $project: { qty: 1, revenue: 1, jobs: { $size: '$jobSet' }, name: '$part.name', sku: '$part.sku', category: '$part.category', stockQty: '$part.stockQty' } },
    ]);
    return rows.map((r) => ({ ...r, revenue: round2(r.revenue) }));
  });
}

/** FR-8.4 — mechanic's reorder note when stock is insufficient. */
export async function requestReorder(user: AuthUser, partId: string, input: { qty: number; note: string; jobCardId?: string }) {
  let roNumber = '';
  if (input.jobCardId) {
    const scope = user.role === 'mechanic' ? { assignedMechanicIds: user._id } : {};
    const job = await JobCard.findOne({ _id: input.jobCardId, shopId: user.shopId, ...scope }).select('roNumber').lean();
    if (!job) throw AppError.validation({ jobCardId: 'Job not found' });
    roNumber = job.roNumber;
  }
  const part = await InventoryPart.findOneAndUpdate(
    { _id: partId, shopId: user.shopId },
    { $push: { reorderRequests: { requestedBy: user._id, requestedByName: user.name, jobCardId: input.jobCardId, qty: input.qty, note: input.note } } },
    { returnDocument: 'after' },
  );
  if (!part) throw AppError.notFound('Part');
  await invalidate(CacheNS.inventory(String(user.shopId)));
  await notifyAdmins({
    shopId: user.shopId,
    type: 'reorder_request',
    title: `Reorder requested: ${part.name}`,
    message: `${user.name} needs ${input.qty} × ${part.name}${roNumber ? ` for ${roNumber}` : ''}. In stock: ${part.stockQty}.${input.note ? ` "${input.note}"` : ''}`,
    link: `/app/inventory?part=${part._id}`,
    email: {
      subject: `Reorder request: ${part.name} (${part.sku})`,
      lines: [`${user.name} requested ${input.qty} × ${part.name} (SKU ${part.sku})${roNumber ? ` for job ${roNumber}` : ''}.`, `Current stock: ${part.stockQty}.`, ...(input.note ? [`Note: ${input.note}`] : [])],
      ctaLabel: 'Open inventory',
    },
  });
  return part.reorderRequests[part.reorderRequests.length - 1];
}
