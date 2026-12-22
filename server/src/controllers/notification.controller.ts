import { z } from 'zod';
import { Notification } from '../models/Notification.js';
import { handler } from '../utils/validate.js';
import { objectId, pagination } from '../validators/common.js';

/** FR-10.3 — in-app notification centre. Always scoped to the signed-in user. */
export const list = handler({ query: pagination.extend({ unread: z.enum(['true', 'false']).optional() }) }, async ({ user, query }) => {
  const filter = { userId: user._id, ...(query.unread === 'true' ? { read: false } : {}) };
  const [items, total, unread] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: user._id, read: false }),
  ]);
  return { items, total, unread, page: query.page, limit: query.limit };
});

export const markRead = handler({ body: z.object({ ids: z.array(objectId()).max(100).optional(), all: z.boolean().optional() }) }, async ({ user, body }) => {
  const filter: Record<string, unknown> = { userId: user._id, read: false };
  if (!body.all) filter._id = { $in: body.ids ?? [] };
  const res = await Notification.updateMany(filter, { $set: { read: true, readAt: new Date() } });
  const unread = await Notification.countDocuments({ userId: user._id, read: false });
  return { updated: res.modifiedCount, unread };
});
