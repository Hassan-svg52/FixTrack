import { useCallback, useState } from 'react';
import { ApiError } from '../lib/api';

export type Validator<T> = (values: T) => Partial<Record<keyof T | string, string>>;

/**
 * Minimal form state with inline errors (NFR-3.2). Client-side checks run on
 * submit; server-side field errors from a 422/409 are mapped onto the same fields.
 */
export function useForm<T extends Record<string, unknown>>(initial: T, validate?: Validator<T>) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }, []);

  const check = useCallback(() => {
    const found = validate ? (validate(values) as Record<string, string>) : {};
    const clean = Object.fromEntries(Object.entries(found).filter(([, v]) => Boolean(v)));
    setErrors(clean);
    setFormError(null);
    return Object.keys(clean).length === 0;
  }, [validate, values]);

  const applyServerError = useCallback((err: unknown) => {
    if (err instanceof ApiError) {
      if (Object.keys(err.fields).length) setErrors(err.fields);
      setFormError(err.message);
    } else {
      setFormError('Something went wrong. Please try again.');
    }
  }, []);

  const reset = useCallback((next?: T) => {
    setValues(next ?? initial);
    setErrors({});
    setFormError(null);
  }, [initial]);

  return { values, set, setValues, errors, setErrors, formError, setFormError, check, applyServerError, reset };
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
export const isPhone = (s: string) => /^\+?[\d\s\-()]{7,20}$/.test(s.trim()) && (s.match(/\d/g)?.length ?? 0) >= 7;
