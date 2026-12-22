import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Notification } from '../models/Notification.js';
import { Shop } from '../models/Shop.js';
import { User } from '../models/User.js';
import { emitTo, rooms, SocketEvents } from '../sockets/emitter.js';
import type { NotificationType } from '../utils/constants.js';
import { renderEmail, sendEmail } from './email.service.js';
import { sendSms } from './sms.service.js';

type Id = Types.ObjectId | string;

export interface NotifyInput {
  shopId: Id;
  userIds: Id[];
  type: NotificationType;
  title: string;
  message: string;
  /** Client route, e.g. /app/jobs/123 */
  link?: string;
  /** FR-10.1 — also email the recipients. */
  email?: { subject: string; heading?: string; lines: string[]; ctaLabel?: string };
  /** FR-10.2 — also SMS the recipients (when a gateway is configured). */
  sms?: string;
}

/** Pending deliveries, awaited by tests and graceful shutdown. */
const inflight = new Set<Promise<unknown>>();
export const flushNotifications = () => Promise.allSettled([...inflight]);

/**
 * FR-10.3 — the in-app record is written first and pushed over Socket.io, so it
 * exists regardless of whether email/SMS delivery later succeeds.
 */
export async function notify(input: NotifyInput): Promise<void> {
  const userIds = [...new Set(input.userIds.map(String))];
  if (userIds.length === 0) return;

  let docs;
  try {
    docs = await Notification.insertMany(
      userIds.map((userId) => ({
        shopId: input.shopId,
        userId,
        type: input.type,
        title: input.title,
        message: input.message,
        link: input.link ?? '',
      })),
    );
  } catch (err) {
    logger.error({ err, type: input.type }, 'Failed to persist notifications');
    return;
  }

  for (const doc of docs) emitTo([rooms.user(String(doc.userId))], SocketEvents.notification, doc.toJSON());

  if (!input.email && !input.sms) return;
  const delivery = deliverExternal(input, docs.map((d) => ({ id: d._id, userId: String(d.userId) })));
  inflight.add(delivery);
  void delivery.finally(() => inflight.delete(delivery));
}

async function deliverExternal(input: NotifyInput, records: { id: Types.ObjectId; userId: string }[]) {
  try {
    const [users, shop] = await Promise.all([
      User.find({ _id: { $in: records.map((r) => r.userId) }, isActive: true }).select('email phone name').lean(),
      Shop.findById(input.shopId).select('name').lean(),
    ]);
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const linkUrl = input.link ? `${env.CLIENT_URL.replace(/\/$/, '')}${input.link}` : undefined;

    await Promise.all(
      records.map(async (r) => {
        const user = byId.get(r.userId);
        if (!user) return;
        const update: Record<string, string> = {};
        if (input.email) {
          const mail = renderEmail({
            subject: input.email.subject,
            heading: input.email.heading ?? input.title,
            lines: [`Hi ${user.name.split(' ')[0]},`, ...input.email.lines],
            cta: linkUrl ? { label: input.email.ctaLabel ?? 'Open FixTrack', url: linkUrl } : undefined,
            shopName: shop?.name,
          });
          update['channels.email'] = await sendEmail({ to: user.email, ...mail });
        }
        if (input.sms && user.phone) update['channels.sms'] = await sendSms(user.phone, input.sms);
        if (Object.keys(update).length) await Notification.updateOne({ _id: r.id }, { $set: update });
      }),
    );
  } catch (err) {
    logger.error({ err, type: input.type }, 'External notification delivery failed');
  }
}

export async function adminIds(shopId: Id): Promise<Types.ObjectId[]> {
  const admins = await User.find({ shopId, role: 'admin', isActive: true }).select('_id').lean();
  return admins.map((a) => a._id);
}

export async function notifyAdmins(input: Omit<NotifyInput, 'userIds'>) {
  await notify({ ...input, userIds: await adminIds(input.shopId) });
}
