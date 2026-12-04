import { Suspense, lazy, type ComponentType } from 'react';

/**
 * A component whose code loads only when it is first shown (M32: keeps the first download small).
 * Modules export these from their index.ts, so other modules use them like any component. Each
 * one has its own Suspense: while its code loads it shows `fallback` (nothing by default), and the
 * rest of the screen stays as it is.
 */
export function lazyComponent<P extends object>(load: () => Promise<ComponentType<P>>, fallback: React.ReactNode = null): ComponentType<P> {
  const Inner = lazy(async () => ({ default: await load() }));
  function Lazy(props: P) {
    return (
      <Suspense fallback={fallback}>
        <Inner {...props} />
      </Suspense>
    );
  }
  return Lazy;
}
