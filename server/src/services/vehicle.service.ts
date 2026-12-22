import type { Types } from 'mongoose';
import { Estimate } from '../models/Estimate.js';
import { Invoice } from '../models/Invoice.js';
import { JobCard } from '../models/JobCard.js';
import { User } from '../models/User.js';
import { Vehicle, normalizePlate } from '../models/Vehicle.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { OPEN_JOB_STATUSES } from '../utils/constants.js';
import { escapeRegex } from '../validators/common.js';
import type { z } from 'zod';
import type { createVehicleSchema, updateVehicleSchema } from '../validators/vehicle.validators.js';
import { CacheNS, cached, invalidate } from './cache.service.js';

/** NFR-2.5 — customers only ever see their own vehicles; the filter is applied in the query itself. */
export function vehicleScope(user: AuthUser): Record<string, unknown> {
  return user.role === 'customer' ? { shopId: user.shopId, ownerId: user._id } : { shopId: user.shopId };
}

export async function getVehicleOrThrow(user: AuthUser, id: string) {
  const vehicle = await Vehicle.findOne({ _id: id, ...vehicleScope(user) });
  if (!vehicle) throw AppError.notFound('Vehicle');
  return vehicle;
}

export async function createVehicle(user: AuthUser, input: z.output<typeof createVehicleSchema>) {
  let ownerId: Types.ObjectId | string = user._id;
  if (user.role !== 'customer') {
    if (!input.ownerId) throw AppError.validation({ ownerId: 'Select the vehicle owner' });
    const owner = await User.exists({ _id: input.ownerId, shopId: user.shopId, role: 'customer' });
    if (!owner) throw AppError.validation({ ownerId: 'Customer not found' });
    ownerId = input.ownerId;
  }
  const plateNormalized = normalizePlate(input.plateNumber);
  const existing = await Vehicle.findOne({ shopId: user.shopId, plateNormalized }).lean();
  if (existing) {
    const msg = String(existing.ownerId) === String(ownerId) ? 'This vehicle is already on your profile.' : 'This number plate is already registered with the garage. Please contact the front desk.';
    throw AppError.conflict(msg, 'DUPLICATE', { plateNumber: msg });
  }
  const { ownerId: _o, ...data } = input;
  const vehicle = await Vehicle.create({ ...data, shopId: user.shopId, ownerId, plateNormalized });
  await invalidate(CacheNS.plates(String(user.shopId)));
  return vehicle;
}

export async function updateVehicle(user: AuthUser, id: string, patch: z.output<typeof updateVehicleSchema>) {
  const vehicle = await getVehicleOrThrow(user, id);
  if (patch.mileage !== undefined && patch.mileage < vehicle.mileage && user.role === 'customer') {
    throw AppError.validation({ mileage: `Mileage cannot go below the last recorded reading (${vehicle.mileage.toLocaleString()})` });
  }
  if (patch.plateNumber && user.role === 'customer' && normalizePlate(patch.plateNumber) !== vehicle.plateNormalized) {
    throw AppError.validation({ plateNumber: 'Number plates can only be corrected by the garage. Please contact the front desk.' });
  }
  if (patch.mileage !== undefined && patch.mileage !== vehicle.mileage) vehicle.mileageUpdatedAt = new Date();
  vehicle.set(patch);
  await vehicle.save();
  await invalidate(CacheNS.vehicle(String(vehicle._id)), CacheNS.plates(String(user.shopId)));
  return vehicle;
}

export async function archiveVehicle(user: AuthUser, id: string) {
  const vehicle = await getVehicleOrThrow(user, id);
  if (await JobCard.exists({ vehicleId: vehicle._id, status: { $in: OPEN_JOB_STATUSES } })) {
    throw AppError.conflict('This vehicle has an open job card and cannot be removed yet.');
  }
  vehicle.isActive = false;
  await vehicle.save();
  await invalidate(CacheNS.vehicle(String(vehicle._id)), CacheNS.plates(String(user.shopId)));
}

