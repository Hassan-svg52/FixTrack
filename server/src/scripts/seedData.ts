import bcrypt from 'bcryptjs';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import {
  Appointment,
  Counter,
  Estimate,
  Feedback,
  InventoryPart,
  Invoice,
  JobCard,
  Notification,
  ServiceCategory,
  Shop,
  SlotCounter,
  StatusLog,
  StockMovement,
  User,
  Vehicle,
  normalizePlate,
} from '../models/index.js';
import { DEFAULT_DVI_ITEMS, JOB_FLOW, type JobStatus, type Role } from '../utils/constants.js';
import { addDays, fromDateKeyAndSlot, toDateKey } from '../utils/dates.js';
import { computeTotals, round2 } from '../utils/money.js';

export const SEED_SHOP_SLUG = 'northgate-auto-works';

const CATEGORIES = [
  { name: 'Oil & Filter Change', description: 'Synthetic or mineral oil change with new oil filter and fluid top-up.', basePrice: 2500, estimatedHours: 0.75 },
  { name: 'Brake Repair', description: 'Pad, shoe, rotor and fluid service with a full brake-system inspection.', basePrice: 5000, estimatedHours: 2 },
  { name: 'Engine Diagnostics', description: 'OBD-II scan, fault-code analysis and road-test diagnosis.', basePrice: 3500, estimatedHours: 1.5 },
  { name: 'AC Service', description: 'Leak test, refrigerant recharge and cabin-filter replacement.', basePrice: 4500, estimatedHours: 1.5 },
  { name: 'Tyres & Wheel Alignment', description: 'Tyre fitting, balancing and four-wheel alignment.', basePrice: 2500, estimatedHours: 1 },
  { name: 'Battery & Electrical', description: 'Battery testing and replacement, charging system and lighting faults.', basePrice: 1500, estimatedHours: 1 },
  { name: 'Suspension & Steering', description: 'Shock absorbers, bushes, ball joints and steering components.', basePrice: 6000, estimatedHours: 3 },
  { name: 'Periodic Maintenance', description: 'Manufacturer-schedule service: filters, plugs, belts and a 40-point DVI.', basePrice: 8000, estimatedHours: 3 },
];

const PARTS = [
  { sku: 'OIL-5W30-4L', name: 'Engine Oil 5W-30 Synthetic (4L)', category: 'Fluids', brand: 'Castrol', unitPrice: 9500, costPrice: 7800, stockQty: 42, reorderThreshold: 10, location: 'A1' },
  { sku: 'FLT-OIL-T01', name: 'Oil Filter — Toyota/Lexus', category: 'Filters', brand: 'Denso', unitPrice: 1200, costPrice: 800, stockQty: 31, reorderThreshold: 8, location: 'A2' },
  { sku: 'FLT-OIL-H02', name: 'Oil Filter — Honda/Hyundai/Kia', category: 'Filters', brand: 'Mann', unitPrice: 1300, costPrice: 850, stockQty: 6, reorderThreshold: 8, location: 'A2' },
  { sku: 'FLT-AIR-UNI', name: 'Engine Air Filter', category: 'Filters', brand: 'Bosch', unitPrice: 2200, costPrice: 1400, stockQty: 22, reorderThreshold: 6, location: 'A3' },
  { sku: 'FLT-CAB-UNI', name: 'Cabin Air Filter (Activated Carbon)', category: 'Filters', brand: 'Bosch', unitPrice: 2500, costPrice: 1600, stockQty: 14, reorderThreshold: 5, location: 'A3' },
  { sku: 'BRK-PAD-FR', name: 'Front Brake Pad Set (Ceramic)', category: 'Brakes', brand: 'Brembo', unitPrice: 8500, costPrice: 6000, stockQty: 9, reorderThreshold: 4, location: 'B1' },
  { sku: 'BRK-SHO-RR', name: 'Rear Brake Shoe Set', category: 'Brakes', brand: 'TRW', unitPrice: 5500, costPrice: 3800, stockQty: 5, reorderThreshold: 3, location: 'B1' },
  { sku: 'BRK-ROT-FR', name: 'Front Brake Disc Rotor', category: 'Brakes', brand: 'Brembo', unitPrice: 12000, costPrice: 8500, stockQty: 2, reorderThreshold: 4, location: 'B2' },
  { sku: 'BRK-FLD-D4', name: 'Brake Fluid DOT 4 (1L)', category: 'Fluids', brand: 'ATE', unitPrice: 1800, costPrice: 1100, stockQty: 18, reorderThreshold: 5, location: 'A1' },
  { sku: 'IGN-PLG-IR', name: 'Iridium Spark Plug', category: 'Ignition', brand: 'NGK', unitPrice: 2800, costPrice: 1900, stockQty: 48, reorderThreshold: 12, location: 'C1' },
  { sku: 'ELC-BAT-60', name: 'Battery 12V 60Ah AGM', category: 'Electrical', brand: 'Varta', unitPrice: 38000, costPrice: 31000, stockQty: 4, reorderThreshold: 2, location: 'D1' },
  { sku: 'FLD-COOL-1L', name: 'Coolant Concentrate (1L)', category: 'Fluids', brand: 'Prestone', unitPrice: 1500, costPrice: 900, stockQty: 25, reorderThreshold: 8, location: 'A1' },
  { sku: 'AC-R134A-500', name: 'AC Refrigerant R134a (500g)', category: 'AC', brand: 'Honeywell', unitPrice: 4500, costPrice: 3000, stockQty: 3, reorderThreshold: 4, location: 'C3' },
  { sku: 'WPR-SET-24', name: 'Wiper Blade Set 24"/18"', category: 'Body', brand: 'Bosch', unitPrice: 3500, costPrice: 2000, stockQty: 11, reorderThreshold: 4, location: 'E1' },
  { sku: 'ENG-TBK-01', name: 'Timing Belt Kit with Water Pump', category: 'Engine', brand: 'Gates', unitPrice: 45000, costPrice: 35000, stockQty: 0, reorderThreshold: 1, location: 'C2' },
  { sku: 'SUS-SHK-FR', name: 'Front Shock Absorber', category: 'Suspension', brand: 'Monroe', unitPrice: 18000, costPrice: 13000, stockQty: 6, reorderThreshold: 2, location: 'F1' },
  { sku: 'ENG-SRP-BLT', name: 'Serpentine Belt', category: 'Engine', brand: 'Gates', unitPrice: 4500, costPrice: 3000, stockQty: 7, reorderThreshold: 3, location: 'C2' },
];

