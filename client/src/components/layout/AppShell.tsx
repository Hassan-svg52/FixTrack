import { clsx } from 'clsx';
import {
  CalendarClock,
  CalendarPlus,
  Car,
  ClipboardList,
  Gauge,
  HardHat,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Package,
  Receipt,
  Settings,
  UserRound,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth, useUser } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { usePublicShop } from '../../hooks/useShop';
import { api } from '../../lib/api';
import { initials } from '../../lib/format';
import type { Role } from '../../lib/types';
import { LoadingBlock } from '../ui/Spinner';
import { SearchTrigger } from './CommandPalette';
import { ErrorBoundary } from './ErrorBoundary';
import { Logo } from './Logo';
import { NotificationBell } from './NotificationBell';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Shows a live count of work waiting behind this link. */
  count?: 'pendingAppointments' | 'openInvoices';
}
interface NavSection {
  label?: string;
  items: NavItem[];
}

const NAV: Record<Role, NavSection[]> = {
  customer: [
    {
      items: [
        { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: '/app/vehicles', label: 'My vehicles', icon: Car },
        { to: '/app/book', label: 'Book a service', icon: CalendarPlus },
        { to: '/app/appointments', label: 'Appointments', icon: CalendarClock },
        { to: '/app/invoices', label: 'Invoices & payments', icon: Receipt, count: 'openInvoices' },
      ],
    },
  ],
  mechanic: [
    {
      items: [
        { to: '/app', label: 'My job queue', icon: Wrench, end: true },
        { to: '/app/jobs', label: 'All my jobs', icon: ClipboardList },
        { to: '/app/inventory', label: 'Parts inventory', icon: Package },
      ],
    },
  ],
  admin: [
    { items: [{ to: '/app', label: 'Dashboard', icon: Gauge, end: true }] },
    {
      label: 'Workshop',
      items: [
        { to: '/app/jobs', label: 'Job cards', icon: ClipboardList },
        { to: '/app/appointments', label: 'Appointments', icon: CalendarClock, count: 'pendingAppointments' },
        { to: '/app/mechanics', label: 'Mechanics', icon: HardHat },
        { to: '/app/inventory', label: 'Inventory', icon: Package },
      ],
    },
    {
      label: 'Customers & billing',
      items: [
        { to: '/app/customers', label: 'Customers', icon: Users },
        { to: '/app/invoices', label: 'Invoices', icon: Receipt, count: 'openInvoices' },
        { to: '/app/feedback', label: 'Feedback', icon: MessageSquareText },
      ],
    },
    { label: 'Admin', items: [{ to: '/app/settings', label: 'Settings', icon: Settings }] },
  ],
};

const ROLE_LABEL: Record<Role, string> = { customer: 'Customer', mechanic: 'Mechanic', admin: 'Admin' };

/** Counts behind the sidebar badges. Their query keys sit under the lists they summarise, so live socket updates refresh them too. */
function useNavCounts(role: Role) {
  const appts = useQuery({
    queryKey: ['appointments', 'nav-count'],
    queryFn: () => api.get<{ total: number }>('/appointments', { status: 'pending', limit: 1 }),
    enabled: role === 'admin',
    staleTime: 60_000,
  });
  const invoices = useQuery({
    queryKey: ['invoices', 'nav-count'],
    queryFn: () => api.get<{ summary?: { unpaid: number; partiallyPaid: number } }>('/invoices', { limit: 1 }),
    enabled: role !== 'mechanic',
    staleTime: 60_000,
  });
  return {
    pendingAppointments: appts.data?.total ?? 0,
    openInvoices: (invoices.data?.summary?.unpaid ?? 0) + (invoices.data?.summary?.partiallyPaid ?? 0),
  };
}

