import * as apptService from '../services/appointment.service.js';
import { actorFrom } from '../services/jobcard.service.js';
import { handler } from '../utils/validate.js';
import {
  availabilityQuery,
  bookAppointmentSchema,
  decisionSchema,
  listAppointmentsQuery,
  rejectSchema,
  rescheduleSchema,
} from '../validators/appointment.validators.js';
import { idParams } from '../validators/common.js';

export const availability = handler({ query: availabilityQuery }, ({ user, query }) => apptService.availability(user.shopId, query.date));

export const book = handler({ body: bookAppointmentSchema }, async ({ user, body, res }) => {
  res.status(201);
  return { appointment: await apptService.book(user, body) };
});

export const list = handler({ query: listAppointmentsQuery }, ({ user, query }) => apptService.list(user, query));
export const get = handler({ params: idParams }, async ({ user, params }) => ({ appointment: await apptService.getOne(user, params.id) }));

export const confirm = handler({ params: idParams, body: decisionSchema }, async ({ user, params, body }) => ({
  appointment: await apptService.confirm(user, params.id, body.adminNote),
}));
export const reschedule = handler({ params: idParams, body: rescheduleSchema }, async ({ user, params, body }) => ({
  appointment: await apptService.reschedule(user, params.id, body),
}));
export const reject = handler({ params: idParams, body: rejectSchema }, async ({ user, params, body }) => ({
  appointment: await apptService.reject(user, params.id, body.adminNote),
}));
export const cancel = handler({ params: idParams }, async ({ user, params }) => ({ appointment: await apptService.cancel(user, params.id) }));

export const convert = handler({ params: idParams }, async ({ user, params, res }) => {
  res.status(201);
  return { job: await apptService.convertToJobCard(actorFrom(user), params.id) };
});
