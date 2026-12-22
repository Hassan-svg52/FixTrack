export type Role = 'customer' | 'mechanic' | 'admin';

export type JobStatus =
  | 'received'
  | 'diagnosed'
  | 'estimate_sent'
  | 'approved'
  | 'in_repair'
  | 'quality_check'
  | 'ready_for_pickup'
  | 'closed'
  | 'cancelled';

export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export type PaymentStatus = 'unpaid' | 'partially_paid' | 'paid';
export type PaymentMethod = 'cash' | 'card' | 'bank_transfer';
export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'rejected';
export type AppointmentStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled' | 'converted';
export type DviResult = 'unchecked' | 'pass' | 'attention' | 'fail';

export interface User {
  _id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  shopId: string;
  address?: string;
  specialization?: string;
  createdAt?: string;
  isActive?: boolean;
}

export interface Session {
  token: string;
  expiresAt: string;
  user: User;
}

export interface PersonLite {
  _id: string;
  name: string;
  phone?: string;
  email?: string;
}

export interface VehicleLite {
  _id: string;
  plateNumber: string;
  make: string;
  model: string;
  year: number;
  color?: string;
}

export interface Vehicle extends VehicleLite {
  ownerId: string | PersonLite;
  mileage: number;
  mileageUpdatedAt?: string;
  vin?: string;
  fuelType: string;
  isActive: boolean;
  createdAt: string;
  activeJob?: { _id: string; status: JobStatus; roNumber: string } | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface DviItem {
  _id?: string;
  category: string;
  item: string;
  result: DviResult;
  note: string;
}

export interface JobNote {
  _id: string;
  authorName: string;
  authorRole: Role;
  body: string;
  internal: boolean;
  createdAt: string;
}

export interface JobPhoto {
  _id: string;
  url: string;
  caption: string;
  uploadedBy: string;
  uploadedByName: string;
  createdAt: string;
}

export interface JobListItem {
  _id: string;
  roNumber: string;
  status: JobStatus;
  priority: Priority;
  intakeDate: string;
  statusChangedAt: string;
  serviceCategoryName: string;
  reportedIssues: string[];
  odometer: number;
  vehicleId: VehicleLite;
  customerId: PersonLite;
  assignedMechanicIds: PersonLite[];
  promisedAt?: string;
}

export interface Job extends Omit<JobListItem, 'vehicleId' | 'assignedMechanicIds'> {
  vehicleId: VehicleLite & { mileage: number; vin?: string; fuelType: string };
  assignedMechanicIds: (PersonLite & { specialization?: string })[];
  completedByIds: PersonLite[];
  dviChecklist: DviItem[];
  dviUpdatedAt?: string;
  notes: JobNote[];
  photos: JobPhoto[];
  advanceAmount: number;
  advanceMethod: PaymentMethod | null;
  closedAt?: string;
  completedAt?: string;
  cancelledReason?: string;
  invoiceId?: string;
  appointmentId?: string;
}

export interface StatusLog {
  _id: string;
  fromStatus: JobStatus | null;
  toStatus: JobStatus;
  changedByName: string;
  changedByRole: Role;
  note: string;
  timestamp: string;
}

export interface LineItem {
  _id: string;
  type: 'labor' | 'part';
  description: string;
  partId?: string;
  sku?: string;
  qty: number;
  unitPrice: number;
  total: number;
  used?: boolean;
  usedAt?: string;
  stockQty?: number;
}

export interface Estimate {
  _id: string;
  jobCardId: string;
  kind: 'primary' | 'addon';
  revision: number;
  status: EstimateStatus;
  lineItems: LineItem[];
  subtotalLabor: number;
  subtotalParts: number;
  taxRate: number;
  tax: number;
  total: number;
  notes: string;
  customerNote: string;
  sentAt?: string;
  decidedAt?: string;
  createdAt: string;
  revisions: { revision: number; total: number; status: string; customerNote: string; decidedAt?: string }[];
}

export type PaymentSource = 'counter' | 'stripe' | 'demo';

export interface Payment {
  _id: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  /** counter = taken by the admin; stripe/demo = paid online by the customer. */
  source?: PaymentSource;
  paidAt: string;
}

export interface PaymentConfig {
  provider: 'stripe' | 'demo' | 'disabled';
  publishableKey: string | null;
  testMode: boolean;
}

export interface CheckoutSession {
  provider: 'stripe' | 'demo';
  amount: number;
  currency: string;
  clientSecret: string | null;
  paymentIntentId: string | null;
}

export interface CheckoutResult {
  status: string;
  invoice: Invoice;
  reference?: string;
}

export interface Invoice {
  _id: string;
  invoiceNumber: string;
  jobCardId: string | { _id: string; roNumber: string };
  customerId: string | PersonLite;
  vehicleId: string | VehicleLite;
  currency: string;
  lineItems: { type: 'labor' | 'part'; description: string; sku: string; qty: number; unitPrice: number; total: number }[];
  subtotalLabor: number;
  subtotalParts: number;
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  advanceDeducted: number;
  amountDue: number;
  amountPaid: number;
  balance: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  payments: Payment[];
  issuedAt: string;
  paidAt?: string;
}

export interface Feedback {
  _id: string;
  rating: number;
  comment: string;
  createdAt: string;
  customerId?: PersonLite | string;
  jobCardId?: { _id: string; roNumber: string; serviceCategoryName?: string; vehicleId?: VehicleLite } | string;
  mechanicIds?: PersonLite[];
}

export interface JobDetail {
  job: Job;
  statusLog: StatusLog[];
  estimates: Estimate[];
  invoice: Invoice | null;
  feedback: Feedback | null;
  flow: JobStatus[];
  allowedTransitions: JobStatus[];
}

export interface Appointment {
  _id: string;
  customerId: PersonLite;
  vehicleId: VehicleLite;
  serviceCategoryName: string;
  dateKey: string;
  slot: string;
  scheduledAt: string;
  notes: string;
  status: AppointmentStatus;
  adminNote: string;
  jobCardId?: string;
  createdAt: string;
}

export interface Availability {
  dateKey: string;
  closed: boolean;
  dayRemaining: number;
  slots: { slot: string; remaining: number; available: boolean; past: boolean }[];
}

export interface ServiceCategory {
  _id: string;
  name: string;
  description: string;
  basePrice: number;
  estimatedHours: number;
  active?: boolean;
}

export interface Part {
  _id: string;
  name: string;
  sku: string;
  category: string;
  brand: string;
  unitPrice: number;
  costPrice?: number;
  stockQty: number;
  reorderThreshold: number;
  location: string;
  active: boolean;
  lastRestockedAt?: string;
  reorderRequests?: { _id: string; requestedByName: string; qty: number; note: string; resolved: boolean; createdAt: string; jobCardId?: { roNumber: string } | string }[];
}

export interface StockMovement {
  _id: string;
  type: 'consume' | 'restock' | 'adjust';
  qty: number;
  balanceAfter: number;
  note: string;
  createdAt: string;
  by?: { name: string };
  jobCardId?: { roNumber: string; _id: string };
}

export interface AppNotification {
  _id: string;
  type: string;
  title: string;
  message: string;
  link: string;
  read: boolean;
  createdAt: string;
}

export interface Mechanic extends User {
  isActive: boolean;
  openJobs: number;
  inRepair: number;
  completedLast30Days: number;
}

export interface ShopSettings {
  _id: string;
  name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  currency: string;
  taxRate: number;
  dailyCapacity: number;
  slotCapacity: number;
  slots: string[];
  workingDays: number[];
  openingHours: string;
}

export interface HistoryEntry {
  jobCardId: string;
  roNumber: string;
  status: JobStatus;
  serviceCategoryName: string;
  reportedIssues: string[];
  odometer: number;
  intakeDate: string;
  closedAt?: string | null;
  mechanics: string[];
  partsReplaced: { name: string; sku: string; qty: number }[];
  labor: { description: string; hours: number }[];
  total: number;
  invoiceNumber?: string;
  paymentStatus?: PaymentStatus;
}

export interface Dashboard {
  revenue: {
    total: number;
    labor: number;
    parts: number;
    tax: number;
    paidInvoices: number;
    averageInvoice: number;
    outstanding: number;
    unpaidInvoices: number;
    series: { period: string; revenue: number; invoices: number }[];
  };
  snapshot: {
    counts: Record<string, number>;
    open: number;
    awaitingApproval: number;
    inRepair: number;
    readyForPickup: number;
    closedToday: number;
    receivedToday: number;
    pendingAppointments: number;
  };
  topServices: { name: string; jobs: number }[];
  topParts: { _id: string; name: string; sku: string; qty: number; revenue: number; jobs: number; stockQty: number }[];
  turnaround: { averageHours: number; fastestHours: number; slowestHours: number; closedJobs: number; byService: { name: string; averageHours: number; jobs: number }[] };
  feedback: { average: number; count: number; distribution: { star: number; count: number }[]; recent: Feedback[] };
  lowStock: { count: number; outOfStock: number; items: { _id: string; name: string; sku: string; stockQty: number; reorderThreshold: number; openReorderRequests: number }[] };
  workload: Mechanic[];
}
