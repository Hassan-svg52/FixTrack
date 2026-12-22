let currency = 'USD';
export function setCurrency(c: string) {
  currency = c || 'USD';
}

// Pakistani rupees read as "Rs 6,500": Pakistani locale, no paisa.
const isPkr = (cur: string) => cur.toUpperCase() === 'PKR';

export function money(n: number | undefined | null, cur = currency): string {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  try {
    if (isPkr(cur)) return new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 }).format(v);
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(v);
  } catch {
    return `${cur} ${v.toFixed(2)}`;
  }
}

export function compactMoney(n: number, cur = currency): string {
  try {
    return new Intl.NumberFormat(isPkr(cur) ? 'en-PK' : undefined, { style: 'currency', currency: cur, notation: n >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: n >= 10_000 ? 1 : 0 }).format(n);
  } catch {
    return `${cur} ${Math.round(n)}`;
  }
}

export function num(n: number | undefined | null, digits = 0): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(n ?? 0);
}

const dateFmt = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function date(d?: string | Date | null): string {
  if (!d) return '—';
  const v = new Date(d);
  return Number.isNaN(v.getTime()) ? '—' : dateFmt.format(v);
}

export function dateTime(d?: string | Date | null): string {
  if (!d) return '—';
  const v = new Date(d);
  return Number.isNaN(v.getTime()) ? '—' : dateTimeFmt.format(v);
}

export function dateKeyLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(y, m - 1, d));
}

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function relative(d?: string | Date | null): string {
  if (!d) return '';
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (Math.abs(diff) < 60) return 'just now';
  if (Math.abs(diff) < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (Math.abs(diff) < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (Math.abs(diff) < 86400 * 30) return rtf.format(-Math.round(diff / 86400), 'day');
  return date(d);
}

export function hours(h: number): string {
  if (h < 24) return `${num(h, 1)} h`;
  return `${num(h / 24, 1)} days`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

export const vehicleName = (v?: { year?: number; make?: string; model?: string } | null) => (v ? [v.year, v.make, v.model].filter(Boolean).join(' ') : '');

export function refName(x: unknown): string {
  return x && typeof x === 'object' && 'name' in x ? String((x as { name: string }).name) : '';
}
