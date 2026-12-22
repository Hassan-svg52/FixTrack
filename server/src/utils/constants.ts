export const ROLES = ['customer', 'mechanic', 'admin'] as const;
export type Role = (typeof ROLES)[number];

/** FR-4.2 — the fixed, ordered job-card lifecycle. */
export const JOB_FLOW = [
  'received',
  'diagnosed',
  'estimate_sent',
  'approved',
  'in_repair',
  'quality_check',
  'ready_for_pickup',
  'closed',
] as const;

export const JOB_STATUSES = [...JOB_FLOW, 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const OPEN_JOB_STATUSES: JobStatus[] = JOB_FLOW.filter((s) => s !== 'closed');

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  received: 'Received',
  diagnosed: 'Diagnosed',
  estimate_sent: 'Estimate Sent',
  approved: 'Approved',
  in_repair: 'In Repair',
  quality_check: 'Quality Check',
  ready_for_pickup: 'Ready for Pickup',
  closed: 'Delivered / Closed',
  cancelled: 'Cancelled',
};

/**
 * FR-4.4 — the only legal transitions. Forward moves are exactly one step;
 * the single backward edge is a failed quality check returning to repair.
 * Cancellation is only possible before repair work starts.
 */
export const JOB_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  received: ['diagnosed', 'cancelled'],
  diagnosed: ['estimate_sent', 'cancelled'],
  estimate_sent: ['approved', 'cancelled'],
  approved: ['in_repair', 'cancelled'],
  in_repair: ['quality_check'],
  quality_check: ['ready_for_pickup', 'in_repair'],
  ready_for_pickup: ['closed'],
  closed: [],
  cancelled: [],
};

/** Transitions a (assigned) mechanic may perform; admins may perform any legal transition. */
export const MECHANIC_TRANSITIONS: Partial<Record<JobStatus, JobStatus[]>> = {
  received: ['diagnosed'],
  approved: ['in_repair'],
  in_repair: ['quality_check'],
  quality_check: ['ready_for_pickup', 'in_repair'],
};

export const ESTIMATE_STATUSES = ['draft', 'sent', 'approved', 'rejected'] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];
export const ESTIMATE_KINDS = ['primary', 'addon'] as const;
export const LINE_ITEM_TYPES = ['labor', 'part'] as const;

export const APPOINTMENT_STATUSES = ['pending', 'confirmed', 'rejected', 'cancelled', 'converted'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'partially_paid', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_METHODS = ['cash', 'card', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Where a payment came from: taken at the counter by the admin, or paid online by the customer. */
export const PAYMENT_SOURCES = ['counter', 'stripe', 'demo'] as const;
export type PaymentSource = (typeof PAYMENT_SOURCES)[number];

export const DVI_RESULTS = ['unchecked', 'pass', 'attention', 'fail'] as const;
export const JOB_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

export const DEFAULT_DVI_ITEMS: { category: string; item: string }[] = [
  { category: 'Brakes', item: 'Front brake pads' },
  { category: 'Brakes', item: 'Rear brake pads / shoes' },
  { category: 'Brakes', item: 'Brake fluid' },
  { category: 'Tyres', item: 'Tread depth' },
  { category: 'Tyres', item: 'Tyre pressure & condition' },
  { category: 'Fluids', item: 'Engine oil' },
  { category: 'Fluids', item: 'Coolant' },
  { category: 'Fluids', item: 'Transmission fluid' },
  { category: 'Electrical', item: 'Battery health' },
  { category: 'Electrical', item: 'Lights & indicators' },
  { category: 'Suspension', item: 'Shocks & struts' },
  { category: 'Body', item: 'Wipers & windscreen' },
];

export const NOTIFICATION_TYPES = [
  'appointment_requested',
  'appointment_confirmed',
  'appointment_rescheduled',
  'appointment_rejected',
  'job_created',
  'job_status',
  'job_assigned',
  'estimate_ready',
  'estimate_approved',
  'estimate_rejected',
  'ready_for_pickup',
  'invoice_generated',
  'payment_recorded',
  'payment_received',
  'low_stock',
  'reorder_request',
  'feedback_received',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
