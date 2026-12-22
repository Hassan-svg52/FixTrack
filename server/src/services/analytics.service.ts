import type { Types } from 'mongoose';
import { Appointment } from '../models/Appointment.js';
import { Feedback } from '../models/Feedback.js';
import { Invoice } from '../models/Invoice.js';
import { JobCard } from '../models/JobCard.js';
import { endOfDay, startOfDay } from '../utils/dates.js';
import { round2 } from '../utils/money.js';
import { JOB_STATUSES, OPEN_JOB_STATUSES } from '../utils/constants.js';
import { CacheNS, cached, keyOf } from './cache.service.js';
import { lowStockSummary, topUsedParts } from './inventory.service.js';
import { listMechanicsWithWorkload } from './user.service.js';

export type Granularity = 'day' | 'week' | 'month';

interface Range {
  from: Date;
  to: Date;
}

const norm = (r: Range): Range => ({ from: startOfDay(r.from), to: endOfDay(r.to) });
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Start of the bucket containing `d`, in server-local time — the same instant $dateTrunc returns with `timezone: tz()`. */
function bucketStart(d: Date, granularity: Granularity): Date {
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  if (granularity === 'week') b.setDate(b.getDate() - ((b.getDay() + 6) % 7)); // back to Monday
  if (granularity === 'month') b.setDate(1);
  return b;
}

/**
 * $group only emits buckets that contain data; a time-series chart needs every
 * bucket in range (an empty day is a real zero, not a gap to close up).
 */
export function fillBuckets<T extends { period: Date }>(from: Date, to: Date, granularity: Granularity, rows: T[], empty: (period: Date) => T): T[] {
  const byTime = new Map(rows.map((r) => [+r.period, r]));
  const out: T[] = [];
  for (let b = bucketStart(from, granularity); b <= to && out.length < 1200; ) {
    out.push(byTime.get(+b) ?? empty(new Date(b)));
    if (granularity === 'day') b.setDate(b.getDate() + 1);
    else if (granularity === 'week') b.setDate(b.getDate() + 7);
    else b.setMonth(b.getMonth() + 1);
  }
  return out;
}

/**
 * FR-12.1 — revenue from paid invoices of closed jobs, bucketed by day/week/month
 * with MongoDB $dateTrunc (NFR-1.3: aggregation pipelines, indexed on shopId/paymentStatus/paidAt).
 */
