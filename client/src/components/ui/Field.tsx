import { clsx } from 'clsx';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const control =
  'block w-full min-w-0 rounded-md border bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:outline-none focus:ring-2 focus:ring-signal-500/40 disabled:bg-zinc-100 disabled:text-zinc-500';
const ok = 'border-zinc-300 hover:border-zinc-400 focus:border-zinc-900';
const bad = 'border-red-500 focus:border-red-600 focus:ring-red-500/30';

interface FieldProps {
  label: string;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
}

/** Label + control + inline error (NFR-3.2). */
export function Field({ label, error, hint, required, className, children }: FieldProps) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={clsx('min-w-0', className)}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-zinc-800">
        {label}
        {required && <span className="ml-0.5 text-red-700" aria-hidden>*</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? msgId : undefined })}
      {error ? (
        <p id={msgId} className="mt-1.5 text-[13px] font-medium text-red-700">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="mt-1.5 text-[13px] text-zinc-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; mono?: boolean }>(function Input({ invalid, mono, className, ...rest }, ref) {
  return <input ref={ref} className={clsx(control, 'h-10', invalid || rest['aria-invalid'] ? bad : ok, mono && 'font-mono', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select({ invalid, className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={clsx(control, 'h-10 pr-8', invalid || rest['aria-invalid'] ? bad : ok, className)} {...rest}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ invalid, className, rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={clsx(control, 'py-2', invalid || rest['aria-invalid'] ? bad : ok, className)} {...rest} />;
});

export function Checkbox({ label, checked, onChange, description }: { label: string; checked: boolean; onChange: (v: boolean) => void; description?: string }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 rounded border-zinc-400 accent-zinc-900" />
      <label htmlFor={id} className="text-sm text-zinc-800">
        <span className="font-medium">{label}</span>
        {description && <span className="block text-[13px] text-zinc-500">{description}</span>}
      </label>
    </div>
  );
}
