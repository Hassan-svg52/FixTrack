import { clsx } from 'clsx';

export type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success' | 'inverse' | 'ghostInverse';
export type Size = 'sm' | 'md';

const base =
  'inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 whitespace-nowrap select-none';
const variants: Record<Variant, string> = {
  primary: 'bg-zinc-900 text-white hover:bg-zinc-700 active:bg-zinc-800',
  secondary: 'bg-white text-zinc-900 border border-zinc-300 hover:bg-zinc-50 hover:border-zinc-400',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  success: 'bg-green-700 text-white hover:bg-green-800',
  ghost: 'text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900',
  /** For dark surfaces. */
  inverse: 'bg-white text-zinc-900 hover:bg-zinc-200 active:bg-zinc-300',
  ghostInverse: 'text-zinc-200 hover:bg-zinc-800 hover:text-white',
};
const sizes: Record<Size, string> = { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4 text-sm' };

export function buttonClass(variant: Variant = 'primary', size: Size = 'md', extra?: string) {
  return clsx(base, variants[variant], sizes[size], extra);
}
