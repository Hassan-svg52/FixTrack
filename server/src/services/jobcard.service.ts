import type { ClientSession, Types } from 'mongoose';
import { Appointment } from '../models/Appointment.js';
import { nextSequence } from '../models/Counter.js';
import { Estimate } from '../models/Estimate.js';
import { Feedback } from '../models/Feedback.js';
import { Invoice } from '../models/Invoice.js';
import { JobCard, type JobCardDoc } from '../models/JobCard.js';
import { ServiceCategory } from '../models/ServiceCategory.js';
import { StatusLog } from '../models/StatusLog.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { emitTo, rooms, SocketEvents } from '../sockets/emitter.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import {
  DEFAULT_DVI_ITEMS,
  JOB_FLOW,
  JOB_STATUS_LABELS,
  JOB_TRANSITIONS,
  MECHANIC_TRANSITIONS,
  OPEN_JOB_STATUSES,
  type JobStatus,
  type PaymentMethod,
  type Role,
} from '../utils/constants.js';
import { runTransaction } from '../utils/transaction.js';
import { escapeRegex } from '../validators/common.js';
import { CacheNS, invalidate } from './cache.service.js';
import { createInvoiceForJob, sendInvoiceNotification } from './invoice.service.js';
import { notify } from './notification.service.js';
import { removeStoredFile, storeImage } from './storage.service.js';

export interface Actor {
  _id: Types.ObjectId;
  name: string;
  role: Role;
  shopId: Types.ObjectId;
}

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** NFR-2.5 — row-level scoping applied inside every job query. */
export function jobScope(user: AuthUser | Actor): Record<string, unknown> {
  if (user.role === 'customer') return { shopId: user.shopId, customerId: user._id };
  if (user.role === 'mechanic') return { shopId: user.shopId, assignedMechanicIds: user._id };
  return { shopId: user.shopId };
}

export async function loadJob(user: AuthUser | Actor, id: string | Types.ObjectId, session?: ClientSession): Promise<JobCardDoc> {
  const job = await JobCard.findOne({ _id: id, ...jobScope(user) }).session(session ?? null);
  if (!job) throw AppError.notFound('Job card');
  return job;
}

/** Compact payload pushed over Socket.io (FR-5.1). */
export function jobEventPayload(job: Pick<JobCardDoc, '_id' | 'roNumber' | 'status' | 'statusChangedAt' | 'vehicleId' | 'customerId' | 'assignedMechanicIds' | 'updatedAt'>, extra: Record<string, unknown> = {}) {
  return {
    _id: String(job._id),
    roNumber: job.roNumber,
    status: job.status,
    statusLabel: JOB_STATUS_LABELS[job.status as JobStatus],
    statusChangedAt: job.statusChangedAt,
    vehicleId: String(job.vehicleId),
    customerId: String(job.customerId),
    assignedMechanicIds: job.assignedMechanicIds.map(String),
    updatedAt: job.updatedAt,
    ...extra,
  };
}

export function broadcastJob(job: JobCardDoc, reason: string, extra: Record<string, unknown> = {}) {
  const shopId = String(job.shopId);
  emitTo(
    [rooms.job(String(job._id)), rooms.user(String(job.customerId)), rooms.staff(shopId)],
    SocketEvents.jobUpdated,
    jobEventPayload(job, { reason, ...extra }),
  );
}

export async function invalidateJobCaches(job: { shopId: Types.ObjectId; vehicleId: Types.ObjectId }) {
  await invalidate(CacheNS.vehicle(String(job.vehicleId)), CacheNS.analytics(String(job.shopId)), CacheNS.workload(String(job.shopId)));
}

async function validateMechanics(shopId: Types.ObjectId, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const found = await User.find({ _id: { $in: unique }, shopId, role: 'mechanic', isActive: true }).select('_id name').lean();
  if (found.length !== unique.length) throw AppError.validation({ mechanicIds: 'One or more selected mechanics are not active staff' });
  return found;
}

export interface CreateJobInput {
  vehicleId: string;
  serviceCategoryId?: string;
  reportedIssues: string[];
  odometer: number;
  intakeDate?: Date;
  promisedAt?: Date;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  mechanicIds: string[];
  advanceAmount: number;
  advanceMethod?: PaymentMethod;
  appointment?: { id: Types.ObjectId; by: Types.ObjectId };
}

