import { useMutation } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Field, Input, Textarea } from '../../components/ui/Field';
import { DefinitionList, PageHeader, Panel } from '../../components/ui/Panel';
import { Alert } from '../../components/ui/States';
import { useAuth, useUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { isPhone, useForm } from '../../hooks/useForm';
import { api } from '../../lib/api';
import { date } from '../../lib/format';
import type { Session, User } from '../../lib/types';
import { passwordProblem } from '../../lib/validation';

function ProfileForm() {
  const user = useUser();
  const { updateUser } = useAuth();
  const toast = useToast();
  const f = useForm({ name: user.name, phone: user.phone, address: user.address ?? '' }, (v) => ({
    name: v.name.trim().length < 2 ? 'Enter your full name' : undefined,
    phone: !isPhone(v.phone) ? 'Enter a valid phone number' : undefined,
  }));
  const m = useMutation({
    mutationFn: () => api.patch<{ user: User }>('/auth/me', { name: f.values.name, phone: f.values.phone, ...(user.role === 'customer' ? { address: f.values.address } : {}) }),
    onSuccess: (d) => {
      updateUser(d.user);
      toast.success('Profile updated');
    },
    onError: f.applyServerError,
  });
  return (
    <Panel title="Your details">
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (f.check()) m.mutate();
        }}
      >
        {f.formError && <Alert>{f.formError}</Alert>}
        <Field label="Full name" error={f.errors.name} required>
          {(p) => <Input {...p} autoComplete="name" value={f.values.name} onChange={(e) => f.set('name', e.target.value)} />}
        </Field>
        <Field label="Phone" error={f.errors.phone} required>
          {(p) => <Input {...p} type="tel" autoComplete="tel" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} />}
        </Field>
        {user.role === 'customer' && (
          <Field label="Address" error={f.errors.address}>
            {(p) => <Textarea {...p} rows={2} value={f.values.address} onChange={(e) => f.set('address', e.target.value)} />}
          </Field>
        )}
        <Button type="submit" loading={m.isPending}>
          Save changes
        </Button>
      </form>
    </Panel>
  );
}

function PasswordForm() {
  const toast = useToast();
  const { signIn } = useAuth();
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' }, (v) => ({
    currentPassword: !v.currentPassword ? 'Enter your current password' : undefined,
    newPassword: passwordProblem(v.newPassword) || (v.newPassword === v.currentPassword ? 'Choose a different password' : undefined),
    confirm: v.confirm !== v.newPassword ? 'Passwords do not match' : undefined,
  }));
  const m = useMutation({
    mutationFn: () => api.post<Session>('/auth/change-password', { currentPassword: f.values.currentPassword, newPassword: f.values.newPassword }),
    onSuccess: (session) => {
      // The server bumps tokenVersion (revoking every other device) and hands back a fresh session for this one.
      signIn(session);
      f.reset();
      toast.success('Password changed', 'Other devices have been signed out.');
    },
    onError: f.applyServerError,
  });
  return (
    <Panel title="Change password" subtitle="Every other device will be signed out.">
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (f.check()) m.mutate();
        }}
      >
        {f.formError && <Alert>{f.formError}</Alert>}
        <Field label="Current password" error={f.errors.currentPassword} required>
          {(p) => <Input {...p} type="password" autoComplete="current-password" value={f.values.currentPassword} onChange={(e) => f.set('currentPassword', e.target.value)} />}
        </Field>
        <Field label="New password" hint="At least 8 characters with a letter and a number" error={f.errors.newPassword} required>
          {(p) => <Input {...p} type="password" autoComplete="new-password" value={f.values.newPassword} onChange={(e) => f.set('newPassword', e.target.value)} />}
        </Field>
        <Field label="Confirm new password" error={f.errors.confirm} required>
          {(p) => <Input {...p} type="password" autoComplete="new-password" value={f.values.confirm} onChange={(e) => f.set('confirm', e.target.value)} />}
        </Field>
        <Button type="submit" variant="secondary" loading={m.isPending}>
          Change password
        </Button>
      </form>
    </Panel>
  );
}

export default function ProfilePage() {
  const user = useUser();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Profile" />
      <div className="grid gap-5">
        <Panel>
          <DefinitionList
            items={[
              { label: 'Email', value: user.email },
              { label: 'Role', value: <span className="capitalize">{user.role}</span> },
              ...(user.specialization ? [{ label: 'Specialization', value: user.specialization }] : []),
              { label: 'Member since', value: date(user.createdAt) },
            ]}
          />
        </Panel>
        <ProfileForm />
        <PasswordForm />
      </div>
    </div>
  );
}
