import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Login from '../../src/pages/public/Login';
import { jsonResponse, makeUser, renderWithProviders, stubFetch } from '../test-utils';

const auth = vi.hoisted(() => ({ state: { signIn: vi.fn(), sessionExpired: false } }));
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth.state }));

const renderLogin = (state?: { from: string }) =>
  renderWithProviders(<Login />, {
    route: { pathname: '/login', state },
    path: '/login',
    extraRoutes: (
      <>
        <Route path="/app" element={<p>app home</p>} />
        <Route path="/app/jobs/:id" element={<p>job page</p>} />
      </>
    ),
  });

describe('Login form (FR-1.2, NFR-3.2)', () => {
  beforeEach(() => {
    auth.state = { signIn: vi.fn(), sessionExpired: false };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('validates inline without calling the API', async () => {
    const f = stubFetch();
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');

    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    expect(screen.queryByText('Enter your email')).not.toBeInTheDocument(); // typing clears that field's error
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(f).not.toHaveBeenCalled();
  });

  it('shows the server message when credentials are wrong', async () => {
    stubFetch(jsonResponse(401, { error: { message: 'Incorrect email or password.', code: 'INVALID_CREDENTIALS' } }));
    renderLogin();
    await userEvent.type(screen.getByLabelText('Email'), 'admin@fixtrack.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Incorrect email or password.')).toBeInTheDocument();
    expect(auth.state.signIn).not.toHaveBeenCalled();
  });

  it('signs in and returns the user to the page they were sent away from', async () => {
    const session = { token: 't', expiresAt: '2099-01-01', user: makeUser('customer') };
    const f = stubFetch(jsonResponse(200, session));
    renderLogin({ from: '/app/jobs/abc' });
    await userEvent.type(screen.getByLabelText('Email'), 'customer@fixtrack.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'FixTrack@2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('job page')).toBeInTheDocument();
    expect(auth.state.signIn).toHaveBeenCalledWith(session);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/auth/login');
    expect(JSON.parse(String(init!.body))).toEqual({ email: 'customer@fixtrack.dev', password: 'FixTrack@2026' });
  });

  it('fills a demo account in development', async () => {
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Mechanic' }));
    expect(screen.getByLabelText('Email')).toHaveValue('imran@fixtrack.dev');
    expect(screen.getByLabelText('Password')).toHaveValue('FixTrack@2026');
  });

  it('explains why the user was signed out', async () => {
    auth.state.sessionExpired = true;
    renderLogin();
    await waitFor(() => expect(screen.getByText('Your session ended. Please sign in again.')).toBeInTheDocument());
  });
});