/** FR-4.1 — open a job card (also used by FR-3.4 appointment conversion). */
export async function createJobCard(actor: Actor, input: CreateJobInput) {
  const vehicle = await Vehicle.findOne({ _id: input.vehicleId, shopId: actor.shopId, isActive: true }).lean();
  if (!vehicle) throw AppError.validation({ vehicleId: 'Vehicle not found' });

  const open = await JobCard.findOne({ vehicleId: vehicle._id, status: { $in: OPEN_JOB_STATUSES } }).select('roNumber').lean();
  if (open) throw AppError.conflict(`${vehicle.plateNumber} already has an open job card (${open.roNumber}).`, 'OPEN_JOB_EXISTS', { vehicleId: `Open job ${open.roNumber} exists` });

  const category = input.serviceCategoryId
    ? await ServiceCategory.findOne({ _id: input.serviceCategoryId, shopId: actor.shopId }).select('name').lean()
    : null;
  if (input.serviceCategoryId && !category) throw AppError.validation({ serviceCategoryId: 'Service not found' });

  const mechanics = await validateMechanics(actor.shopId, input.mechanicIds);
  if (input.advanceAmount > 0 && !input.advanceMethod) throw AppError.validation({ advanceMethod: 'Select how the deposit was paid' });

  const job = await runTransaction(async (session) => {
    if (input.appointment) {
      const claimed = await Appointment.findOneAndUpdate(
        { _id: input.appointment.id, status: 'confirmed' },
        { $set: { status: 'converted', convertedAt: new Date() }, $push: { history: { action: 'converted', by: input.appointment.by, at: new Date() } } },
        { session, returnDocument: 'after' },
      );
      if (!claimed) throw AppError.conflict('This appointment has already been checked in.', 'ALREADY_CONVERTED');
    }

    const seq = await nextSequence(actor.shopId, 'jobCard', session);
    const intakeDate = input.intakeDate ?? new Date();
    const [created] = await JobCard.create(
      [
        {
          shopId: actor.shopId,
          roNumber: `RO-${String(seq).padStart(6, '0')}`,
          vehicleId: vehicle._id,
          customerId: vehicle.ownerId,
          appointmentId: input.appointment?.id,
          serviceCategoryId: category?._id,
          serviceCategoryName: category?.name ?? 'General service',
          reportedIssues: input.reportedIssues,
          odometer: input.odometer,
          intakeDate,
          promisedAt: input.promisedAt,
          priority: input.priority,
          status: 'received',
          statusChangedAt: intakeDate,
          assignedMechanicIds: mechanics.map((m) => m._id),
          dviChecklist: DEFAULT_DVI_ITEMS.map((d) => ({ ...d })),
          advanceAmount: input.advanceAmount,
          advanceMethod: input.advanceAmount > 0 ? input.advanceMethod : null,
          createdBy: actor._id,
        },
      ],
      { session },
    );
    await StatusLog.create(
      [
        {
          shopId: actor.shopId,
          jobCardId: created!._id,
          fromStatus: null,
          toStatus: 'received',
          changedBy: actor._id,
          changedByName: actor.name,
          changedByRole: actor.role,
          note: input.appointment ? 'Checked in from confirmed appointment' : 'Vehicle checked in',
        },
      ],
      { session },
    );
    if (input.appointment) await Appointment.updateOne({ _id: input.appointment.id }, { $set: { jobCardId: created!._id } }, { session });
    if (input.odometer > vehicle.mileage) {
      await Vehicle.updateOne({ _id: vehicle._id }, { $set: { mileage: input.odometer, mileageUpdatedAt: new Date() } }, { session });
    }
    return created!;
  });

  await invalidateJobCaches(job);
  await invalidate(CacheNS.plates(String(actor.shopId)));
  broadcastJob(job, 'created');
  await notify({
    shopId: actor.shopId,
    userIds: [job.customerId],
    type: 'job_created',
    title: `${vehicle.plateNumber} checked in — ${job.roNumber}`,
    message: 'Your vehicle has been received. Track every step live from your dashboard.',
    link: `/app/jobs/${job._id}`,
  });
  if (mechanics.length) {
    await notify({
      shopId: actor.shopId,
      userIds: mechanics.map((m) => m._id),
      type: 'job_assigned',
      title: `New job assigned: ${job.roNumber}`,
      message: `${vehicle.make} ${vehicle.model} (${vehicle.plateNumber}) — ${input.reportedIssues[0] ?? job.serviceCategoryName}`,
      link: `/app/jobs/${job._id}`,
    });
  }
  return job;
}

