import { z } from 'zod';
import { APPOINTMENT_STATUSES } from '../utils/constants.js';
import { dateKey, objectId, pagination, text } from './common.js';

const slot = z.string({ error: 'Choose a time slot' }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time slot');

export const bookAppointmentSchema = z.object({
  vehicleId: objectId('vehicle').describe('vehicle'),
  serviceCategoryId: objectId('service'),
  dateKey,
  slot,
  notes: text(500).default(''),
});

export const availabilityQuery = z.object({ date: dateKey });

export const listAppointmentsQuery = pagination.extend({
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  from: dateKey.optional(),
  to: dateKey.optional(),
});

export const decisionSchema = z.object({ adminNote: text(300).default('') });
export const rejectSchema = z.object({
  adminNote: text(300).pipe(z.string().min(3, 'Tell the customer why the request was declined')),
});
export const rescheduleSchema = z.object({ dateKey, slot, adminNote: text(300).default('') });
