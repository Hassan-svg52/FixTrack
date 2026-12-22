import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import type { Role } from '../../lib/types';
import { LoadingBlock } from '../ui/Spinner';

/** FR-1.3 (client side) — UI guard; the API enforces the same rules independently. */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const { user, initializing } = useAuth();
  const location = useLocation();
  if (initializing) return <LoadingBlock label="Restoring your session…" className="min-h-dvh" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return children ? <>{children}</> : <Outlet />;
}

export function RequireRole({ roles, children }: { roles: Role[]; children?: ReactNode }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/app" replace />;
  return children ? <>{children}</> : <Outlet />;
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { user, initializing } = useAuth();
  const location = useLocation();
  if (initializing) return <LoadingBlock className="min-h-dvh" />;
  // Keep the page the user was originally sent away from, if any.
  if (user) return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/app'} replace />;
  return <>{children}</>;
}