interface SeedUser {
  key: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  specialization?: string;
}

const USERS: SeedUser[] = [
  { key: 'admin', name: 'Usman Tariq', email: env.SEED_ADMIN_EMAIL, phone: '+92 300 8452000', role: 'admin' },
  { key: 'imran', name: 'Imran Qureshi', email: 'imran@fixtrack.dev', phone: '+92 301 4410101', role: 'mechanic', specialization: 'Engine & diagnostics' },
  { key: 'luis', name: 'Waqas Butt', email: 'waqas@fixtrack.dev', phone: '+92 302 4410102', role: 'mechanic', specialization: 'Brakes & suspension' },
  { key: 'ken', name: 'Kamran Akhtar', email: 'kamran@fixtrack.dev', phone: '+92 303 4410103', role: 'mechanic', specialization: 'Electrical & AC' },
  { key: 'ayesha', name: 'Ayesha Khan', email: 'customer@fixtrack.dev', phone: '+92 321 5503301', role: 'customer' },
  { key: 'michael', name: 'Ali Raza', email: 'ali.raza@example.com', phone: '+92 333 5503302', role: 'customer' },
  { key: 'priya', name: 'Zainab Hussain', email: 'zainab.hussain@example.com', phone: '+92 345 5503303', role: 'customer' },
  { key: 'tom', name: 'Hamza Sheikh', email: 'hamza.sheikh@example.com', phone: '+92 312 5503304', role: 'customer' },
  { key: 'fatima', name: 'Fatima Zahra', email: 'fatima.zahra@example.com', phone: '+92 300 5503305', role: 'customer' },
];

const VEHICLES = [
  { key: 'corolla', owner: 'ayesha', plateNumber: 'FTX-4821', make: 'Toyota', model: 'Corolla Altis', year: 2018, color: 'Silver', mileage: 68_420, fuelType: 'petrol' },
  { key: 'swift', owner: 'ayesha', plateNumber: 'GLM-118', make: 'Suzuki', model: 'Swift', year: 2017, color: 'Red', mileage: 91_210, fuelType: 'petrol' },
  { key: 'civic', owner: 'michael', plateNumber: 'BRK-4471', make: 'Honda', model: 'Civic EX', year: 2020, color: 'Black', mileage: 41_050, fuelType: 'petrol' },
  { key: 'tucson', owner: 'priya', plateNumber: 'NVA-5520', make: 'Hyundai', model: 'Tucson', year: 2021, color: 'White', mileage: 33_780, fuelType: 'hybrid' },
  { key: 'ranger', owner: 'tom', plateNumber: 'RJT-6604', make: 'Ford', model: 'Ranger XLT', year: 2019, color: 'Blue', mileage: 87_300, fuelType: 'diesel' },
  { key: 'hilux', owner: 'tom', plateNumber: 'ZEP-3307', make: 'Toyota', model: 'Hilux', year: 2016, color: 'Grey', mileage: 142_900, fuelType: 'diesel' },
  { key: 'sportage', owner: 'fatima', plateNumber: 'KDN-7341', make: 'Kia', model: 'Sportage', year: 2022, color: 'Green', mileage: 24_610, fuelType: 'petrol' },
] as const;

