import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { AuthCard } from './AuthCard';
import { passwordProblem } from '../../lib/validation';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const toast = useToast();
  const form = useForm({ password: '', confirm: '' }, (v) => ({ password: passwordProblem(v.password), confirm: v.confirm !== v.password ? 'Passwords do not match' : '' }));
  const m = useMutation({
    mutationFn: (password: string) => api.post('/auth/reset-password', { token, password }),
    onSuccess: () => {
      toast.success('Password updated', 'Sign in with your new password.');
      navigate('/login', { replace: true });
    },
    onError: form.applyServerError,
  });

  if (!/^[a-f0-9]{64}$/.test(token)) {
    return (
      <AuthCard title="Link not valid">
        <Alert tone="warning">This reset link is incomplete or malformed. Please request a new one.</Alert>
        <Link to="/forgot-password" className="mt-4 inline-block text-sm font-semibold underline">
          Request a new link
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password" subtitle="This signs you out of all other devices.">
      <form noValidate onSubmit={(e) => (e.preventDefault(), form.check() && m.mutate(form.values.password))} className="space-y-4">
        {form.formError && (
          <Alert>
            {form.formError}{' '}
            {form.errors.token && (
              <Link to="/forgot-password" className="font-semibold underline">
                Request a new link
              </Link>
            )}
          </Alert>
        )}
        <Field label="New password" error={form.errors.password} hint="At least 8 characters, with letters and numbers">
          {(p) => <Input {...p} type="password" autoComplete="new-password" value={form.values.password} onChange={(e) => form.set('password', e.target.value)} />}
        </Field>
        <Field label="Confirm new password" error={form.errors.confirm}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" value={form.values.confirm} onChange={(e) => form.set('confirm', e.target.value)} />}
        </Field>
        <Button type="submit" className="w-full" loading={m.isPending}>
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}
