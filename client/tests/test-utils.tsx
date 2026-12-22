import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { ToastProvider } from '../src/context/ToastContext';
import type { User } from '../src/lib/types';

export const makeUser = (role: User['role'], over: Partial<User> = {}): User => ({
  _id: `${role}-id`,
  name: `${role[0]!.toUpperCase()}${role.slice(1)} User`,
  email: `${role}@fixtrack.dev`,
  phone: '+92 300 0000000',
  role,
  shopId: 'shop-1',
  ...over,
});

/** Fresh QueryClient per test: no retries, so error states render immediately. */
export function renderWithProviders(ui: ReactElement, { route = '/', path = '*', extraRoutes }: { route?: string | { pathname: string; state?: unknown }; path?: string; extraRoutes?: ReactNode } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <ToastProvider>
          <Routes>
            <Route path={path} element={ui} />
            {extraRoutes}
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function stubFetch(...responses: Response[]) {
  const fn = vi.fn<typeof fetch>();
  for (const r of responses) fn.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fn);
  return fn;
}
