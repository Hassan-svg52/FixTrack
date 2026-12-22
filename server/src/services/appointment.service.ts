import type { ClientSession, Types } from 'mongoose';
import { logger } from '../config/logger.js';
import { Appointment } from '../models/Appointment.js';
import { ServiceCategory } from '../models/ServiceCategory.js';
import { SlotCounter } from '../models/SlotCounter.js';
import { Vehicle } from '../models/Vehicle.js';
import { emitTo, rooms, SocketEvents } from '../sockets/emitter.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { addDays, fromDateKeyAndSlot, toDateKey } from '../utils/dates.js';
import { runTransaction } from '../utils/transaction.js';
import { CacheNS, invalidate } from './cache.service.js';
import { createJobCard, type Actor } from './jobcard.service.js';
import { notify, notifyAdmins } from './notification.service.js';
import { getShop, type ShopSettings } from './shop.service.js';

const MAX_DAYS_AHEAD = 60;

function isDuplicateKey(err: unknown) {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

/**
 * FR-3.2 — reserve one unit of slot capacity and one unit of daily bay capacity.
 * A conditional upsert on a unique (day, slot) counter makes the check-and-increment
 * atomic: when full, the filter misses and the upsert collides with the unique index.
 */
async function reserveCapacity(shop: ShopSettings, dateKey: string, slot: string, session?: ClientSession) {
  const reserved: string[] = [];
  try {
    for (const [s, cap] of [
      [slot, shop.slotCapacity],
      ['*', shop.dailyCapacity],
    ] as const) {
      try {
        await SlotCounter.findOneAndUpdate(
          { shopId: shop._id, dateKey, slot: s, count: { $lt: cap } },
          { $inc: { count: 1 } },
          { upsert: true, session, returnDocument: 'after' },
        );
        reserved.push(s);
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
        const msg = s === '*' ? 'All service bays are booked for this day. Please choose another date.' : 'This time slot is fully booked. Please choose another time.';
        throw AppError.conflict(msg, 'SLOT_FULL', s === '*' ? { dateKey: msg } : { slot: msg });
      }
    }
  } catch (err) {
    // Without a transaction, undo the partial reservation by hand.
    if (!session) for (const s of reserved) await releaseOne(shop._id, dateKey, s);
    throw err;
  }
}

async function releaseOne(shopId: Types.ObjectId | string, dateKey: string, slot: string, session?: ClientSession) {
  await SlotCounter.updateOne({ shopId, dateKey, slot, count: { $gt: 0 } }, { $inc: { count: -1 } }, { session });
}

async function releaseCapacity(shopId: Types.ObjectId | string, dateKey: string, slot: string, session?: ClientSession) {
  await releaseOne(shopId, dateKey, slot, session);
  await releaseOne(shopId, dateKey, '*', session);
}

export function validateSlot(shop: ShopSettings, dateKey: string, slot: string) {
  const today = toDateKey(new Date());
  if (dateKey < today) throw AppError.validation({ dateKey: 'Choose today or a future date' });
  if (dateKey > toDateKey(addDays(new Date(), MAX_DAYS_AHEAD))) throw AppError.validation({ dateKey: `Bookings open up to ${MAX_DAYS_AHEAD} days ahead` });
  const at = fromDateKeyAndSlot(dateKey, slot);
  if (Number.isNaN(at.getTime())) throw AppError.validation({ dateKey: 'Invalid date' });
  if (!shop.workingDays.includes(at.getDay())) throw AppError.validation({ dateKey: 'The garage is closed on this day' });
  if (!shop.slots.includes(slot)) throw AppError.validation({ slot: 'Choose one of the available time slots' });
  if (at.getTime() <= Date.now()) throw AppError.validation({ slot: 'This time has already passed' });
  return at;
}

/** Remaining capacity per slot for a day (public to signed-in users; counts only). */
export async function availability(shopId: Types.ObjectId | string, dateKey: string) {
  const shop = await getShop(shopId);
  const day = fromDateKeyAndSlot(dateKey, '00:00');
  const closed = !shop.workingDays.includes(day.getDay());
  const counters = await SlotCounter.find({ shopId, dateKey }).lean();
  const used = new Map(counters.map((c) => [c.slot, c.count]));
  const dayRemaining = Math.max(0, shop.dailyCapacity - (used.get('*') ?? 0));
  const now = Date.now();
  return {
    dateKey,
    closed,
    dayRemaining,
    slots: shop.slots.map((slot) => {
      const remaining = Math.max(0, Math.min(shop.slotCapacity - (used.get(slot) ?? 0), dayRemaining));
      const past = fromDateKeyAndSlot(dateKey, slot).getTime() <= now;
      return { slot, remaining, available: !closed && !past && remaining > 0, past };
    }),
  };
}

const populateList = [
  { path: 'vehicleId', select: 'plateNumber make model year' },
  { path: 'customerId', select: 'name phone email' },
];

function emitAppointment(shopId: Types.ObjectId | string, customerId: Types.ObjectId | string, appt: unknown) {
  emitTo([rooms.staff(String(shopId)), rooms.user(String(customerId))], SocketEvents.appointmentUpdated, appt);
}

/** FR-3.1 */
export async function book(user: AuthUser, input: { vehicleId: string; serviceCategoryId: string; dateKey: string; slot: string; notes: string }) {
  const shop = await getShop(user.shopId);
  const scheduledAt = validateSlot(shop, input.dateKey, input.slot);

  const [vehicle, category] = await Promise.all([
    Vehicle.findOne({ _id: input.vehicleId, shopId: user.shopId, ownerId: user._id, isActive: true }).lean(),
    ServiceCategory.findOne({ _id: input.serviceCategoryId, shopId: user.shopId, active: true }).lean(),
  ]);
  if (!vehicle) throw AppError.validation({ vehicleId: 'Select one of your vehicles' });
  if (!category) throw AppError.validation({ serviceCategoryId: 'Select a service' });

  const existing = await Appointment.findOne({ vehicleId: vehicle._id, status: { $in: ['pending', 'confirmed'] } }).lean();
  if (existing) {
    throw AppError.conflict(`${vehicle.plateNumber} already has an upcoming appointment on ${existing.dateKey} at ${existing.slot}.`, 'ALREADY_BOOKED', {
      vehicleId: 'This vehicle already has an upcoming appointment',
    });
  }

  const appt = await runTransaction(async (session) => {
    await reserveCapacity(shop, input.dateKey, input.slot, session);
    const [doc] = await Appointment.create(
      [
        {
          shopId: user.shopId,
          customerId: user._id,
          vehicleId: vehicle._id,
          serviceCategoryId: category._id,
          serviceCategoryName: category.name,
          dateKey: input.dateKey,
          slot: input.slot,
          scheduledAt,
          notes: input.notes,
          history: [{ action: 'requested', by: user._id }],
        },
      ],
      { session },
    );
    return doc!;
  });

  await notifyAdmins({
    shopId: user.shopId,
    type: 'appointment_requested',
    title: 'New appointment request',
    message: `${user.name} requested ${category.name} for ${vehicle.plateNumber} on ${input.dateKey} at ${input.slot}.`,
    link: '/app/appointments?status=pending',
  });
  emitAppointment(user.shopId, user._id, appt.toJSON());
  return appt;
}

export async function list(user: AuthUser, opts: { status?: string; from?: string; to?: string; page: number; limit: number }) {
  const filter: Record<string, unknown> = { shopId: user.shopId };
  if (user.role === 'customer') filter.customerId = user._id;
  if (opts.status) filter.status = opts.status;
  if (opts.from || opts.to) filter.dateKey = { ...(opts.from ? { $gte: opts.from } : {}), ...(opts.to ? { $lte: opts.to } : {}) };
  const sort: Record<string, 1 | -1> = opts.status === 'pending' || opts.status === 'confirmed' ? { scheduledAt: 1 } : { scheduledAt: -1 };
  const [items, total] = await Promise.all([
    Appointment.find(filter)
      .sort(sort)
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .populate(populateList)
      .lean(),
    Appointment.countDocuments(filter),
  ]);
  return { items, total, page: opts.page, limit: opts.limit };
}

export async function getOne(user: AuthUser, id: string) {
  const filter: Record<string, unknown> = { _id: id, shopId: user.shopId };
  if (user.role === 'customer') filter.customerId = user._id;
  const appt = await Appointment.findOne(filter).populate(populateList).lean();
  if (!appt) throw AppError.notFound('Appointment');
  return appt;
}

async function loadForDecision(user: AuthUser, id: string, allowed: string[]) {
  const appt = await Appointment.findOne({ _id: id, shopId: user.shopId });
  if (!appt) throw AppError.notFound('Appointment');
  if (!allowed.includes(appt.status)) {
    throw AppError.conflict(`This appointment is already ${appt.status} and can no longer be changed.`, 'INVALID_STATE');
  }
  return appt;
}

/** FR-3.3 — confirm */
export async function confirm(admin: AuthUser, id: string, adminNote: string) {
  const appt = await loadForDecision(admin, id, ['pending']);
  appt.status = 'confirmed';
  appt.adminNote = adminNote;
  appt.decidedBy = admin._id;
  appt.decidedAt = new Date();
  appt.history.push({ action: 'confirmed', by: admin._id, note: adminNote, at: new Date() });
  await appt.save();

  await notify({
    shopId: admin.shopId,
    userIds: [appt.customerId],
    type: 'appointment_confirmed',
    title: 'Appointment confirmed',
    message: `Your ${appt.serviceCategoryName} appointment is confirmed for ${appt.dateKey} at ${appt.slot}.`,
    link: '/app/appointments',
    email: {
      subject: `Appointment confirmed — ${appt.dateKey} at ${appt.slot}`,
      lines: [
        `Your ${appt.serviceCategoryName} appointment is confirmed for ${appt.dateKey} at ${appt.slot}.`,
        ...(adminNote ? [`Note from the garage: ${adminNote}`] : []),
        'Please bring your vehicle a few minutes early. You can follow its progress live in FixTrack once it is checked in.',
      ],
      ctaLabel: 'View appointment',
    },
    sms: `Your appointment is confirmed for ${appt.dateKey} at ${appt.slot}.`,
  });
  emitAppointment(admin.shopId, appt.customerId, appt.toJSON());
  return appt;
}

/** FR-3.3 — reschedule (moves capacity atomically; a rescheduled request is confirmed for the new time). */
export async function reschedule(admin: AuthUser, id: string, input: { dateKey: string; slot: string; adminNote: string }) {
  const shop = await getShop(admin.shopId);
  const scheduledAt = validateSlot(shop, input.dateKey, input.slot);
  const appt = await loadForDecision(admin, id, ['pending', 'confirmed']);
  if (appt.dateKey === input.dateKey && appt.slot === input.slot) throw AppError.validation({ slot: 'Pick a different date or time' });
  const previous = `${appt.dateKey} ${appt.slot}`;

  const updated = await runTransaction(async (session) => {
    await reserveCapacity(shop, input.dateKey, input.slot, session);
    await releaseCapacity(admin.shopId, appt.dateKey, appt.slot, session);
    const doc = await Appointment.findOneAndUpdate(
      { _id: appt._id, status: { $in: ['pending', 'confirmed'] } },
      {
        $set: { dateKey: input.dateKey, slot: input.slot, scheduledAt, status: 'confirmed', adminNote: input.adminNote, decidedBy: admin._id, decidedAt: new Date() },
        $push: { history: { action: 'rescheduled', by: admin._id, note: `${previous} → ${input.dateKey} ${input.slot}. ${input.adminNote}`.trim(), at: new Date() } },
      },
      { returnDocument: 'after', session },
    );
    if (!doc) throw AppError.conflict('This appointment changed while you were editing it. Please refresh.');
    return doc;
  });

  await notify({
    shopId: admin.shopId,
    userIds: [updated.customerId],
    type: 'appointment_rescheduled',
    title: 'Appointment rescheduled',
    message: `Your ${updated.serviceCategoryName} appointment moved to ${updated.dateKey} at ${updated.slot}.`,
    link: '/app/appointments',
    email: {
      subject: `Appointment rescheduled — ${updated.dateKey} at ${updated.slot}`,
      lines: [
        `Your ${updated.serviceCategoryName} appointment has been moved from ${previous} to ${updated.dateKey} at ${updated.slot}, and is confirmed.`,
        ...(input.adminNote ? [`Note from the garage: ${input.adminNote}`] : []),
      ],
      ctaLabel: 'View appointment',
    },
  });
  emitAppointment(admin.shopId, updated.customerId, updated.toJSON());
  return updated;
}

/** FR-3.3 — reject (frees the slot) */
export async function reject(admin: AuthUser, id: string, adminNote: string) {
  const appt = await loadForDecision(admin, id, ['pending', 'confirmed']);
  await runTransaction(async (session) => {
    const res = await Appointment.updateOne(
      { _id: appt._id, status: { $in: ['pending', 'confirmed'] } },
      {
        $set: { status: 'rejected', adminNote, decidedBy: admin._id, decidedAt: new Date() },
        $push: { history: { action: 'rejected', by: admin._id, note: adminNote, at: new Date() } },
      },
      { session },
    );
    if (res.modifiedCount === 1) await releaseCapacity(admin.shopId, appt.dateKey, appt.slot, session);
  });
  await notify({
    shopId: admin.shopId,
    userIds: [appt.customerId],
    type: 'appointment_rejected',
    title: 'Appointment could not be accepted',
    message: `Your request for ${appt.dateKey} at ${appt.slot} was declined: ${adminNote}`,
    link: '/app/appointments',
    email: {
      subject: 'Your appointment request',
      lines: [`Unfortunately we could not accept your ${appt.serviceCategoryName} request for ${appt.dateKey} at ${appt.slot}.`, `Reason: ${adminNote}`, 'Please book another time that suits you.'],
      ctaLabel: 'Book another time',
    },
  });
  const fresh = await Appointment.findById(appt._id).lean();
  emitAppointment(admin.shopId, appt.customerId, fresh);
  return fresh;
}

export async function cancel(customer: AuthUser, id: string) {
  const appt = await Appointment.findOne({ _id: id, shopId: customer.shopId, customerId: customer._id });
  if (!appt) throw AppError.notFound('Appointment');
  if (!['pending', 'confirmed'].includes(appt.status)) throw AppError.conflict(`This appointment is already ${appt.status}.`, 'INVALID_STATE');
  await runTransaction(async (session) => {
    const res = await Appointment.updateOne(
      { _id: appt._id, status: { $in: ['pending', 'confirmed'] } },
      { $set: { status: 'cancelled' }, $push: { history: { action: 'cancelled', by: customer._id, at: new Date() } } },
      { session },
    );
    if (res.modifiedCount === 1) await releaseCapacity(customer.shopId, appt.dateKey, appt.slot, session);
  });
  await notifyAdmins({
    shopId: customer.shopId,
    type: 'appointment_requested',
    title: 'Appointment cancelled by customer',
    message: `${customer.name} cancelled ${appt.serviceCategoryName} on ${appt.dateKey} at ${appt.slot}.`,
    link: '/app/appointments',
  });
  const fresh = await Appointment.findById(appt._id).lean();
  emitAppointment(customer.shopId, customer._id, fresh);
  return fresh;
}

/**
 * FR-3.4 — turn a confirmed appointment into a job card. The appointment is
 * claimed atomically (confirmed → converted) inside the same transaction that
 * creates the job, so the scheduler and a manual check-in can never both win.
 */
export async function convertToJobCard(actor: Actor, appointmentId: Types.ObjectId | string) {
  const appt = await Appointment.findOne({ _id: appointmentId, shopId: actor.shopId }).lean();
  if (!appt) throw AppError.notFound('Appointment');
  if (appt.status !== 'confirmed') throw AppError.conflict(`Only confirmed appointments can be checked in (this one is ${appt.status}).`, 'INVALID_STATE');
  const vehicle = await Vehicle.findById(appt.vehicleId).select('mileage').lean();

  const job = await createJobCard(actor, {
    vehicleId: String(appt.vehicleId),
    serviceCategoryId: String(appt.serviceCategoryId),
    reportedIssues: [appt.serviceCategoryName, ...(appt.notes ? [appt.notes] : [])],
    odometer: vehicle?.mileage ?? 0,
    priority: 'normal',
    mechanicIds: [],
    advanceAmount: 0,
    appointment: { id: appt._id, by: actor._id },
  });
  await invalidate(CacheNS.analytics(String(actor.shopId)));
  return job;
}

/** Runs periodically: converts confirmed appointments whose date has arrived. */
export async function convertDueAppointments(): Promise<number> {
  const today = toDateKey(new Date());
  const due = await Appointment.find({ status: 'confirmed', dateKey: { $lte: today } })
    .populate<{ decidedBy: { _id: Types.ObjectId; name: string; role: string } | null }>('decidedBy', 'name role')
    .limit(50)
    .lean();
  let converted = 0;
  for (const appt of due) {
    const actor: Actor = {
      _id: appt.decidedBy?._id ?? appt.customerId,
      name: appt.decidedBy?.name ?? 'System',
      role: 'admin',
      shopId: appt.shopId,
    };
    try {
      await convertToJobCard(actor, appt._id);
      converted += 1;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, appointmentId: String(appt._id) }, 'Auto-conversion skipped');
    }
  }
  if (converted) logger.info({ converted }, 'Converted due appointments into job cards');
  return converted;
}