type LineSpec = { type: 'labor'; description: string; qty: number; unitPrice: number } | { type: 'part'; sku: string; qty: number };

interface JobSpec {
  vehicle: (typeof VEHICLES)[number]['key'];
  category: string;
  issues: string[];
  daysAgo: number;
  status: JobStatus;
  mechanics: string[];
  lines?: LineSpec[];
  addon?: LineSpec[];
  advance?: number;
  payment?: 'paid' | 'partial' | 'unpaid';
  paymentMethod?: 'cash' | 'card' | 'bank_transfer';
  rating?: number;
  comment?: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  note?: string;
}

const L = (description: string, hours: number, rate = 2500): LineSpec => ({ type: 'labor', description, qty: hours, unitPrice: rate });
const P = (sku: string, qty = 1): LineSpec => ({ type: 'part', sku, qty });

const JOBS: JobSpec[] = [
  // ---------- Historical, closed (service history + analytics) ----------
  { vehicle: 'corolla', category: 'Oil & Filter Change', issues: ['Scheduled oil change'], daysAgo: 84, status: 'closed', mechanics: ['imran'], lines: [L('Oil & filter change labour', 0.75), P('OIL-5W30-4L'), P('FLT-OIL-T01')], payment: 'paid', paymentMethod: 'card', rating: 5, comment: 'Quick and transparent. Loved seeing the status live.' },
  { vehicle: 'civic', category: 'Brake Repair', issues: ['Squealing when braking', 'Brake pedal feels soft'], daysAgo: 71, status: 'closed', mechanics: ['luis'], lines: [L('Replace front pads & bleed brakes', 2), P('BRK-PAD-FR'), P('BRK-FLD-D4')], payment: 'paid', paymentMethod: 'cash', rating: 4, comment: 'Good job, took a bit longer than promised.' },
  { vehicle: 'hilux', category: 'Periodic Maintenance', issues: ['140k km service'], daysAgo: 58, status: 'closed', mechanics: ['imran', 'luis'], lines: [L('Periodic maintenance — 140k schedule', 3), P('OIL-5W30-4L', 2), P('FLT-OIL-T01'), P('FLT-AIR-UNI'), P('IGN-PLG-IR', 4), P('ENG-SRP-BLT')], payment: 'paid', paymentMethod: 'bank_transfer', advance: 10000, rating: 5, comment: 'Thorough inspection report with photos. Recommended.' },
  { vehicle: 'tucson', category: 'Battery & Electrical', issues: ['Car not starting on cold mornings'], daysAgo: 45, status: 'closed', mechanics: ['ken'], lines: [L('Battery & charging-system test, replace battery', 1)], payment: 'paid', paymentMethod: 'card', rating: 5 },
  { vehicle: 'sportage', category: 'AC Service', issues: ['AC blowing warm air'], daysAgo: 33, status: 'closed', mechanics: ['ken'], lines: [L('AC leak test & recharge', 1.5), P('AC-R134A-500'), P('FLT-CAB-UNI')], payment: 'paid', paymentMethod: 'card', rating: 3, comment: 'AC is cold now, but pickup took a while at the counter.' },
  { vehicle: 'ranger', category: 'Engine Diagnostics', issues: ['Check-engine light on', 'Rough idle'], daysAgo: 21, status: 'closed', mechanics: ['imran'], lines: [L('OBD-II diagnostics & road test', 1.5), L('Replace spark plugs', 1), P('IGN-PLG-IR', 4)], payment: 'paid', paymentMethod: 'cash', rating: 4 },
  { vehicle: 'swift', category: 'Tyres & Wheel Alignment', issues: ['Car pulls to the left'], daysAgo: 12, status: 'closed', mechanics: ['luis'], lines: [L('Four-wheel alignment', 1, 2000), P('WPR-SET-24')], payment: 'partial', paymentMethod: 'cash', rating: 5, comment: 'Drives straight again. Friendly staff.' },
  { vehicle: 'civic', category: 'Oil & Filter Change', issues: ['Oil change due'], daysAgo: 6, status: 'closed', mechanics: ['imran'], lines: [L('Oil & filter change labour', 0.75), P('OIL-5W30-4L'), P('FLT-OIL-H02')], payment: 'unpaid' },

  // ---------- Live workshop floor: one job per stage ----------
  { vehicle: 'ranger', category: 'Engine Diagnostics', issues: ['Knocking noise from engine at idle', 'Loss of power uphill'], daysAgo: 0, status: 'received', mechanics: ['imran'], priority: 'high' },
  { vehicle: 'tucson', category: 'AC Service', issues: ['AC not cooling', 'Musty smell from vents'], daysAgo: 1, status: 'diagnosed', mechanics: ['ken'], lines: [L('AC leak test & recharge', 1.5), P('AC-R134A-500'), P('FLT-CAB-UNI')], note: 'Low refrigerant pressure; no visible leak at condenser. Cabin filter heavily clogged.' },
  { vehicle: 'corolla', category: 'Brake Repair', issues: ['Grinding noise from front wheels when braking'], daysAgo: 1, status: 'estimate_sent', mechanics: ['luis'], lines: [L('Replace front pads & rotors', 2.5), P('BRK-PAD-FR'), P('BRK-ROT-FR', 2), P('BRK-FLD-D4')], advance: 5000, note: 'Front rotors scored below minimum thickness — replacement required.' },
  { vehicle: 'civic', category: 'Periodic Maintenance', issues: ['40k km scheduled service'], daysAgo: 2, status: 'approved', mechanics: ['luis'], lines: [L('Periodic maintenance — 40k schedule', 2.5), P('OIL-5W30-4L'), P('FLT-OIL-H02'), P('FLT-AIR-UNI'), P('FLT-CAB-UNI')] },
  { vehicle: 'sportage', category: 'Suspension & Steering', issues: ['Clunking over bumps', 'Steering wheel off-centre'], daysAgo: 3, status: 'in_repair', mechanics: ['luis', 'imran'], lines: [L('Replace front shock absorbers', 2.5), L('Wheel alignment', 1, 2000), P('SUS-SHK-FR', 2)], addon: [L('Replace worn serpentine belt', 0.5), P('ENG-SRP-BLT')], priority: 'high', note: 'Found cracked serpentine belt during repair — add-on estimate sent to customer.' },
  { vehicle: 'swift', category: 'Battery & Electrical', issues: ['Battery warning light', 'Slow cranking'], daysAgo: 2, status: 'quality_check', mechanics: ['ken'], lines: [L('Battery replacement & charging-system test', 1), P('ELC-BAT-60')] },
  { vehicle: 'hilux', category: 'Brake Repair', issues: ['Handbrake not holding on slopes'], daysAgo: 4, status: 'ready_for_pickup', mechanics: ['luis'], lines: [L('Adjust handbrake, replace rear shoes', 1.5), P('BRK-SHO-RR')], advance: 3000 },
];

