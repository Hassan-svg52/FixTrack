import { useMutation } from '@tanstack/react-query';
import { startTransition } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { isEmail, useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import type { Session } from '../../lib/types';
import { AuthCard } from './AuthCard';

const DEMO = [
  { label: 'Admin', email: 'admin@fixtrack.dev' },
  { label: 'Mechanic', email: 'imran@fixtrack.dev' },
  { label: 'Customer', email: 'customer@fixtrack.dev' },
];

export default function Login() {
  const { signIn, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/app';
  const form = useForm({ email: '', password: '' }, (v) => ({
    email: !v.email ? 'Enter your email' : !isEmail(v.email) ? 'Enter a valid email address' : '',
    password: !v.password ? 'Enter your password' : '',
  }));

  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) => api.post<Session>('/auth/login', body),
    // One transition for both updates: otherwise the sign-in renders first and
    // GuestOnly bounces to /app before this navigation runs.
    onSuccess: (s) =>
      startTransition(() => {
        signIn(s);
        navigate(from, { replace: true });
      }),
    onError: form.applyServerError,
  });

  return (
    <AuthCard
      title="Sign in"
      subtitle="Track your vehicle, approve estimates and download invoices."
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="font-semibold text-zinc-900 underline underline-offset-2">
            Create a customer account
          </Link>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (form.check()) login.mutate(form.values);
        }}
        className="space-y-4"
      >
        {sessionExpired && !form.formError && <Alert tone="warning">Your session ended. Please sign in again.</Alert>}
        {form.formError && <Alert>{form.formError}</Alert>}
        <Field label="Email" error={form.errors.email}>
          {(p) => <Input {...p} type="email" autoComplete="email" inputMode="email" value={form.values.email} onChange={(e) => form.set('email', e.target.value)} />}
        </Field>
        <Field label="Password" error={form.errors.password}>
          {(p) => <Input {...p} type="password" autoComplete="current-password" value={form.values.password} onChange={(e) => form.set('password', e.target.value)} />}
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-[13px] font-medium text-zinc-600 hover:text-zinc-900">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" className="w-full" loading={login.isPending}>
          Sign in
        </Button>
      </form>
      {import.meta.env.DEV && (
        <div className="mt-6 border-t border-zinc-200 pt-4">
          <p className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Demo accounts · password FixTrack@2026</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {DEMO.map((d) => (
              <button key={d.email} type="button" onClick={() => form.setValues({ email: d.email, password: 'FixTrack@2026' })} className="rounded border border-zinc-300 px-2 py-1 text-[12px] font-medium text-zinc-700 hover:bg-zinc-50">
                {d.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </AuthCard>
  );
}
