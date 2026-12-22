import crypto from 'node:crypto';
import type { Types } from 'mongoose';
import { JobCard } from '../models/JobCard.js';
import { User } from '../models/User.js';
import { Vehicle, normalizePlate } from '../models/Vehicle.js';
import { AppError } from '../utils/AppError.js';
import { OPEN_JOB_STATUSES } from '../utils/constants.js';
import { escapeRegex } from '../validators/common.js';
import { hashPassword, publicUser } from './auth.service.js';
import { CacheNS, cached, invalidate } from './cache.service.js';

/** FR-1.4 — mechanics never self-register; only an admin can onboard them. */
export async function createMechanic(shopId: Types.ObjectId, createdBy: Types.ObjectId, input: { name: string; email: string; phone: string; specialization: string; password: string }) {
  if (await User.exists({ email: input.email })) {
    throw AppError.conflict('An account with this email already exists.', 'DUPLICATE', { email: 'This email is already in use' });
  }
  const user = await User.create({
    shopId,
    name: input.name,
    email: input.email,
    phone: input.phone,
    specialization: input.specialization,
    role: 'mechanic',
    passwordHash: await hashPassword(input.password),
    createdBy,
  });
  await invalidate(CacheNS.workload(String(shopId)));
  return publicUser(user);
}

/** FR-7.3 — mechanics with their current open-job counts (cached briefly). */
export async function listMechanicsWithWorkload(shopId: Types.ObjectId, includeInactive = false) {
  return cached(CacheNS.workload(String(shopId)), includeInactive ? 'all' : 'active', 60, async () => {
    const [mechanics, counts, completed] = await Promise.all([
      User.find({ shopId, role: 'mechanic', ...(includeInactive ? {} : { isActive: true }) })
        .sort({ name: 1 })
        .lean(),
      JobCard.aggregate<{ _id: Types.ObjectId; open: number; inRepair: number }>([
        { $match: { shopId, status: { $in: OPEN_JOB_STATUSES } } },
        { $unwind: '$assignedMechanicIds' },
        {
          $group: {
            _id: '$assignedMechanicIds',
            open: { $sum: 1 },
            inRepair: { $sum: { $cond: [{ $eq: ['$status', 'in_repair'] }, 1, 0] } },
          },
        },
      ]),
      JobCard.aggregate<{ _id: Types.ObjectId; last30: number }>([
        { $match: { shopId, completedAt: { $gte: new Date(Date.now() - 30 * 86_400_000) } } },
        { $unwind: '$completedByIds' },
        { $group: { _id: '$completedByIds', last30: { $sum: 1 } } },
      ]),
    ]);
    const byId = new Map(counts.map((c) => [String(c._id), c]));
    const doneById = new Map(completed.map((c) => [String(c._id), c.last30]));
    return mechanics.map((m) => ({
      ...publicUser(m),
      isActive: m.isActive,
      openJobs: byId.get(String(m._id))?.open ?? 0,
      inRepair: byId.get(String(m._id))?.inRepair ?? 0,
      completedLast30Days: doneById.get(String(m._id)) ?? 0,
    }));
  });
}

export async function updateStaff(shopId: Types.ObjectId, id: string, patch: { name?: string; phone?: string; specialization?: string; isActive?: boolean }) {
  const update: Record<string, unknown> = { $set: patch };
  // Deactivation immediately revokes every token the mechanic holds.
  if (patch.isActive === false) update.$inc = { tokenVersion: 1 };
  const user = await User.findOneAndUpdate({ _id: id, shopId, role: 'mechanic' }, update, { returnDocument: 'after', runValidators: true }).lean();
  if (!user) throw AppError.notFound('Mechanic');
  await invalidate(CacheNS.workload(String(shopId)));
  return { ...publicUser(user), isActive: user.isActive };
}

/** Walk-in customers created at the front desk; they can later claim the account via "forgot password". */
export async function createCustomer(shopId: Types.ObjectId, createdBy: Types.ObjectId, input: { name: string; email: string; phone: string; address: string }) {
  if (await User.exists({ email: input.email })) {
    throw AppError.conflict('A customer with this email already exists.', 'DUPLICATE', { email: 'This email is already registered' });
  }
  const user = await User.create({
    ...input,
    shopId,
    role: 'customer',
    createdBy,
    passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex')),
  });
  return publicUser(user);
}

