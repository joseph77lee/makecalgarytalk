/**
 * Reusable loading indicators (requirement.md v2.8): a lightweight brand loading overlay for the
 * initial 3D map load (kept in `common` with zero three.js imports so Suspense fallbacks render
 * immediately) and skeleton placeholders for sheets/lists.
 */

/** Full-screen frosted loading progress bar shown while the 3D map boots (z-30, below dialogs). */
export function MapLoadingOverlay({ pct, label, fading = false }: { pct: number; label: string; fading?: boolean }) {
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div
      className={`fixed inset-0 z-30 flex items-center justify-center px-6 transition-opacity duration-300 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{ background: 'linear-gradient(var(--sky-top), var(--sky-bottom))' }}
      role="status"
      aria-live="polite"
    >
      <div className="panel w-full max-w-[300px] space-y-2.5 px-4 py-4 text-center">
        <p className="text-[20px] font-bold tracking-[-0.01em]">
          MakeCalgary<b className="text-accent">Talk</b>
        </p>
        <div
          className="h-2 overflow-hidden rounded-full bg-chip"
          role="progressbar"
          aria-label="Loading Calgary map"
          aria-valuenow={safePct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i
            className="block h-full rounded-full bg-gradient-to-r from-gold to-accent transition-[width] duration-200 ease-out"
            style={{ width: `${safePct}%` }}
          />
        </div>
        <p className="text-[12.5px] font-medium text-muted">
          {label} <span className="tabular-nums">{safePct}%</span>
        </p>
      </div>
    </div>
  );
}

/** Clean pulsing skeleton cards for sheets and feeds while data loads. */
export function SkeletonLines({ rows = 3, label = 'Loading…' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-2 py-1" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-1.5 rounded-xl bg-chip p-3">
          <div className="h-3 w-2/5 animate-pulse rounded-full bg-line" />
          <div className="h-3.5 w-11/12 animate-pulse rounded-full bg-line" />
          {i === 0 && <div className="h-3.5 w-3/4 animate-pulse rounded-full bg-line" />}
        </div>
      ))}
    </div>
  );
}
