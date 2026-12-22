import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { STATUS_LABEL, STATUS_TONE, type Tone } from '../../lib/constants';
import type { JobStatus } from '../../lib/types';

const tones: Record<Tone, { box: string; dot: string }> = {
  neutral: { box: 'border-zinc-300 bg-white text-zinc-800', dot: 'bg-zinc-500' },
  muted: { box: 'border-zinc-200 bg-zinc-100 text-zinc-600', dot: 'bg-zinc-400' },
  info: { box: 'border-sky-200 bg-sky-50 text-sky-900', dot: 'bg-sky-600' },
  active: { box: 'border-blue-200 bg-blue-50 text-blue-900', dot: 'bg-blue-600' },
  warning: { box: 'border-amber-300 bg-amber-50 text-amber-900', dot: 'bg-amber-500' },
  success: { box: 'border-green-200 bg-green-50 text-green-900', dot: 'bg-green-600' },
  danger: { box: 'border-red-200 bg-red-50 text-red-900', dot: 'bg-red-600' },
};

/** Tone is always paired with a text label — colour never carries meaning alone. */
export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  const t = tones[tone];
  return (
    <span className={clsx('inline-flex h-6 max-w-full items-center gap-1.5 rounded border px-2 text-xs font-semibold whitespace-nowrap', t.box, className)}>
      <span className={clsx('size-1.5 shrink-0 rounded-[1px]', t.dot)} aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

export function StatusBadge({ status }: { status: JobStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

/** Number plate in monospace, styled like a physical plate. */
export function Plate({ children, size = 'md' }: { children: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span
      className={clsx(
        'plate inline-flex items-center rounded-[3px] border border-zinc-900 bg-white text-zinc-900 shadow-[inset_0_0_0_1px_#fff,inset_0_0_0_2px_#e4e4e7] whitespace-nowrap',
        size === 'sm' && 'h-6 px-1.5 text-xs',
        size === 'md' && 'h-7 px-2 text-[13px]',
        size === 'lg' && 'h-9 px-3 text-lg',
      )}
    >
      {children}
    </span>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx('font-mono text-[0.92em] tracking-tight', className)}>{children}</span>;
}