/** FR-2.5 — search customers by name, phone, email or one of their plates. */
export async function listCustomers(shopId: Types.ObjectId, opts: { search?: string; page: number; limit: number }) {
  const filter: Record<string, unknown> = { shopId, role: 'customer' };
  if (opts.search) {
    const rx = new RegExp(escapeRegex(opts.search), 'i');
    const digits = opts.search.replace(/\D/g, '');
    const plateOwners = await Vehicle.find({ shopId, plateNormalized: { $regex: escapeRegex(normalizePlate(opts.search)) || '^$' } })
      .select('ownerId')
      .lean();
    filter.$or = [
      { name: rx },
      { email: rx },
      ...(digits.length >= 3 ? [{ phone: { $regex: digits.split('').join('[\\s\\-()]*') } }] : []),
      { _id: { $in: plateOwners.map((v) => v.ownerId) } },
    ];
  }
  const [items, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1 })
      .skip((opts.page - 1) * opts.limit)
      .limit(opts.limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  const vehicleCounts = await Vehicle.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { shopId, ownerId: { $in: items.map((i) => i._id) }, isActive: true } },
    { $group: { _id: '$ownerId', n: { $sum: 1 } } },
  ]);
  const counts = new Map(vehicleCounts.map((v) => [String(v._id), v.n]));
  return {
    items: items.map((u) => ({ ...publicUser(u), isActive: u.isActive, vehicleCount: counts.get(String(u._id)) ?? 0 })),
    total,
    page: opts.page,
    limit: opts.limit,
  };
}

export async function getCustomer(shopId: Types.ObjectId, id: string) {
  const user = await User.findOne({ _id: id, shopId, role: 'customer' }).lean();
  if (!user) throw AppError.notFound('Customer');
  const vehicles = await Vehicle.find({ shopId, ownerId: user._id, isActive: true }).sort({ createdAt: -1 }).lean();
  const jobs = await JobCard.find({ shopId, customerId: user._id })
    .sort({ intakeDate: -1 })
    .limit(20)
    .select('roNumber status intakeDate vehicleId serviceCategoryName')
    .lean();
  return { customer: { ...publicUser(user), isActive: user.isActive }, vehicles, jobs };
}

/** FR-2.5 — one box at the front desk: name, phone, email or plate. */
export async function globalSearch(shopId: Types.ObjectId, q: string) {
  const rx = new RegExp(escapeRegex(q), 'i');
  const plateKey = normalizePlate(q);
  const digits = q.replace(/\D/g, '');
  const roDigits = q.toUpperCase().replace(/^R\s*O?[\s-]*/, '').replace(/\D/g, '');
  const [customers, vehicles, jobs] = await Promise.all([
    User.find({
      shopId,
      role: 'customer',
      $or: [{ name: rx }, { email: rx }, ...(digits.length >= 3 ? [{ phone: { $regex: digits.split('').join('[\\s\\-()]*') } }] : [])],
    })
      .limit(8)
      .lean(),
    Vehicle.find({
      shopId,
      isActive: true,
      $or: [...(plateKey ? [{ plateNormalized: { $regex: escapeRegex(plateKey) } }] : []), { make: rx }, { model: rx }],
    })
      .populate('ownerId', 'name phone email')
      .limit(8)
      .lean(),
    // RO numbers: "RO-000012", "ro12" and "12" all find RO-000012.
    roDigits.length >= 1 && /^(r\s*o?[\s-]*)?\d+$/i.test(q.trim())
      ? JobCard.find({ shopId, roNumber: { $regex: `-0*${escapeRegex(roDigits.replace(/^0+/, '') || '0')}$` } })
          .sort({ intakeDate: -1 })
          .limit(5)
          .select('roNumber status vehicleId customerId intakeDate')
          .populate('vehicleId', 'plateNumber make model year')
          .populate('customerId', 'name')
          .lean()
      : Promise.resolve([]),
  ]);
  return { customers: customers.map(publicUser), vehicles, jobs };
}
