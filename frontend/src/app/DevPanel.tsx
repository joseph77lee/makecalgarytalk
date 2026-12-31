import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { switchDevUser, useAccount, type DevChoice } from '../modules/accounts';
import { dayPhase, formatCountdown, msUntil, useNow, useServerTime } from '../modules/common';

const USERS: { choice: DevChoice; label: string }[] = [
  { choice: '1', label: 'Ann' },
  { choice: '2', label: 'Ben' },
  { choice: 'visitor', label: 'Visitor' },
];

/**
 * Development only (never in production builds): shows the server time values the client
 * receives (requirement.md v2.0 §15.1) so they can be checked on screen.
 */
export function DevPanel({ client, place = 'bottom-[calc(max(10px,env(safe-area-inset-bottom))+76px)] right-3' }: { client: SupabaseClient; place?: string }) {
  const [open, setOpen] = useState(false);
  const { value, offsetMs, error } = useServerTime();
  const now = useNow(1_000);
  const serverNow = new Date(now.getTime() + offsetMs);
  const who = useAccount((st) => (st.status === 'signedIn' ? (st.profile?.displayName ?? '…') : st.status === 'loading' ? '…' : 'Visitor'));

  return (
    <div className={`fixed ${place} z-30 max-w-[calc(100vw-24px)] text-xs`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="ml-auto block min-h-[34px] rounded-full border border-line bg-panel px-3 text-[13px] font-semibold backdrop-blur-md"
      >
        Dev · {who}
      </button>
      {open && (
        <dl className="panel mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 p-3">
          <dt className="text-muted">Test as</dt>
          <dd className="flex flex-wrap gap-1">
            {USERS.map((u) => (
              <button
                key={u.choice}
                type="button"
                onClick={() => void switchDevUser(client, u.choice)}
                aria-pressed={who === u.label}
                className={`rounded-full border px-2.5 py-1 font-semibold ${who === u.label ? 'border-transparent bg-ink text-on-ink dark:text-black' : 'border-line bg-chip'}`}
              >
                {u.label}
              </button>
            ))}
          </dd>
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
