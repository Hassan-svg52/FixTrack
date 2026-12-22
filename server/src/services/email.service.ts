import nodemailer, { type Transporter } from 'nodemailer';
import { env, isTest } from '../config/env.js';
import { logger } from '../config/logger.js';

export type DeliveryStatus = 'sent' | 'failed' | 'skipped';

let transporter: Transporter | null = null;
const smtpConfigured = Boolean(env.SMTP_HOST);

function getTransport(): Transporter {
  if (transporter) return transporter;
  transporter = smtpConfigured
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      })
    : // Dev fallback: render the message as JSON and log it instead of sending.
      nodemailer.createTransport({ jsonTransport: true });
  return transporter;
}

/** Test hook: inspect messages "sent" during the suite. */
export const sentMailLog: { to: string; subject: string; text: string }[] = [];

export async function sendEmail(msg: { to: string; subject: string; html: string; text: string }): Promise<DeliveryStatus> {
  try {
    await getTransport().sendMail({ from: env.MAIL_FROM, ...msg });
    if (isTest) sentMailLog.push({ to: msg.to, subject: msg.subject, text: msg.text });
    if (!smtpConfigured && !isTest) {
      logger.info({ to: msg.to, subject: msg.subject, text: msg.text }, '[email:dev] SMTP not configured — message logged instead of sent');
    }
    return 'sent';
  } catch (err) {
    logger.error({ err, to: msg.to, subject: msg.subject }, 'Email delivery failed');
    return 'failed';
  }
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface EmailContent {
  subject: string;
  heading: string;
  lines: string[];
  cta?: { label: string; url: string };
  shopName?: string;
}

/** Plain, high-contrast transactional template; all dynamic text is escaped. */
export function renderEmail(c: EmailContent): { subject: string; html: string; text: string } {
  const shop = escapeHtml(c.shopName ?? 'FixTrack');
  const body = c.lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${escapeHtml(l)}</p>`).join('');
  const cta = c.cta
    ? `<p style="margin:20px 0"><a href="${escapeHtml(c.cta.url)}" style="background:#18181b;color:#fafafa;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">${escapeHtml(c.cta.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px">
<tr><td style="padding:14px 24px;border-bottom:3px solid #f59e0b;font-weight:700;letter-spacing:.02em">${shop}</td></tr>
<tr><td style="padding:24px"><h1 style="font-size:18px;margin:0 0 16px">${escapeHtml(c.heading)}</h1>${body}${cta}</td></tr>
<tr><td style="padding:12px 24px;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a">Sent by FixTrack on behalf of ${shop}. You are receiving this because you have an account with us.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [c.heading, '', ...c.lines, ...(c.cta ? ['', `${c.cta.label}: ${c.cta.url}`] : [])].join('\n');
  return { subject: c.subject, html, text };
}
