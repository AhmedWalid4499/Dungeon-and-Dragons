import { Component, type ReactNode } from 'react';
import { reportClientError } from '../lib/errors';

/** Catches crashes in the page so one broken component doesn't blank the whole site. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    // A new deploy can make old lazy-loaded files disappear: reload once to pick up the new version.
    if (/dynamically imported module|Importing a module script failed|Failed to fetch dynamically/i.test(error.message)) {
      let first = false;
      try {
        first = !sessionStorage.getItem('dhd.reloaded');
        sessionStorage.setItem('dhd.reloaded', '1');
      } catch { /* storage blocked */ }
      if (first) {
        location.reload();
        return;
      }
    }
    reportClientError(error, info.componentStack ?? undefined);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="max-w-sm">
          <div className="text-5xl">🎲💥</div>
          <h1 className="heading mt-4 text-2xl font-bold">A natural 1…</h1>
          <p className="mt-2 text-sm text-muted">Something on this page broke. The site admin has been told. Reloading usually fixes it.</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={() => location.reload()} className="cursor-pointer rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-[#1b1408]">Reload</button>
            <a href="/" className="rounded-xl border border-line px-4 py-2 text-sm font-semibold">Go home</a>
          </div>
        </div>
      </div>
    );
  }
}
