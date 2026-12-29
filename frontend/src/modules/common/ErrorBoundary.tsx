import { Component, type ReactNode } from 'react';
import { reportError } from './monitoring';

interface Props {
  children: ReactNode;
  fallback: ReactNode;
}

/** Shows `fallback` when anything inside breaks, instead of a blank page, and reports the error. */
export class ErrorBoundary extends Component<Props, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error);
  }

  render() {
    return this.state.broken ? this.props.fallback : this.props.children;
  }
}

function ReloadButton() {
  return (
    <button type="button" onClick={() => window.location.reload()} className="min-h-11 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent">
      Reload the page
    </button>
  );
}

/** The whole app broke. */
export function PageBroken() {
  return (
    <div className="flex h-dvh items-center justify-center px-6">
      <section className="panel w-full max-w-[320px] space-y-3 px-4 py-4 text-center" role="alert">
        <h1 className="text-[17px] font-bold">Something went wrong</h1>
        <p className="text-[13px] text-muted">Your posts and house are safe. Reload the page to go on.</p>
        <ReloadButton />
      </section>
    </div>
  );
}

/** Only the 3D map broke (or could not be downloaded): Talk, the market and Home still work. */
export function MapBroken() {
  return (
    <div className="fixed inset-x-0 bottom-0 flex justify-center px-6 pb-[calc(84px+env(safe-area-inset-bottom))]">
      <section className="panel w-full max-w-[320px] space-y-3 px-4 py-4 text-center" role="alert">
        <h2 className="text-[17px] font-bold">The map could not open</h2>
        <p className="text-[13px] text-muted">The Places list, the market and Home still work.</p>
        <ReloadButton />
      </section>
    </div>
  );
}
