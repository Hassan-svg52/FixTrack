import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/** Last line of defence: a render error shows a recoverable screen, never a blank page (NFR-3.3). */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="font-mono text-sm font-semibold text-signal-700">UNEXPECTED ERROR</p>
        <h1 className="mt-2 text-xl font-bold text-zinc-900">This screen failed to load</h1>
        <p className="mt-2 text-sm text-zinc-600">Something went wrong while displaying this page. Your data is safe — try reloading, or go back to the dashboard.</p>
        <div className="mt-6 flex justify-center gap-2">
          <button type="button" onClick={() => window.location.reload()} className="h-10 rounded-md bg-zinc-900 px-4 text-sm font-semibold text-white hover:bg-zinc-700">
            Reload
          </button>
          <a href="/app" className="inline-flex h-10 items-center rounded-md border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-900 hover:bg-zinc-50">
            Dashboard
          </a>
        </div>
      </div>
    );
  }
}