export async function listVehicles(user: AuthUser, opts: { search?: string; ownerId?: string; page: number; limit: number }) {
  const filter: Record<string, unknown> = { ...vehicleScope(user), isActive: true };
  if (opts.ownerId && user.role !== 'customer') filter.ownerId = opts.ownerId;
  if (opts.search) {
    const rx = new RegExp(escapeRegex(opts.search), 'i');
    const key = normalizePlate(opts.search);
    filter.$or = [...(key ? [{ plateNormalized: { $regex: escapeRegex(key) } }] : []), { make: rx }, { model: rx }];
  }
  const [items, total] = await Promise.all([
    Vehicle.find(filter)
      .sort({ createdAt: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .populate(user.role === 'customer' ? [] : [{ path: 'ownerId', select: 'name phone email' }])
      .lean(),
    Vehicle.countDocuments(filter),
  ]);
  const activeJobs = await JobCard.find({ vehicleId: { $in: items.map((v) => v._id) }, status: { $in: OPEN_JOB_STATUSES } })
    .select('vehicleId status roNumber')
    .lean();
  const activeByVehicle = new Map(activeJobs.map((j) => [String(j.vehicleId), { _id: j._id, status: j.status, roNumber: j.roNumber }]));
  return {
    items: items.map((v) => ({ ...v, activeJob: activeByVehicle.get(String(v._id)) ?? null })),
    total,
    page: opts.page,
    limit: opts.limit,
  };
}

export interface HistoryEntry {
  jobCardId: string;
  roNumber: string;
  status: string;
  serviceCategoryName: string;
  reportedIssues: string[];
  odometer: number;
  intakeDate: Date;
  closedAt?: Date | null;
  mechanics: string[];
  partsReplaced: { name: string; sku: string; qty: number }[];
  labor: { description: string; hours: number }[];
  total: number;
  invoiceNumber?: string;
  paymentStatus?: string;
}

/** FR-2.3 — persistent service history, newest first, cached per vehicle and invalidated on job writes. */
export async function vehicleHistory(vehicleId: Types.ObjectId | string): Promise<HistoryEntry[]> {
  return cached(CacheNS.vehicle(String(vehicleId)), 'history', 900, async () => {
    const jobs = await JobCard.find({ vehicleId, status: { $ne: 'cancelled' } })
      .sort({ intakeDate: -1 })
      .populate<{ assignedMechanicIds: { name: string }[] }>('assignedMechanicIds', 'name')
      .lean();
    const jobIds = jobs.map((j) => j._id);
    const [estimates, invoices] = await Promise.all([
      Estimate.find({ jobCardId: { $in: jobIds }, status: 'approved' }).lean(),
      Invoice.find({ jobCardId: { $in: jobIds } }).select('jobCardId invoiceNumber total paymentStatus').lean(),
    ]);
    const invByJob = new Map(invoices.map((i) => [String(i.jobCardId), i]));
    return jobs.map((j) => {
      const ests = estimates.filter((e) => String(e.jobCardId) === String(j._id));
      const lines = ests.flatMap((e) => e.lineItems);
      const inv = invByJob.get(String(j._id));
      return {
        jobCardId: String(j._id),
        roNumber: j.roNumber,
        status: j.status,
        serviceCategoryName: j.serviceCategoryName,
        reportedIssues: j.reportedIssues,
        odometer: j.odometer,
        intakeDate: j.intakeDate,
        closedAt: j.closedAt ?? null,
        mechanics: j.assignedMechanicIds.map((m) => m.name),
        partsReplaced: lines.filter((l) => l.type === 'part' && l.used).map((l) => ({ name: l.description, sku: l.sku ?? '', qty: l.qty })),
        labor: lines.filter((l) => l.type === 'labor').map((l) => ({ description: l.description, hours: l.qty })),
        total: inv?.total ?? ests.reduce((s, e) => s + e.total, 0),
        invoiceNumber: inv?.invoiceNumber,
        paymentStatus: inv?.paymentStatus,
      };
    });
  });
}

/** FR-2.2 — plate is the intake lookup key, regardless of spacing/case. */
export async function lookupByPlate(shopId: Types.ObjectId, plate: string) {
  const key = normalizePlate(plate);
  if (!key) throw AppError.badRequest('Enter a number plate.');
  const vehicle = await cached(CacheNS.plates(String(shopId)), key, 300, () =>
    Vehicle.findOne({ shopId, plateNormalized: key }).populate('ownerId', 'name phone email').lean(),
  );
  if (!vehicle) throw new AppError(404, `No vehicle found with plate ${plate.toUpperCase()}.`, 'NOT_FOUND');
  const [history, openJob] = await Promise.all([
    vehicleHistory(vehicle._id),
    JobCard.findOne({ vehicleId: vehicle._id, status: { $in: OPEN_JOB_STATUSES } }).select('roNumber status').lean(),
  ]);
  return { vehicle, history, openJob };
}
