import { passwordProblem } from '../../lib/validation';
import { useMutation } from '@tanstack/react-query';
import { startTransition } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { isEmail, isPhone, useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import type { Session } from '../../lib/types';
import { AuthCard } from './AuthCard';


export default function Register() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const form = useForm({ name: '', email: '', phone: '', password: '', confirm: '' }, (v) => ({
    name: v.name.trim().length < 2 ? 'Enter your full name' : '',
    email: !isEmail(v.email) ? 'Enter a valid email address' : '',
    phone: !isPhone(v.phone) ? 'Enter a valid phone number' : '',
    password: passwordProblem(v.password),
    confirm: v.confirm !== v.password ? 'Passwords do not match' : '',
  }));
  const register = useMutation({
    mutationFn: ({ confirm: _c, ...body }: typeof form.values) => api.post<Session>('/auth/register', body),
    onSuccess: (s) =>
      startTransition(() => {
        signIn(s); // same transition as the navigation, see Login
        navigate('/app/vehicles?new=1', { replace: true });
      }),
    onError: form.applyServerError,
  });
  const f = form.values;

  return (
    <AuthCard
      title="Create your account"
      subtitle="Add your vehicle, then book a slot in under a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-zinc-900 underline underline-offset-2">
            Sign in
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={(e) => (e.preventDefault(), form.check() && register.mutate(f))} className="space-y-4">
        {form.formError && <Alert>{form.formError}</Alert>}
        <Field label="Full name" error={form.errors.name} required>
          {(p) => <Input {...p} autoComplete="name" value={f.name} onChange={(e) => form.set('name', e.target.value)} />}
        </Field>
        <Field label="Email" error={form.errors.email} required>
          {(p) => <Input {...p} type="email" autoComplete="email" value={f.email} onChange={(e) => form.set('email', e.target.value)} />}
        </Field>
        <Field label="Mobile number" error={form.errors.phone} hint="Used for pickup alerts" required>
          {(p) => <Input {...p} type="tel" autoComplete="tel" inputMode="tel" value={f.phone} onChange={(e) => form.set('phone', e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Password" error={form.errors.password} required>
            {(p) => <Input {...p} type="password" autoComplete="new-password" value={f.password} onChange={(e) => form.set('password', e.target.value)} />}
          </Field>
          <Field label="Confirm password" error={form.errors.confirm} required>
            {(p) => <Input {...p} type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => form.set('confirm', e.target.value)} />}
          </Field>
        </div>
        <Button type="submit" className="w-full" loading={register.isPending}>
          Create account
        </Button>
        <p className="text-[12px] text-zinc-500">Garage staff accounts are created by the workshop admin.</p>
      </form>
    </AuthCard>
  );
}
