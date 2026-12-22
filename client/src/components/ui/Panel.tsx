import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export function Panel({ title, subtitle, actions, children, className, bodyClassName, id }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  return (
    <section id={id} className={clsx('min-w-0 rounded-lg border border-zinc-200 bg-white', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-zinc-200 px-4 py-3 sm:flex-nowrap sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold tracking-tight text-zinc-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[13px] text-zinc-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={clsx('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-[13px] font-medium text-zinc-500">{eyebrow}</div>}
        <h1 className="text-xl font-bold tracking-tight text-zinc-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, emphasis, icon }: { label: string; value: ReactNode; hint?: ReactNode; emphasis?: boolean; icon?: ReactNode }) {
  return (
    <div className={clsx('min-w-0 rounded-lg border bg-white px-4 py-3.5', emphasis ? 'border-zinc-900' : 'border-zinc-200')}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">{label}</p>
        {icon && <span className="grid size-7 shrink-0 place-items-center rounded-md bg-zinc-100 text-zinc-600 [&>svg]:size-4">{icon}</span>}
      </div>
      <p className="mt-1 truncate text-2xl font-bold tracking-tight text-zinc-900">{value}</p>
      {hint && <p className="mt-0.5 truncate text-[13px] text-zinc-500">{hint}</p>}
    </div>
  );
}

export function DefinitionList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">{i.label}</dt>
          <dd className="mt-0.5 text-sm break-words text-zinc-900">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