const ESTIMATE_INDEX = JOB_FLOW.indexOf('estimate_sent');
const APPROVED_INDEX = JOB_FLOW.indexOf('approved');
const IN_REPAIR_INDEX = JOB_FLOW.indexOf('in_repair');
const QC_INDEX = JOB_FLOW.indexOf('quality_check');
const READY_INDEX = JOB_FLOW.indexOf('ready_for_pickup');

export interface SeedResult {
  shopId: Types.ObjectId;
  created: Record<string, number>;
  skippedOperational: boolean;
}

/**
 * Idempotent seed: reference data (shop, categories, users, vehicles, parts)
 * is upserted by natural key; operational data (jobs, appointments, invoices…)
 * is only generated when the shop has no job cards yet. Pass reset=true to
 * wipe the shop's data first.
 */
export async function seedDatabase({ reset = false }: { reset?: boolean } = {}): Promise<SeedResult> {
  const created: Record<string, number> = {};
  const bump = (k: string, n = 1) => (created[k] = (created[k] ?? 0) + n);

  const shop = await Shop.findOneAndUpdate(
    { slug: SEED_SHOP_SLUG },
    {
      $setOnInsert: {
        name: 'Lahore Auto Works',
        slug: SEED_SHOP_SLUG,
        tagline: 'Honest repairs. Live updates. No surprises on the bill.',
        address: '214 Main Boulevard, Gulberg III, Lahore',
        phone: '+92 42 35752000',
        email: 'service@lahore-auto.example',
        currency: 'PKR',
        taxRate: 16,
        dailyCapacity: 8,
        slotCapacity: 2,
        slots: ['09:00', '11:00', '13:00', '15:00'],
        workingDays: [1, 2, 3, 4, 5, 6],
        openingHours: 'Mon–Sat, 9:00 AM–6:00 PM',
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  const shopId = shop._id;

  if (reset) {
    const filter = { shopId };
    await Promise.all([
      User.deleteMany(filter),
      Vehicle.deleteMany(filter),
      Appointment.deleteMany(filter),
      SlotCounter.deleteMany(filter),
      Counter.deleteMany(filter),
      JobCard.deleteMany(filter),
      // Audit log is immutable through the model; a full reset bypasses it deliberately.
      StatusLog.collection.deleteMany(filter),
      Estimate.deleteMany(filter),
      InventoryPart.deleteMany(filter),
      StockMovement.deleteMany(filter),
      Invoice.deleteMany(filter),
      Notification.deleteMany(filter),
      Feedback.deleteMany(filter),
      ServiceCategory.deleteMany(filter),
    ]);
  }

  // ---------- Reference data ----------
  const categories = new Map<string, { _id: Types.ObjectId; name: string }>();
  for (const c of CATEGORIES) {
    const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const res = await ServiceCategory.findOneAndUpdate(
      { shopId, slug },
      { $setOnInsert: { ...c, shopId, slug } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (!res.lastErrorObject?.updatedExisting) bump('serviceCategories');
    categories.set(c.name, { _id: res.value!._id, name: c.name });
  }

  const passwordHash = await bcrypt.hash(env.SEED_PASSWORD, env.BCRYPT_SALT_ROUNDS);
  const users = new Map<string, { _id: Types.ObjectId; name: string; role: Role }>();
  for (const u of USERS) {
    const res = await User.findOneAndUpdate(
      { email: u.email },
      { $setOnInsert: { shopId, name: u.name, email: u.email, phone: u.phone, role: u.role, passwordHash, specialization: u.specialization ?? '' } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (!res.lastErrorObject?.updatedExisting) bump('users');
    users.set(u.key, { _id: res.value!._id, name: u.name, role: u.role });
  }
  const admin = users.get('admin')!;

  const vehicles = new Map<string, { _id: Types.ObjectId; owner: Types.ObjectId; mileage: number }>();
  for (const v of VEHICLES) {
    const owner = users.get(v.owner)!._id;
    const { key: _key, owner: _owner, ...data } = v;
    const res = await Vehicle.findOneAndUpdate(
      { shopId, plateNormalized: normalizePlate(v.plateNumber) },
      { $setOnInsert: { ...data, shopId, ownerId: owner, plateNormalized: normalizePlate(v.plateNumber) } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (!res.lastErrorObject?.updatedExisting) bump('vehicles');
    vehicles.set(v.key, { _id: res.value!._id, owner, mileage: v.mileage });
  }

  const parts = new Map<string, { _id: Types.ObjectId; name: string; unitPrice: number; sku: string }>();
  for (const p of PARTS) {
    const res = await InventoryPart.findOneAndUpdate(
      { shopId, sku: p.sku },
      { $setOnInsert: { ...p, shopId, lastRestockedAt: addDays(new Date(), -20) } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: true },
    );
    if (!res.lastErrorObject?.updatedExisting) bump('inventoryParts');
    parts.set(p.sku, { _id: res.value!._id, name: p.name, unitPrice: p.unitPrice, sku: p.sku });
  }

  // ---------- Operational data (only once) ----------
  if (await JobCard.exists({ shopId })) {
    return { shopId, created, skippedOperational: true };
  }

  const now = new Date();
  const actorFor = (status: JobStatus, mechanics: string[], customerKey: string) => {
    if (['diagnosed', 'in_repair', 'quality_check', 'ready_for_pickup'].includes(status)) return users.get(mechanics[0] ?? 'imran')!;
    if (status === 'approved') return users.get(customerKey)!;
    return admin;
  };

  let roSeq = 0;
  let invSeq = 0;
  for (const spec of JOBS) {
    const vehicleKey = spec.vehicle;
    const vSpec = VEHICLES.find((v) => v.key === vehicleKey)!;
    const vehicle = vehicles.get(vehicleKey)!;
    const category = categories.get(spec.category)!;
    const mechanicIds = spec.mechanics.map((m) => users.get(m)!._id);
    const targetIndex = spec.status === 'cancelled' ? 0 : JOB_FLOW.indexOf(spec.status);
    const intakeDate = new Date(now.getTime() - spec.daysAgo * 86_400_000 - 6 * 3_600_000);
    const stepMs = spec.status === 'closed' ? 7 * 3_600_000 : Math.max(1, (spec.daysAgo * 86_400_000) / Math.max(1, targetIndex + 1)) * 0.8;
    const stepTime = (i: number) => new Date(Math.min(now.getTime() - 60_000, intakeDate.getTime() + i * stepMs));

    roSeq += 1;
    const odometer = vehicle.mileage - spec.daysAgo * 40;
    const job = await JobCard.create({
      shopId,
      roNumber: `RO-${String(roSeq).padStart(6, '0')}`,
      vehicleId: vehicle._id,
      customerId: vehicle.owner,
      serviceCategoryId: category._id,
      serviceCategoryName: category.name,
      reportedIssues: spec.issues,
      odometer,
      intakeDate,
      priority: spec.priority ?? 'normal',
      status: spec.status,
      statusChangedAt: stepTime(targetIndex),
      assignedMechanicIds: mechanicIds,
      advanceAmount: spec.advance ?? 0,
      advanceMethod: spec.advance ? 'cash' : null,
      createdBy: admin._id,
      dviChecklist:
        targetIndex >= 1
          ? DEFAULT_DVI_ITEMS.map((d, i) => ({ ...d, result: i % 7 === 2 ? 'attention' : i % 11 === 5 ? 'fail' : 'pass', note: i % 7 === 2 ? 'Monitor at next service' : '' }))
          : DEFAULT_DVI_ITEMS.map((d) => ({ ...d })),
      dviUpdatedAt: targetIndex >= 1 ? stepTime(1) : undefined,
      dviUpdatedBy: targetIndex >= 1 ? mechanicIds[0] : undefined,
      notes: spec.note
        ? [{ authorId: mechanicIds[0], authorName: users.get(spec.mechanics[0]!)!.name, authorRole: 'mechanic', body: spec.note, internal: true }]
        : [],
      completedByIds: targetIndex >= READY_INDEX ? mechanicIds : [],
      completedAt: targetIndex >= READY_INDEX ? stepTime(READY_INDEX) : undefined,
      closedAt: spec.status === 'closed' ? stepTime(JOB_FLOW.indexOf('closed')) : undefined,
      closedBy: spec.status === 'closed' ? admin._id : undefined,
    });
    bump('jobCards');

    // Audit trail (FR-4.3)
    const logs = [];
    for (let i = 0; i <= targetIndex; i++) {
      const to = JOB_FLOW[i]!;
      const actor = actorFor(to, spec.mechanics, vSpec.owner);
      logs.push({
        shopId,
        jobCardId: job._id,
        fromStatus: i === 0 ? null : JOB_FLOW[i - 1]!,
        toStatus: to,
        changedBy: actor._id,
        changedByName: actor.name,
        changedByRole: actor.role,
        note: i === 0 ? 'Vehicle checked in at front desk' : to === 'approved' ? 'Estimate approved by customer' : '',
        timestamp: stepTime(i),
      });
    }
    await StatusLog.insertMany(logs);
    bump('statusLogs', logs.length);

    // Estimates (FR-6.x)
    const buildLines = (specs: LineSpec[], usedFraction: number) =>
      specs.map((l, idx) => {
        if (l.type === 'labor') return { type: 'labor' as const, description: l.description, qty: l.qty, unitPrice: l.unitPrice, total: round2(l.qty * l.unitPrice) };
        const part = parts.get(l.sku)!;
        const partIdx = specs.slice(0, idx).filter((x) => x.type === 'part').length;
        const partCount = specs.filter((x) => x.type === 'part').length;
        const used = partIdx < Math.round(partCount * usedFraction);
        return {
          type: 'part' as const,
          description: part.name,
          partId: part._id,
          sku: part.sku,
          qty: l.qty,
          unitPrice: part.unitPrice,
          total: round2(l.qty * part.unitPrice),
          used,
          usedAt: used ? stepTime(IN_REPAIR_INDEX) : undefined,
          usedBy: used ? mechanicIds[0] : undefined,
        };
      });

    const approvedLines: ReturnType<typeof buildLines> = [];
    if (spec.lines && targetIndex >= 1) {
      const usedFraction = targetIndex >= QC_INDEX ? 1 : targetIndex === IN_REPAIR_INDEX ? 0.5 : 0;
      const lines = buildLines(spec.lines, usedFraction);
      const totals = computeTotals(lines, shop.taxRate);
      const status = targetIndex >= APPROVED_INDEX ? 'approved' : targetIndex === ESTIMATE_INDEX ? 'sent' : 'draft';
      const est = await Estimate.create({
        shopId,
        jobCardId: job._id,
        kind: 'primary',
        status,
        lineItems: lines,
        subtotalLabor: totals.subtotalLabor,
        subtotalParts: totals.subtotalParts,
        taxRate: shop.taxRate,
        tax: totals.tax,
        total: totals.total,
        createdBy: mechanicIds[0] ?? admin._id,
        sentAt: targetIndex >= ESTIMATE_INDEX ? stepTime(ESTIMATE_INDEX) : undefined,
        sentBy: targetIndex >= ESTIMATE_INDEX ? admin._id : undefined,
        decidedAt: targetIndex >= APPROVED_INDEX ? stepTime(APPROVED_INDEX) : undefined,
        decidedBy: targetIndex >= APPROVED_INDEX ? vehicle.owner : undefined,
      });
      bump('estimates');
      if (status === 'approved') approvedLines.push(...lines);

      for (const line of lines) {
        if (line.type === 'part' && line.used) {
          await StockMovement.create({
            shopId,
            partId: line.partId,
            type: 'consume',
            qty: -line.qty,
            balanceAfter: 0,
            unitPrice: line.unitPrice,
            jobCardId: job._id,
            estimateId: est._id,
            by: mechanicIds[0] ?? admin._id,
            note: `Used on ${job.roNumber}`,
          }).then((m) => StockMovement.updateOne({ _id: m._id }, { $set: { createdAt: line.usedAt } }, { timestamps: false }));
          bump('stockMovements');
        }
      }
    }

    if (spec.addon && targetIndex >= IN_REPAIR_INDEX) {
      const lines = buildLines(spec.addon, 0);
      const totals = computeTotals(lines, shop.taxRate);
      await Estimate.create({
        shopId,
        jobCardId: job._id,
        kind: 'addon',
        status: 'sent',
        lineItems: lines,
        subtotalLabor: totals.subtotalLabor,
        subtotalParts: totals.subtotalParts,
        taxRate: shop.taxRate,
        tax: totals.tax,
        total: totals.total,
        notes: 'Additional issue found during repair.',
        createdBy: mechanicIds[0] ?? admin._id,
        sentAt: new Date(now.getTime() - 2 * 3_600_000),
        sentBy: admin._id,
      });
      bump('estimates');
    }

    // Invoice (FR-9.x)
    if (spec.status === 'closed') {
      invSeq += 1;
      const totals = computeTotals(approvedLines, shop.taxRate);
      const advance = Math.min(spec.advance ?? 0, totals.total);
      const amountDue = round2(totals.total - advance);
      const issuedAt = stepTime(JOB_FLOW.indexOf('closed'));
      const paid = spec.payment === 'paid' ? amountDue : spec.payment === 'partial' ? round2(amountDue / 2) : 0;
      const invoice = await Invoice.create({
        shopId,
        invoiceNumber: `INV-${issuedAt.getFullYear()}-${String(invSeq).padStart(6, '0')}`,
        jobCardId: job._id,
        customerId: vehicle.owner,
        vehicleId: vehicle._id,
        currency: shop.currency,
        lineItems: approvedLines.map((l) => ({ type: l.type, description: l.description, sku: 'sku' in l ? l.sku : '', qty: l.qty, unitPrice: l.unitPrice, total: l.total })),
        ...totals,
        taxRate: shop.taxRate,
        advanceDeducted: advance,
        amountDue,
        amountPaid: paid,
        balance: round2(amountDue - paid),
        paymentStatus: paid >= amountDue ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid',
        paymentMethod: paid > 0 ? spec.paymentMethod ?? 'cash' : null,
        payments: paid > 0 ? [{ amount: paid, method: spec.paymentMethod ?? 'cash', paidAt: issuedAt, recordedBy: admin._id }] : [],
        issuedAt,
        paidAt: paid >= amountDue ? issuedAt : undefined,
      });
      await JobCard.updateOne({ _id: job._id }, { $set: { invoiceId: invoice._id } });
      await Invoice.updateOne({ _id: invoice._id }, { $set: { pdfUrl: `/api/invoices/${invoice._id}/pdf` } });
      bump('invoices');

      if (spec.rating) {
        await Feedback.create({ shopId, jobCardId: job._id, customerId: vehicle.owner, mechanicIds, rating: spec.rating, comment: spec.comment ?? '' });
        bump('feedback');
      }
    }
  }
  await Counter.updateOne({ shopId, name: 'jobCard' }, { $set: { seq: roSeq } }, { upsert: true });
  await Counter.updateOne({ shopId, name: `invoice-${now.getFullYear()}` }, { $set: { seq: invSeq } }, { upsert: true });

  // ---------- Appointments (FR-3.x) ----------
  const nextWorkingDay = (offset: number) => {
    let d = addDays(now, offset);
    while (!shop.workingDays.includes(d.getDay())) d = addDays(d, 1);
    return toDateKey(d);
  };
  const appts = [
    { customer: 'ayesha', vehicle: 'swift', category: 'Periodic Maintenance', dateKey: nextWorkingDay(3), slot: '09:00', status: 'pending', notes: 'Please also check the rear wiper.' },
    { customer: 'priya', vehicle: 'tucson', category: 'Tyres & Wheel Alignment', dateKey: nextWorkingDay(2), slot: '11:00', status: 'pending', notes: '' },
    { customer: 'michael', vehicle: 'civic', category: 'Engine Diagnostics', dateKey: nextWorkingDay(5), slot: '13:00', status: 'confirmed', notes: 'Intermittent misfire on cold start.' },
    { customer: 'fatima', vehicle: 'sportage', category: 'Oil & Filter Change', dateKey: nextWorkingDay(4), slot: '15:00', status: 'rejected', notes: '', adminNote: 'Bays fully booked for that day — please pick another date.' },
  ] as const;
  for (const a of appts) {
    const customer = users.get(a.customer)!;
    const vehicle = vehicles.get(a.vehicle)!;
    const category = categories.get(a.category)!;
    await Appointment.create({
      shopId,
      customerId: customer._id,
      vehicleId: vehicle._id,
      serviceCategoryId: category._id,
      serviceCategoryName: category.name,
      dateKey: a.dateKey,
      slot: a.slot,
      scheduledAt: fromDateKeyAndSlot(a.dateKey, a.slot),
      notes: a.notes,
      status: a.status,
      adminNote: 'adminNote' in a ? a.adminNote : '',
      decidedBy: a.status === 'pending' ? undefined : admin._id,
      decidedAt: a.status === 'pending' ? undefined : now,
      history: [
        { action: 'requested', by: customer._id, at: addDays(now, -1) },
        ...(a.status === 'pending' ? [] : [{ action: a.status, by: admin._id, at: now }]),
      ],
    });
    if (a.status === 'pending' || a.status === 'confirmed') {
      for (const slot of [a.slot, '*']) {
        await SlotCounter.updateOne({ shopId, dateKey: a.dateKey, slot }, { $inc: { count: 1 } }, { upsert: true });
      }
    }
    bump('appointments');
  }

  // ---------- Notifications (FR-10.3) ----------
  const corollaJob = await JobCard.findOne({ shopId, vehicleId: vehicles.get('corolla')!._id, status: 'estimate_sent' });
  const sportageJob = await JobCard.findOne({ shopId, vehicleId: vehicles.get('sportage')!._id, status: 'in_repair' });
  const lowParts = await InventoryPart.find({ shopId, $expr: { $lte: ['$stockQty', '$reorderThreshold'] } }).limit(3);
  await Notification.insertMany([
    ...(corollaJob
      ? [{ shopId, userId: users.get('ayesha')!._id, type: 'estimate_ready', title: `Estimate ready for ${corollaJob.roNumber}`, message: 'Your brake repair estimate is waiting for your approval.', link: `/app/jobs/${corollaJob._id}` }]
      : []),
    ...(sportageJob
      ? [{ shopId, userId: users.get('fatima')!._id, type: 'estimate_ready', title: `Add-on estimate for ${sportageJob.roNumber}`, message: 'Our technician found an additional issue. Please review the add-on estimate.', link: `/app/jobs/${sportageJob._id}` }]
      : []),
    ...lowParts.map((p) => ({ shopId, userId: admin._id, type: 'low_stock', title: `Low stock: ${p.name}`, message: `${p.stockQty} left (reorder at ${p.reorderThreshold}).`, link: '/app/inventory?lowStock=true' })),
    { shopId, userId: admin._id, type: 'appointment_requested', title: 'New appointment request', message: 'Ayesha Khan requested Periodic Maintenance for GLM-118.', link: '/app/appointments' },
  ]);
  bump('notifications', 3 + lowParts.length);

  return { shopId, created, skippedOperational: false };
}
