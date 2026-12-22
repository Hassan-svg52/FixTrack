import { useMutation } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { isEmail, useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { AuthCard } from './AuthCard';

export default function ForgotPassword() {
  const form = useForm({ email: '' }, (v) => ({ email: isEmail(v.email) ? '' : 'Enter a valid email address' }));
  const m = useMutation({ mutationFn: (email: string) => api.post<{ message: string }>('/auth/forgot-password', { email }), onError: form.applyServerError });

  if (m.isSuccess) {
    return (
      <AuthCard title="Check your inbox">
        <div className="flex gap-3">
          <MailCheck className="size-5 shrink-0 text-green-700" aria-hidden />
          <p className="text-sm text-zinc-700">
            {m.data.message} The link expires shortly and can be used once. Didn't get it? Check spam, or{' '}
            <button type="button" className="font-semibold underline" onClick={() => m.reset()}>
              try again
            </button>
            .
          </p>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password" subtitle="We'll email you a secure, time-limited link." footer={<Link to="/login" className="font-semibold text-zinc-900 underline underline-offset-2">Back to sign in</Link>}>
      <form noValidate onSubmit={(e) => (e.preventDefault(), form.check() && m.mutate(form.values.email))} className="space-y-4">
        {form.formError && <Alert>{form.formError}</Alert>}
        <Field label="Email" error={form.errors.email}>
          {(p) => <Input {...p} type="email" autoComplete="email" value={form.values.email} onChange={(e) => form.set('email', e.target.value)} />}
        </Field>
        <Button type="submit" className="w-full" loading={m.isPending}>
          Send reset link
        </Button>
      </form>
    </AuthCard>
  );
}
