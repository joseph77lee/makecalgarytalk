import { useState } from 'react';
import { dayPhase, formatCountdown, msUntil, useNow, useServerTime } from '../modules/common';

/**
 * Development only (never in production builds): shows the server time values the client
 * receives (requirement.md v2.0 §15.1) so they can be checked on screen.
 */
export function DevPanel() {
  const [open, setOpen] = useState(false);
  const { value, offsetMs, error } = useServerTime();
  const now = useNow(1_000);
  const serverNow = new Date(now.getTime() + offsetMs);

  return (
    <div className="fixed right-3 top-[max(12px,env(safe-area-inset-top))] z-50 max-w-[calc(100vw-24px)] text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="ml-auto block rounded-full border border-line bg-panel px-3 py-1 font-semibold shadow backdrop-blur-md"
      >
        Dev
      </button>
      {open && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border border-line bg-panel p-3 shadow-lg backdrop-blur-md">
          {error && <dd className="col-span-2 text-accent">{error}</dd>}
          {value && (
            <>
              <dt className="text-muted">Calgary day</dt>
              <dd data-testid="dev-calgary-day">{value.calgaryDay}</dd>
              <dt className="text-muted">Season</dt>
              <dd data-testid="dev-season">{value.season}</dd>
              <dt className="text-muted">Phase now</dt>
              <dd data-testid="dev-phase">{dayPhase(serverNow, value.sunrise, value.sunset)}</dd>
              <dt className="text-muted">Sunrise</dt>
              <dd>{value.sunrise.toISOString()}</dd>
              <dt className="text-muted">Sunset</dt>
              <dd>{value.sunset.toISOString()}</dd>
              <dt className="text-muted">Next day in</dt>
              <dd>{formatCountdown(msUntil(value.nextDayStart, serverNow))}</dd>
              <dt className="text-muted">Clock offset</dt>
              <dd>{Math.round(offsetMs)} ms</dd>
            </>
          )}
        </dl>
      )}
    </div>
  );
}
