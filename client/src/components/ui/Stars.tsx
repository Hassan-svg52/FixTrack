import { Star } from 'lucide-react';
import { clsx } from 'clsx';

export function StarDisplay({ value, size = 'sm' }: { value: number; size?: 'sm' | 'md' }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5 stars`} role="img">
      {[1, 2, 3, 4, 5].map((s) => (
        <Star key={s} className={clsx(size === 'sm' ? 'size-3.5' : 'size-5', s <= Math.round(value) ? 'fill-signal-500 text-signal-500' : 'fill-zinc-200 text-zinc-200')} aria-hidden />
      ))}
    </span>
  );
}

export function StarInput({ value, onChange, invalid }: { value: number; onChange: (v: number) => void; invalid?: boolean }) {
  const labels = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  return (
    <div role="radiogroup" aria-label="Rating" className={clsx('inline-flex gap-1 rounded-md p-1', invalid && 'ring-2 ring-red-500')}>
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} aria-label={`${s} star${s > 1 ? 's' : ''} — ${labels[s - 1]}`} onClick={() => onChange(s)} className="rounded p-1 hover:bg-zinc-100">
          <Star className={clsx('size-7', s <= value ? 'fill-signal-500 text-signal-500' : 'fill-transparent text-zinc-400')} aria-hidden />
        </button>
      ))}
      {value > 0 && <span className="self-center pl-1 text-sm font-medium text-zinc-700">{labels[value - 1]}</span>}
    </div>
  );
}
