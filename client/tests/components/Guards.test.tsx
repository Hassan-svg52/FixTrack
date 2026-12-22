import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestOnly, RequireAuth, RequireRole } from '../../src/components/layout/Guards';
import type { User } from '../../src/lib/types';
import { makeUser } from '../test-utils';

const auth = vi.hoisted(() => ({ state: { user: null as User | null, initializing: false } }));
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth.state }));

function LoginProbe() {
  const loc = useLocation();
  return <p>login page, return to {(loc.state as { from?: string } | null)?.from}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginProbe />} />
        <Route
          path="/register"
          element={
            <GuestOnly>
              <p>register form</p>
            </GuestOnly>
          }
        />
        <Route path="/app" element={<RequireAuth />}>
          <Route index element={<p>dashboard</p>} />
          <Route element={<RequireRole roles={['admin']} />}>
            <Route path="settings" element={<p>admin settings</p>} />
          </Route>
          <Route element={<RequireRole roles={['admin', 'mechanic']} />}>
            <Route path="inventory" element={<p>inventory</p>} />
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('route guards (FR-1.3, client side)', () => {
  beforeEach(() => {
    auth.state = { user: null, initializing: false };
  });

  it('sends signed-out visitors to login and remembers where they were going', () => {
    renderAt('/app/settings?tab=slots');
    expect(screen.getByText('login page, return to /app/settings?tab=slots')).toBeInTheDocument();
  });

  it('waits while a stored session is being verified instead of flashing the login page', () => {
    auth.state = { user: null, initializing: true };
    renderAt('/app');
    expect(screen.getByText('Restoring your session…')).toBeInTheDocument();
    expect(screen.queryByText(/login page/)).not.toBeInTheDocument();
  });

  it.each([
    ['admin', '/app/settings', 'admin settings'],
    ['mechanic', '/app/inventory', 'inventory'],
    ['admin', '/app/inventory', 'inventory'],
  ] as const)('lets a %s open %s', (role, path, text) => {
    auth.state = { user: makeUser(role), initializing: false };
    renderAt(path);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    ['customer', '/app/settings'],
    ['mechanic', '/app/settings'],
    ['customer', '/app/inventory'],
  ] as const)('bounces a %s from %s back to their dashboard', (role, path) => {
    auth.state = { user: makeUser(role), initializing: false };
    renderAt(path);
    expect(screen.getByText('dashboard')).toBeInTheDocument();
  });

  it('keeps signed-in users away from guest pages', () => {
    auth.state = { user: makeUser('customer'), initializing: false };
    renderAt('/register');
    expect(screen.getByText('dashboard')).toBeInTheDocument();
  });

  it('shows guest pages to visitors', () => {
    renderAt('/register');
    expect(screen.getByText('register form')).toBeInTheDocument();
  });
});
