import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GuestOnly, RequireAuth } from '../../src/components/layout/Guards';
import { AuthProvider } from '../../src/context/AuthContext';
import { ToastProvider } from '../../src/context/ToastContext';
import { queryClient } from '../../src/lib/queryClient';
import Login from '../../src/pages/public/Login';
import Register from '../../src/pages/public/Register';
import { jsonResponse, makeUser, stubFetch } from '../test-utils';

/**
 * Regression test with the real AuthProvider and guards: signing in on a
 * GuestOnly page must land on the intended page, not on /app. (Found by the
 * Playwright suite: the guard redirected to /app before the page's own
 * navigation ran.)
 */
function App({ start }: { start: string }) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[start]}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
              <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
              <Route path="/app" element={<RequireAuth />}>
                <Route index element={<p>home</p>} />
                <Route path="invoices" element={<p>invoices page</p>} />
                <Route path="vehicles" element={<p>vehicles page</p>} />
              </Route>
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const session = { token: 'tok', expiresAt: '2099-01-01', user: makeUser('customer') };

describe('post sign-in redirect (real auth + guards)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    queryClient.clear();
  });

  it('returns a user to the protected page they first asked for', async () => {
    stubFetch(jsonResponse(200, session));
    render(<App start="/app/invoices" />);
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'customer@fixtrack.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'FixTrack@2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('invoices page')).toBeInTheDocument();
    expect(localStorage.getItem('fixtrack.session')).toBe('tok');
  });

  it('takes a newly registered customer straight to adding a vehicle', async () => {
    stubFetch(jsonResponse(201, session));
    render(<App start="/register" />);
    await userEvent.type(screen.getByLabelText(/^Full name/), 'Ayesha Khan');
    await userEvent.type(screen.getByLabelText(/^Email/), 'ayesha@example.com');
    await userEvent.type(screen.getByLabelText(/^Mobile number/), '+92 300 1234567');
    await userEvent.type(screen.getByLabelText(/^Password/), 'Garage2026');
    await userEvent.type(screen.getByLabelText(/^Confirm password/), 'Garage2026');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('vehicles page')).toBeInTheDocument();
  });
});
