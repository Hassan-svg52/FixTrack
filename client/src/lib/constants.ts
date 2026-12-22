import type { AppointmentStatus, DviResult, JobStatus, PaymentMethod, PaymentSource, PaymentStatus, Priority } from './types';

export const JOB_FLOW: JobStatus[] = ['received', 'diagnosed', 'estimate_sent', 'approved', 'in_repair', 'quality_check', 'ready_for_pickup', 'closed'];

export const STATUS_LABEL: Record<JobStatus, string> = {
  received: 'Received',
  diagnosed: 'Diagnosed',
  estimate_sent: 'Estimate Sent',
  approved: 'Approved',
  in_repair: 'In Repair',
  quality_check: 'Quality Check',
  ready_for_pickup: 'Ready for Pickup',
  closed: 'Delivered',
  cancelled: 'Cancelled',
};

/** Plain-language explanation shown to customers under each stage. */
export const STATUS_HINT: Record<JobStatus, string> = {
  received: 'Your vehicle is checked in and queued for inspection.',
  diagnosed: 'A technician has inspected the vehicle and is preparing an estimate.',
  estimate_sent: 'Your estimate is ready — please review and approve it.',
  approved: 'Estimate approved. Work is scheduled to start.',
  in_repair: 'Our technicians are working on your vehicle.',
  quality_check: 'Work complete — final quality inspection and road test.',
  ready_for_pickup: 'All done. Your vehicle is ready to collect.',
  closed: 'Vehicle delivered. Thank you for choosing us.',
  cancelled: 'This job was cancelled.',
};

/** Status → tone. Tones are paired with a label (and, in the stepper, an icon) — never colour alone. */
export const STATUS_TONE: Record<JobStatus, Tone> = {
  received: 'neutral',
  diagnosed: 'info',
  estimate_sent: 'warning',
  approved: 'info',
  in_repair: 'active',
  quality_check: 'active',
  ready_for_pickup: 'success',
  closed: 'muted',
  cancelled: 'danger',
};

export type Tone = 'neutral' | 'info' | 'warning' | 'active' | 'success' | 'muted' | 'danger';

export const PRIORITY_LABEL: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
export const PRIORITY_TONE: Record<Priority, Tone> = { low: 'muted', normal: 'neutral', high: 'warning', urgent: 'danger' };

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = { unpaid: 'Unpaid', partially_paid: 'Partially paid', paid: 'Paid' };
export const PAYMENT_STATUS_TONE: Record<PaymentStatus, Tone> = { unpaid: 'danger', partially_paid: 'warning', paid: 'success' };
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Cash', card: 'Card', bank_transfer: 'Bank transfer' };
export const PAYMENT_SOURCE_LABEL: Record<PaymentSource, string> = { counter: 'At the counter', stripe: 'Online · Stripe', demo: 'Online · demo' };

export const APPOINTMENT_STATUS_LABEL: Record<AppointmentStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  rejected: 'Declined',
  cancelled: 'Cancelled',
  converted: 'Checked in',
};
export const APPOINTMENT_TONE: Record<AppointmentStatus, Tone> = {
  pending: 'warning',
  confirmed: 'info',
  rejected: 'danger',
  cancelled: 'muted',
  converted: 'success',
};

export const DVI_LABEL: Record<DviResult, string> = { unchecked: 'Not checked', pass: 'Pass', attention: 'Attention', fail: 'Fail' };
export const DVI_TONE: Record<DviResult, Tone> = { unchecked: 'muted', pass: 'success', attention: 'warning', fail: 'danger' };

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const FUEL_TYPES = ['petrol', 'diesel', 'hybrid', 'electric', 'cng', 'other'] as const;