function Nav({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  const counts = useNavCounts(role);
  return (
    <nav aria-label="Main" className="flex flex-col gap-4 px-3">
      {NAV[role].map((section, n) => (
        <div key={section.label ?? n} className="flex flex-col gap-0.5">
          {section.label && <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">{section.label}</p>}
          {section.items.map((item) => {
            const count = item.count ? counts[item.count] : 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  clsx(
                    'relative flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
                    isActive ? 'bg-zinc-800 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r before:bg-signal-500' : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100',
                  )
                }
              >
                <item.icon className="size-[18px] shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {count > 0 && (
                  <span className="tnum min-w-5 rounded-full bg-signal-500 px-1.5 text-center text-[11px] leading-5 font-bold text-zinc-900" aria-label={`${count} waiting`}>
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Role-aware application frame: dark sidebar on desktop, top bar + drawer on mobile. */
export function AppShell() {
  const user = useUser();
  const { signOut } = useAuth();
  const { connected } = useSocket();
  const shop = usePublicShop();
  // The drawer remembers which page it was opened on, so navigating closes it without an effect.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const drawer = drawerPath === location.pathname;
  const setDrawer = (open: boolean) => setDrawerPath(open ? location.pathname : null);
  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
  }, [drawer]);

  const doSignOut = async () => {
    setSigningOut(true);
    await signOut();
    navigate('/login', { replace: true });
  };

  const footer = (
    <div className="mt-auto border-t border-zinc-800 p-3">
      <NavLink to="/app/profile" className={({ isActive }) => clsx('flex items-center gap-3 rounded-md p-2 hover:bg-zinc-800/60', isActive && 'bg-zinc-800')}>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-zinc-700 text-[13px] font-bold text-white">{initials(user.name)}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
          <span className="block text-[12px] text-zinc-400">{ROLE_LABEL[user.role]}</span>
        </span>
        <UserRound className="ml-auto size-4 text-zinc-500" aria-hidden />
      </NavLink>
      <button type="button" onClick={doSignOut} disabled={signingOut} className="mt-1 flex h-9 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-zinc-400 hover:bg-zinc-800/60 hover:text-white disabled:opacity-50">
        <LogOut className="size-[18px]" aria-hidden /> {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      <a href="#main" className="sr-only z-50 rounded bg-white px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-zinc-800 bg-zinc-900 lg:flex">
        <div className="flex h-16 items-center border-b border-zinc-800 px-5">
          <Logo inverted name={shop.data?.shop.name} />
        </div>
        <div className="flex-1 overflow-y-auto py-4">
          <Nav role={user.role} />
        </div>
        {footer}
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-zinc-950/60" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 flex w-[min(18rem,85vw)] flex-col bg-zinc-900">
            <div className="flex h-14 items-center justify-between border-b border-zinc-800 px-4">
              <Logo inverted name={shop.data?.shop.name} />
              <button type="button" onClick={() => setDrawer(false)} className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-4">
              <Nav role={user.role} onNavigate={() => setDrawer(false)} />
            </div>
            {footer}
          </aside>
        </div>
      )}

      {/* Top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-zinc-200 bg-white/95 px-3 backdrop-blur sm:px-5 lg:h-16">
        <button type="button" onClick={() => setDrawer(true)} className="grid size-9 place-items-center rounded-md text-zinc-700 hover:bg-zinc-200 lg:hidden" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <Logo className="lg:hidden" />
        {user.role === 'admin' && (
          <div className="hidden min-w-0 flex-1 md:flex lg:ml-1">
            <SearchTrigger />
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className={clsx('hidden items-center gap-1.5 rounded border px-2 py-1 text-[12px] font-medium sm:inline-flex', connected ? 'border-green-200 text-green-800' : 'border-zinc-200 text-zinc-500')} title={connected ? 'Receiving live updates' : 'Reconnecting to live updates…'}>
            <span className={clsx('size-1.5 rounded-full', connected ? 'bg-green-600' : 'bg-zinc-400')} aria-hidden />
            {connected ? 'Live' : 'Offline'}
          </span>
          <NotificationBell />
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1400px] px-3 py-5 sm:px-5 sm:py-7 lg:px-8">
        <ErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<LoadingBlock className="min-h-[50vh]" />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
}
