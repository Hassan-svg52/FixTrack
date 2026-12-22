import { clsx } from 'clsx';

/** Compact segmented control for filters (one row, above the content it scopes). */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex max-w-full overflow-x-auto rounded-md border border-zinc-300 bg-white p-0.5 [scrollbar-width:none]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'h-8 shrink-0 rounded-[5px] px-3 text-[13px] font-semibold whitespace-nowrap transition-colors',
            value === o.value ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
          )}
        >
          {o.label}
          {o.count !== undefined && <span className={clsx('ml-1.5 tnum', value === o.value ? 'text-zinc-300' : 'text-zinc-400')}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
