import { Link, Outlet } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { usePublicShop } from '../../hooks/useShop';
import { buttonClass } from '../ui/buttonStyles';
import { Logo } from './Logo';

export function PublicLayout() {
  const { user } = useAuth();
  const shop = usePublicShop();
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" aria-label="Home" className="min-w-0 flex-1">
            <Logo name={shop.data?.shop.name} />
          </Link>
          <nav className="flex shrink-0 items-center gap-1 sm:gap-2">
            {user ? (
              <Link to="/app" className={buttonClass('primary', 'sm')}>
                Open dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonClass('ghost', 'sm')}>
                  Sign in
                </Link>
                <Link to="/register" className={buttonClass('primary', 'sm')}>
                  Book a service
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-zinc-200 bg-zinc-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-[13px] text-zinc-500 sm:flex-row sm:justify-between sm:px-6">
          <p>
            © {new Date().getFullYear()} {shop.data?.shop.name ?? 'FixTrack'}. Powered by FixTrack.
          </p>
          {shop.data && <p className="break-words">{[shop.data.shop.address, shop.data.shop.phone].filter(Boolean).join(' · ')}</p>}
        </div>
      </footer>
    </div>
  );
}
