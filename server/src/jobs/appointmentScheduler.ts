import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { convertDueAppointments } from '../services/appointment.service.js';

let timer: NodeJS.Timeout | null = null;
let running = false;

async function tick() {
  if (running) return; // never overlap runs
  running = true;
  try {
    await convertDueAppointments();
  } catch (err) {
    logger.error({ err }, 'Appointment scheduler run failed');
  } finally {
    running = false;
  }
}

/** FR-3.4 — confirmed appointments become job cards automatically on their scheduled date. */
export function startAppointmentScheduler() {
  if (timer) return;
  void tick();
  timer = setInterval(() => void tick(), env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000);
  timer.unref();
  logger.info({ everySeconds: env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS }, 'Appointment auto-conversion scheduler started');
}

export function stopAppointmentScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