export async function revenue(shopId: Types.ObjectId, range: Range, granularity: Granularity) {
  const { from, to } = norm(range);
  return cached(CacheNS.analytics(String(shopId)), `revenue:${keyOf({ from: +from, to: +to, granularity })}`, 300, async () => {
    const [series, totals, collected] = await Promise.all([
      Invoice.aggregate<{ _id: Date; revenue: number; invoices: number }>([
        { $match: { shopId, paymentStatus: 'paid', paidAt: { $gte: from, $lte: to } } },
        { $group: { _id: { $dateTrunc: { date: '$paidAt', unit: granularity, timezone: tz(), startOfWeek: 'monday' } }, revenue: { $sum: '$total' }, invoices: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Invoice.aggregate<{ _id: null; revenue: number; labor: number; parts: number; tax: number; invoices: number }>([
        { $match: { shopId, paymentStatus: 'paid', paidAt: { $gte: from, $lte: to } } },
        { $group: { _id: null, revenue: { $sum: '$total' }, labor: { $sum: '$subtotalLabor' }, parts: { $sum: '$subtotalParts' }, tax: { $sum: '$tax' }, invoices: { $sum: 1 } } },
      ]),
      Invoice.aggregate<{ _id: null; outstanding: number; count: number }>([
        { $match: { shopId, paymentStatus: { $ne: 'paid' } } },
        { $group: { _id: null, outstanding: { $sum: '$balance' }, count: { $sum: 1 } } },
      ]),
    ]);
    const t = totals[0];
    return {
      from,
      to,
      granularity,
      total: round2(t?.revenue ?? 0),
      labor: round2(t?.labor ?? 0),
      parts: round2(t?.parts ?? 0),
      tax: round2(t?.tax ?? 0),
      paidInvoices: t?.invoices ?? 0,
      averageInvoice: t?.invoices ? round2(t.revenue / t.invoices) : 0,
      outstanding: round2(collected[0]?.outstanding ?? 0),
      unpaidInvoices: collected[0]?.count ?? 0,
      series: fillBuckets(
        from,
        to,
        granularity,
        series.map((s) => ({ period: s._id, revenue: round2(s.revenue), invoices: s.invoices })),
        (period) => ({ period, revenue: 0, invoices: 0 }),
      ),
    };
  });
}

/** FR-12.2 — live job counts per status (short TTL; invalidated on every transition). */
export async function statusSnapshot(shopId: Types.ObjectId) {
  return cached(CacheNS.analytics(String(shopId)), 'status-snapshot', 30, async () => {
    const today = startOfDay(new Date());
    const [rows, closedToday, receivedToday, pendingAppointments] = await Promise.all([
      JobCard.aggregate<{ _id: string; count: number }>([{ $match: { shopId, status: { $in: OPEN_JOB_STATUSES } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      JobCard.countDocuments({ shopId, status: 'closed', closedAt: { $gte: today } }),
      JobCard.countDocuments({ shopId, intakeDate: { $gte: today } }),
      Appointment.countDocuments({ shopId, status: 'pending' }),
    ]);
    const counts = Object.fromEntries(JOB_STATUSES.filter((s) => OPEN_JOB_STATUSES.includes(s)).map((s) => [s, 0])) as Record<string, number>;
    for (const r of rows) counts[r._id] = r.count;
    return {
      counts,
      open: rows.reduce((s, r) => s + r.count, 0),
      awaitingApproval: counts.estimate_sent ?? 0,
      inRepair: counts.in_repair ?? 0,
      readyForPickup: counts.ready_for_pickup ?? 0,
      closedToday,
      receivedToday,
      pendingAppointments,
    };
  });
}

/** FR-12.3 — most-requested service categories (job cards + appointment requests). */
export async function topServices(shopId: Types.ObjectId, range: Range, limit = 8) {
  const { from, to } = norm(range);
  return cached(CacheNS.analytics(String(shopId)), `services:${keyOf({ from: +from, to: +to, limit })}`, 300, async () => {
    const rows = await JobCard.aggregate<{ _id: string; jobs: number }>([
      { $match: { shopId, intakeDate: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$serviceCategoryName', jobs: { $sum: 1 } } },
      { $sort: { jobs: -1, _id: 1 } },
      { $limit: limit },
    ]);
    return rows.map((r) => ({ name: r._id, jobs: r.jobs }));
  });
}

/** FR-12.4 — average intake → delivery turnaround, overall and per service. */
export async function turnaround(shopId: Types.ObjectId, range: Range) {
  const { from, to } = norm(range);
  return cached(CacheNS.analytics(String(shopId)), `turnaround:${keyOf({ from: +from, to: +to })}`, 300, async () => {
    interface Row {
      _id: string | null;
      avgHours: number;
      minHours: number;
      maxHours: number;
      jobs: number;
    }
    const [rows] = await JobCard.aggregate<{ overall: Row[]; byService: Row[] }>([
      { $match: { shopId, status: 'closed', closedAt: { $gte: from, $lte: to } } },
      { $project: { serviceCategoryName: 1, hours: { $divide: [{ $subtract: ['$closedAt', '$intakeDate'] }, 3_600_000] } } },
      {
        $facet: {
          overall: [{ $group: { _id: null, avgHours: { $avg: '$hours' }, minHours: { $min: '$hours' }, maxHours: { $max: '$hours' }, jobs: { $sum: 1 } } }],
          byService: [{ $group: { _id: '$serviceCategoryName', avgHours: { $avg: '$hours' }, minHours: { $min: '$hours' }, maxHours: { $max: '$hours' }, jobs: { $sum: 1 } } }, { $sort: { avgHours: -1 } }],
        },
      },
    ]);
    const o = rows?.overall[0];
    return {
      averageHours: round2(o?.avgHours ?? 0),
      fastestHours: round2(o?.minHours ?? 0),
      slowestHours: round2(o?.maxHours ?? 0),
      closedJobs: o?.jobs ?? 0,
      byService: (rows?.byService ?? []).map((r) => ({ name: r._id ?? 'General service', averageHours: round2(r.avgHours), jobs: r.jobs })),
    };
  });
}

/** FR-7.4 — jobs completed per mechanic, per week or month. */
export async function mechanicPerformance(shopId: Types.ObjectId, range: Range, granularity: 'week' | 'month') {
  const { from, to } = norm(range);
  return cached(CacheNS.analytics(String(shopId)), `mech-perf:${keyOf({ from: +from, to: +to, granularity })}`, 300, async () => {
    const rows = await JobCard.aggregate<{ _id: { mechanic: Types.ObjectId; period: Date }; jobs: number; name: string }>([
      { $match: { shopId, completedAt: { $gte: from, $lte: to } } },
      { $unwind: '$completedByIds' },
      { $group: { _id: { mechanic: '$completedByIds', period: { $dateTrunc: { date: '$completedAt', unit: granularity, timezone: tz(), startOfWeek: 'monday' } } }, jobs: { $sum: 1 } } },
      { $lookup: { from: 'users', localField: '_id.mechanic', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      { $project: { jobs: 1, name: '$m.name' } },
      { $sort: { '_id.period': 1, name: 1 } },
    ]);
    const byMechanic = new Map<string, { mechanicId: string; name: string; total: number; periods: { period: Date; jobs: number }[] }>();
    for (const r of rows) {
      const key = String(r._id.mechanic);
      const entry = byMechanic.get(key) ?? { mechanicId: key, name: r.name, total: 0, periods: [] };
      entry.total += r.jobs;
      entry.periods.push({ period: r._id.period, jobs: r.jobs });
      byMechanic.set(key, entry);
    }
    return { granularity, mechanics: [...byMechanic.values()].sort((a, b) => b.total - a.total) };
  });
}

/** FR-11.2 — average rating and recent comments. */
export async function feedbackSummary(shopId: Types.ObjectId) {
  return cached(CacheNS.analytics(String(shopId)), 'feedback', 300, async () => {
    const [agg, recent] = await Promise.all([
      Feedback.aggregate<{ _id: null; avg: number; count: number; dist: number[] }>([
        { $match: { shopId } },
        { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 }, dist: { $push: '$rating' } } },
      ]),
      Feedback.find({ shopId })
        .sort({ createdAt: -1 })
        .limit(8)
        .populate('customerId', 'name')
        .populate({ path: 'jobCardId', select: 'roNumber serviceCategoryName vehicleId', populate: { path: 'vehicleId', select: 'plateNumber make model' } })
        .lean(),
    ]);
    const a = agg[0];
    const distribution = [1, 2, 3, 4, 5].map((star) => ({ star, count: a?.dist.filter((d) => d === star).length ?? 0 }));
    return { average: round2(a?.avg ?? 0), count: a?.count ?? 0, distribution, recent };
  });
}

/** One call for the admin dashboard. */
export async function dashboard(shopId: Types.ObjectId, range: Range, granularity: Granularity) {
  const [rev, snapshot, services, parts, tat, feedback, lowStock, workload] = await Promise.all([
    revenue(shopId, range, granularity),
    statusSnapshot(shopId),
    topServices(shopId, range),
    topUsedParts(shopId, { from: range.from, to: range.to, limit: 8 }),
    turnaround(shopId, range),
    feedbackSummary(shopId),
    lowStockSummary(shopId),
    listMechanicsWithWorkload(shopId),
  ]);
  return { revenue: rev, snapshot, topServices: services, topParts: parts, turnaround: tat, feedback, lowStock, workload };
}
