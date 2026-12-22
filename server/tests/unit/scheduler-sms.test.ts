import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../src/config/env.js';

const convertDueAppointments = vi.hoisted(() => vi.fn<() => Promise<number>>());
vi.mock('../../src/services/appointment.service.js', () => ({ convertDueAppointments }));

const { startAppointmentScheduler, stopAppointmentScheduler } = await import('../../src/jobs/appointmentScheduler.js');
const { sendSms, smsEnabled } = await import('../../src/services/sms.service.js');

describe('appointment auto-conversion scheduler (FR-3.4)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    convertDueAppointments.mockReset().mockResolvedValue(0);
  });
  afterEach(() => {
    stopAppointmentScheduler();
    vi.useRealTimers();
  });

  it('runs once at start-up, then on every interval', async () => {
    startAppointmentScheduler();
    expect(convertDueAppointments).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000 * 2);
    expect(convertDueAppointments).toHaveBeenCalledTimes(3);
  });

  it('is idempotent: starting twice does not create a second timer', async () => {
    startAppointmentScheduler();
    startAppointmentScheduler();
    await vi.advanceTimersByTimeAsync(env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000);
    expect(convertDueAppointments).toHaveBeenCalledTimes(2);
  });

  it('never overlaps a slow run with the next tick', async () => {
    let finish!: () => void;
    convertDueAppointments.mockImplementationOnce(() => new Promise<number>((r) => (finish = () => r(1))));
    startAppointmentScheduler();
    await vi.advanceTimersByTimeAsync(env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000 * 3);
    expect(convertDueAppointments).toHaveBeenCalledTimes(1); // still busy, ticks skipped
    finish();
    await vi.advanceTimersByTimeAsync(env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000);
    expect(convertDueAppointments).toHaveBeenCalledTimes(2);
  });

  it('keeps running after a failed run', async () => {
    convertDueAppointments.mockRejectedValueOnce(new Error('db down'));
    startAppointmentScheduler();
    await vi.advanceTimersByTimeAsync(env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000);
    expect(convertDueAppointments).toHaveBeenCalledTimes(2);
  });

  it('stops cleanly', async () => {
    startAppointmentScheduler();
    stopAppointmentScheduler();
    await vi.advanceTimersByTimeAsync(env.APPOINTMENT_CONVERSION_INTERVAL_SECONDS * 1000 * 5);
    expect(convertDueAppointments).toHaveBeenCalledTimes(1);
  });
});

describe('SMS via Twilio REST (FR-10.2)', () => {
  const saved = { sid: env.TWILIO_ACCOUNT_SID, token: env.TWILIO_AUTH_TOKEN, from: env.TWILIO_FROM_NUMBER };
  const configure = () => Object.assign(env, { TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM_NUMBER: '+15550001111' });
  afterEach(() => {
    Object.assign(env, { TWILIO_ACCOUNT_SID: saved.sid, TWILIO_AUTH_TOKEN: saved.token, TWILIO_FROM_NUMBER: saved.from });
    vi.unstubAllGlobals();
  });

  it('is skipped, without a network call, when no gateway is configured', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(smsEnabled()).toBe(false);
    expect(await sendSms('+92 300 1234567', 'hi')).toBe('skipped');
    expect(f).not.toHaveBeenCalled();
  });

  it('posts a form to Twilio with basic auth, a normalised number and a capped body', async () => {
    configure();
    const f = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', f);
    expect(await sendSms('+92 (300) 123-4567', 'x'.repeat(400))).toBe('sent');
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('AC123:secret').toString('base64')}`);
    const form = init!.body as URLSearchParams;
    expect(form.get('To')).toBe('+923001234567');
    expect(form.get('From')).toBe('+15550001111');
    expect(form.get('Body')).toHaveLength(320);
  });

  it('reports failure on an error status or a network error, without throwing', async () => {
    configure();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('bad', { status: 400 })).mockRejectedValueOnce(new Error('ECONNRESET')));
    expect(await sendSms('+15550002222', 'a')).toBe('failed');
    expect(await sendSms('+15550002222', 'b')).toBe('failed');
  });
});