export async function listJobs(
  user: AuthUser,
  opts: { status?: string; scope?: 'open' | 'closed' | 'all'; mechanicId?: string; search?: string; from?: Date; to?: Date; page: number; limit: number },
) {
  const filter: Record<string, unknown> = { ...jobScope(user) };
  if (opts.status) filter.status = opts.status;
  else if (opts.scope === 'open') filter.status = { $in: OPEN_JOB_STATUSES };
  else if (opts.scope === 'closed') filter.status = { $in: ['closed', 'cancelled'] };
  if (opts.mechanicId && user.role === 'admin') filter.assignedMechanicIds = opts.mechanicId;
  if (opts.from || opts.to) filter.intakeDate = { ...(opts.from ? { $gte: opts.from } : {}), ...(opts.to ? { $lte: opts.to } : {}) };
  if (opts.search) {
    const plateKey = opts.search.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const vehicles = plateKey ? await Vehicle.find({ shopId: user.shopId, plateNormalized: { $regex: escapeRegex(plateKey) } }).select('_id').limit(50).lean() : [];
    filter.$or = [{ roNumber: { $regex: escapeRegex(opts.search.toUpperCase()) } }, { vehicleId: { $in: vehicles.map((v) => v._id) } }];
  }

  const populate = [
    { path: 'vehicleId', select: 'plateNumber make model year color' },
    { path: 'customerId', select: 'name phone' },
    { path: 'assignedMechanicIds', select: 'name' },
  ];

  // FR-7.2 — the mechanic queue is ordered by priority, then intake date.
  if (user.role === 'mechanic' && (opts.scope ?? 'open') === 'open' && !opts.status) {
    const items = await JobCard.find(filter).populate(populate).select('-notes -photos').lean();
    items.sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || +a.intakeDate - +b.intakeDate);
    return { items: items.slice((opts.page - 1) * opts.limit, opts.page * opts.limit), total: items.length, page: opts.page, limit: opts.limit };
  }

  const [items, total] = await Promise.all([
    JobCard.find(filter)
      .sort({ intakeDate: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .populate(populate)
      .select('-notes -photos -dviChecklist')
      .lean(),
    JobCard.countDocuments(filter),
  ]);
  return { items, total, page: opts.page, limit: opts.limit };
}

/** Full job view; customers get the same data minus internal staff notes (FR-5.3 — always read from MongoDB). */
export async function getJobDetail(user: AuthUser, id: string) {
  const job = await JobCard.findOne({ _id: id, ...jobScope(user) })
    .populate('vehicleId', 'plateNumber make model year color mileage vin fuelType')
    .populate('customerId', 'name phone email')
    .populate('assignedMechanicIds', 'name specialization')
    .populate('completedByIds', 'name')
    .lean();
  if (!job) throw AppError.notFound('Job card');

  const [logs, estimates, invoice, feedback] = await Promise.all([
    StatusLog.find({ jobCardId: job._id }).sort({ timestamp: 1 }).lean(),
    Estimate.find({ jobCardId: job._id }).sort({ createdAt: 1 }).lean(),
    Invoice.findOne({ jobCardId: job._id }).select('-payments.recordedBy').lean(),
    Feedback.findOne({ jobCardId: job._id }).lean(),
  ]);

  const isCustomer = user.role === 'customer';
  return {
    job: {
      ...job,
      notes: isCustomer ? job.notes.filter((n) => !n.internal) : job.notes,
    },
    statusLog: logs,
    // Customers never see drafts that have not been sent to them yet.
    estimates: isCustomer ? estimates.filter((e) => e.status !== 'draft') : estimates,
    invoice,
    feedback,
    flow: JOB_FLOW,
    allowedTransitions: allowedTransitionsFor(user, job.status as JobStatus, job.assignedMechanicIds.map((m) => String((m as { _id: unknown })._id))),
  };
}

/** Pure rule: which statuses this user may move a job to next (manual moves only). */
export function allowedTransitionsFor(user: AuthUser | Actor, from: JobStatus, assigned: string[]): JobStatus[] {
  const legal = JOB_TRANSITIONS[from].filter((s) => s !== 'estimate_sent' && s !== 'approved');
  if (user.role === 'admin') return legal;
  if (user.role === 'mechanic' && assigned.includes(String(user._id))) return legal.filter((s) => MECHANIC_TRANSITIONS[from]?.includes(s));
  return [];
}

/**
 * FR-4.2/4.3/4.4/6.4 — the single gate through which every status change passes.
 * Legality, role, and business preconditions are enforced here (server-side),
 * the job update is conditional on its current status (no lost updates), and
 * the immutable StatusLog entry is written in the same transaction.
 */
export async function transitionJob(actor: Actor, jobId: string | Types.ObjectId, to: JobStatus, note = '', opts: { system?: boolean } = {}) {
  const pre = await JobCard.findOne({ _id: jobId, shopId: actor.shopId }).lean();
  if (!pre) throw AppError.notFound('Job card');
  const from = pre.status as JobStatus;

  if (from === to) throw AppError.conflict(`The job is already ${JOB_STATUS_LABELS[to]}.`, 'NO_CHANGE');
  if (!JOB_TRANSITIONS[from].includes(to)) {
    const next = JOB_TRANSITIONS[from].map((s) => JOB_STATUS_LABELS[s]).join(' or ') || 'none (job is finished)';
    throw AppError.conflict(`Cannot move from "${JOB_STATUS_LABELS[from]}" to "${JOB_STATUS_LABELS[to]}". Statuses must follow the workflow — next allowed: ${next}.`, 'INVALID_TRANSITION');
  }
  if ((to === 'estimate_sent' || to === 'approved') && !opts.system) {
    throw AppError.conflict(
      to === 'estimate_sent' ? 'This step happens automatically when an estimate is sent to the customer.' : 'This step happens automatically when the customer approves the estimate.',
      'ESTIMATE_DRIVEN',
    );
  }
  if (!opts.system) {
    if (actor.role === 'customer') throw AppError.forbidden();
    if (actor.role === 'mechanic') {
      if (!pre.assignedMechanicIds.some((m) => String(m) === String(actor._id))) throw AppError.forbidden('You are not assigned to this job.');
      if (!MECHANIC_TRANSITIONS[from]?.includes(to)) throw AppError.forbidden(`Only an admin can move a job to "${JOB_STATUS_LABELS[to]}".`);
    }
  }
  if (to === 'cancelled' && !note.trim()) throw AppError.validation({ note: 'Give a reason for cancelling this job' });

  // ---- Business preconditions ----
  if (to === 'in_repair') {
    // FR-6.4 — never start repair without an approved estimate.
    const primary = await Estimate.findOne({ jobCardId: pre._id, kind: 'primary' }).sort({ createdAt: -1 }).lean();
    if (!primary || primary.status !== 'approved') {
      throw AppError.conflict('Repair cannot start until the customer has approved the estimate.', 'ESTIMATE_NOT_APPROVED');
    }
    if (pre.assignedMechanicIds.length === 0) throw AppError.conflict('Assign at least one mechanic before starting the repair.', 'NO_MECHANIC');
  }
  if (to === 'quality_check') {
    const pendingAddon = await Estimate.exists({ jobCardId: pre._id, kind: 'addon', status: { $in: ['draft', 'sent'] } });
    if (pendingAddon) throw AppError.conflict('An add-on estimate is still awaiting a decision. Resolve it before quality check.', 'ADDON_PENDING');
    const approved = await Estimate.find({ jobCardId: pre._id, status: 'approved' }).select('lineItems').lean();
    const unconfirmed = approved.flatMap((e) => e.lineItems).filter((l) => l.type === 'part' && !l.used);
    if (unconfirmed.length) {
      throw AppError.conflict(
        `Confirm usage of ${unconfirmed.length} approved part${unconfirmed.length === 1 ? '' : 's'} (${unconfirmed.map((l) => l.description).join(', ')}) before quality check.`,
        'PARTS_UNCONFIRMED',
      );
    }
  }

  const now = new Date();
  const result = await runTransaction(async (session) => {
    const set: Record<string, unknown> = { status: to, statusChangedAt: now };
    if (to === 'ready_for_pickup') {
      set.completedByIds = pre.assignedMechanicIds; // FR-7.4
      set.completedAt = now;
    }
    if (to === 'closed') {
      set.closedAt = now;
      set.closedBy = actor._id;
    }
    if (to === 'cancelled') set.cancelledReason = note;

    const job = await JobCard.findOneAndUpdate({ _id: pre._id, status: from }, { $set: set }, { returnDocument: 'after', session });
    if (!job) throw AppError.conflict('This job was updated by someone else a moment ago. Refresh and try again.', 'STALE_STATUS');

    await StatusLog.create(
      [{ shopId: actor.shopId, jobCardId: job._id, fromStatus: from, toStatus: to, changedBy: actor._id, changedByName: actor.name, changedByRole: actor.role, note, timestamp: now }],
      { session },
    );

    // FR-9.1 — the invoice is generated in the same transaction that closes the job.
    const invoice = to === 'closed' ? await createInvoiceForJob(job, session) : null;
    return { job, invoice };
  });

  const { job, invoice } = result;
  await invalidateJobCaches(job);
  broadcastJob(job, 'status', { fromStatus: from, note });
  await notifyStatusChange(job, from, to);
  if (invoice) await sendInvoiceNotification(invoice);
  return job;
}

async function notifyStatusChange(job: JobCardDoc, from: JobStatus, to: JobStatus) {
  const vehicle = await Vehicle.findById(job.vehicleId).select('plateNumber make model').lean();
  const plate = vehicle?.plateNumber ?? '';
  const base = { shopId: job.shopId, userIds: [job.customerId], link: `/app/jobs/${job._id}` };

  if (to === 'ready_for_pickup') {
    // FR-10.1 — email (and optional SMS) when the vehicle is ready.
    await notify({
      ...base,
      type: 'ready_for_pickup',
      title: `${plate} is ready for pickup`,
      message: `Work on ${job.roNumber} is complete and passed quality check. Your vehicle is ready to collect.`,
      email: {
        subject: `Your ${vehicle?.make ?? ''} ${vehicle?.model ?? ''} is ready for pickup`.replace(/\s+/g, ' '),
        lines: [`Good news — work on ${job.roNumber} for ${plate} is complete and has passed our quality check.`, 'Your vehicle is ready to collect during opening hours.'],
        ctaLabel: 'View job details',
      },
      sms: `${plate} is ready for pickup (${job.roNumber}).`,
    });
    return;
  }
  if (to === 'closed') return; // invoice notification covers closure
  await notify({
    ...base,
    type: 'job_status',
    title: `${job.roNumber}: ${JOB_STATUS_LABELS[to]}`,
    message: to === 'cancelled' ? `Job for ${plate} was cancelled: ${job.cancelledReason}` : `${plate} moved from ${JOB_STATUS_LABELS[from]} to ${JOB_STATUS_LABELS[to]}.`,
  });
}

/** FR-7.1 */
export async function assignMechanics(admin: AuthUser, id: string, mechanicIds: string[]) {
  const job = await loadJob(admin, id);
  if (job.status === 'closed' || job.status === 'cancelled') throw AppError.conflict('Mechanics cannot be changed on a finished job.');
  const mechanics = await validateMechanics(admin.shopId, mechanicIds);
  if (mechanics.length === 0 && ['in_repair', 'quality_check'].includes(job.status)) {
    throw AppError.validation({ mechanicIds: 'A job in repair needs at least one mechanic' });
  }
  const before = new Set(job.assignedMechanicIds.map(String));
  job.assignedMechanicIds = mechanics.map((m) => m._id) as unknown as typeof job.assignedMechanicIds;
  await job.save();

  const added = mechanics.filter((m) => !before.has(String(m._id)));
  if (added.length) {
    const vehicle = await Vehicle.findById(job.vehicleId).select('plateNumber make model').lean();
    await notify({
      shopId: admin.shopId,
      userIds: added.map((m) => m._id),
      type: 'job_assigned',
      title: `New job assigned: ${job.roNumber}`,
      message: `${vehicle?.make ?? ''} ${vehicle?.model ?? ''} (${vehicle?.plateNumber ?? ''}) — ${JOB_STATUS_LABELS[job.status as JobStatus]}`,
      link: `/app/jobs/${job._id}`,
    });
  }
  await invalidate(CacheNS.workload(String(admin.shopId)));
  broadcastJob(job, 'assignment');
  return job;
}

export async function updateJobDetails(
  admin: AuthUser,
  id: string,
  patch: Partial<{ reportedIssues: string[]; priority: string; promisedAt: Date | null; odometer: number; advanceAmount: number; advanceMethod: PaymentMethod | null }>,
) {
  const job = await loadJob(admin, id);
  if (job.status === 'closed' || job.status === 'cancelled') throw AppError.conflict('A finished job card cannot be edited.');
  if (patch.advanceAmount !== undefined && patch.advanceAmount > 0 && !(patch.advanceMethod ?? job.advanceMethod)) {
    throw AppError.validation({ advanceMethod: 'Select how the deposit was paid' });
  }
  job.set(patch);
  await job.save();
  await invalidateJobCaches(job);
  broadcastJob(job, 'details');
  return job;
}

/** FR-4.5 — DVI checklist (pass / attention / fail per item). */
export async function updateDvi(actor: AuthUser, id: string, items: { category: string; item: string; result: string; note: string }[]) {
  const job = await loadJob(actor, id);
  if (job.status === 'closed' || job.status === 'cancelled') throw AppError.conflict('The inspection of a finished job cannot be changed.');
  job.set('dviChecklist', items);
  job.dviUpdatedAt = new Date();
  job.dviUpdatedBy = actor._id;
  await job.save();
  broadcastJob(job, 'dvi');
  return job.dviChecklist;
}

/** FR-4.6 — staff notes (internal by default, optionally shared with the customer). */
export async function addNote(actor: AuthUser, id: string, body: string, internal: boolean) {
  const job = await loadJob(actor, id);
  job.notes.push({ authorId: actor._id, authorName: actor.name, authorRole: actor.role, body, internal });
  await job.save();
  if (!internal) {
    await notify({ shopId: actor.shopId, userIds: [job.customerId], type: 'job_status', title: `Update on ${job.roNumber}`, message: body.slice(0, 180), link: `/app/jobs/${job._id}` });
  }
  broadcastJob(job, 'note');
  return job.notes[job.notes.length - 1];
}

/** FR-4.6 — photo evidence (validated by magic bytes, stored on Cloudinary or disk). */
export async function addPhotos(actor: AuthUser, id: string, files: { buffer: Buffer }[], caption: string) {
  const job = await loadJob(actor, id);
  if (files.length === 0) throw AppError.validation({ photos: 'Choose at least one photo' });
  if (job.photos.length + files.length > 30) throw AppError.validation({ photos: 'A job card can hold at most 30 photos' });
  const stored = [];
  for (const f of files) {
    try {
      stored.push(await storeImage(f.buffer, `jobs/${job._id}`));
    } catch {
      for (const s of stored) await removeStoredFile(s.storageKey);
      throw AppError.validation({ photos: 'Only JPEG, PNG or WebP images are allowed' });
    }
  }
  for (const s of stored) job.photos.push({ ...s, caption, uploadedBy: actor._id, uploadedByName: actor.name });
  await job.save();
  broadcastJob(job, 'photos');
  return job.photos.slice(-stored.length);
}

export async function removePhoto(actor: AuthUser, id: string, photoId: string) {
  const job = await loadJob(actor, id);
  const photo = job.photos.id(photoId);
  if (!photo) throw AppError.notFound('Photo');
  if (actor.role !== 'admin' && String(photo.uploadedBy) !== actor.id) throw AppError.forbidden('Only the uploader or an admin can remove this photo.');
  const key = photo.storageKey;
  photo.deleteOne();
  await job.save();
  await removeStoredFile(key);
  broadcastJob(job, 'photos');
}

export function actorFrom(user: AuthUser): Actor {
  return { _id: user._id, name: user.name, role: user.role, shopId: user.shopId };
}
