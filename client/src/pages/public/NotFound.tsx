import { Link } from 'react-router';
import { buttonClass } from '../../components/ui/buttonStyles';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <p className="font-mono text-sm font-semibold text-signal-700">404</p>
      <h1 className="mt-2 text-2xl font-bold text-zinc-950">Page not found</h1>
      <p className="mt-2 text-sm text-zinc-600">The page you're looking for doesn't exist or has moved.</p>
      <Link to="/" className={buttonClass('primary', 'md', 'mt-6')}>
        Go home
      </Link>
    </div>
  );
}
