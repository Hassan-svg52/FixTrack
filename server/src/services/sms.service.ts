import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import type { DeliveryStatus } from './email.service.js';

export const smsEnabled = () => Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER);

/** FR-10.2 — optional SMS through Twilio's REST API (no SDK needed). */
export async function sendSms(to: string, body: string): Promise<DeliveryStatus> {
  if (!smsEnabled()) return 'skipped';
  const digits = to.replace(/[^\d+]/g, '');
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: digits, From: env.TWILIO_FROM_NUMBER, Body: body.slice(0, 320) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, 'SMS delivery failed');
      return 'failed';
    }
    return 'sent';
  } catch (err) {
    logger.warn({ err }, 'SMS delivery failed');
    return 'failed';
  }
}
