import { clsx } from 'clsx';

export function Logo({ inverted, className, name }: { inverted?: boolean; className?: string; name?: string }) {
  return (
    <span className={clsx('inline-flex min-w-0 items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="6" fill={inverted ? '#fafafa' : '#18181b'} />
        <path d="M9 9h14v3.2H12.6v3h8.6v3.2h-8.6V23H9z" fill={inverted ? '#18181b' : '#fafafa'} />
        <rect x="19" y="19.5" width="4" height="3.5" fill="#f59e0b" />
      </svg>
      <span className="min-w-0 leading-tight">
        <span className={clsx('block text-[15px] font-bold tracking-tight', inverted ? 'text-white' : 'text-zinc-900')}>FixTrack</span>
        {name && <span className={clsx('block truncate text-[11px] font-medium', inverted ? 'text-zinc-400' : 'text-zinc-500')}>{name}</span>}
      </span>
    </span>
  );
}
