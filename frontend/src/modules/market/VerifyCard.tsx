import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { checkLocation, fetchVerification, type Verification } from './market';

const DISMISS_PREFIX = 'mct.verifyCardDismissed.';

function readDismissed(userKey: string): boolean {
  try {
    return localStorage.getItem(`${DISMISS_PREFIX}${userKey}`) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(userKey: string, hidden: boolean): void {
  try {
    const key = `${DISMISS_PREFIX}${userKey}`;
    if (hidden) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Private mode: keep in-memory state only.
  }
}

/** The browser's position for one check; never kept after it is sent. */
function currentPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This browser cannot share a location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'Location permission was declined. Enable location access in your browser settings and try again.' : 'Could not get your location. Try again outdoors or with Wi-Fi enabled.')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

type Note = { kind: 'warning' | 'success'; title: string; body: string };

/**
 * Location verification (requirement.md v2.8 §13.2): check from inside your community on 3 different
 * Calgary days within 7 days. Only the community and the day are stored; the position is discarded
 * on the server after the check. Shown at the top of Market for unverified residents (dismissible);
 * verified residents instead see a compact green badge in the Market header.
 */
export function VerifyCard({
  client,
  communityName,
  userKey = 'visitor',
  onVerified,
}: {
  client: SupabaseClient;
  communityName?: string | null;
  userKey?: string;
  onVerified?: () => void;
}) {
  const [v, setV] = useState<Verification | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [dismissOverrides, setDismissOverrides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    fetchVerification(client)
      .then((x) => alive && setV(x))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client]);

  if (!v || !v.open || v.verified) return null;

  const dismissed = dismissOverrides[userKey] ?? readDismissed(userKey);
  const setDismissed = (hidden: boolean) => {
    writeDismissed(userKey, hidden);
    setDismissOverrides((prev) => ({ ...prev, [userKey]: hidden }));
  };
  const place = communityName ?? 'your community';

  const check = async () => {
    setBusy(true);
    setNote(null);
    try {
      const next = await checkLocation(client, await currentPosition());
      setV(next);
      if (next.newlyVerified) {
        showToast('You are a verified resident! You can now sell and swap.', 'reward');
        onVerified?.();
      } else if (next.inside === false) {
        setNote({
          kind: 'warning',
          title: `Outside ${place}`,
          body: `Your GPS check wasn’t inside ${place}. Try again when you are in ${place}, or update your community on Home.`,
        });
      } else {
        setNote({
          kind: 'success',
          title: `Day ${next.days.length} of ${next.daysNeeded} verified`,
          body: `Your location was confirmed inside ${place}. Come back on another Calgary day to continue.`,
        });
      }
    } catch (e) {
      setNote({
        kind: 'warning',
        title: 'Location check failed',
        body: errorMessage(e),
      });
    } finally {
      setBusy(false);
    }
  };

  if (dismissed) {
    return (
      <div className="panel flex items-center justify-between gap-2 px-3 py-2 text-xs">
        <span className="truncate text-muted">
          <b className="text-ink">Verify to sell &amp; swap</b> · {v.days.length}/{v.daysNeeded} days in {place}
        </span>
        <button type="button" onClick={() => setDismissed(false)} className="shrink-0 font-semibold text-accent underline">
          Verify
        </button>
      </div>
    );
  }

  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="Verified resident">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold">Become a verified resident</h2>
          <span className="text-[12px] text-muted">
            {v.days.length} / {v.daysNeeded} days inside {place}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Hide verification card"
          title="Hide"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-chip hover:text-ink"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <p className="text-[12.5px] text-muted">
        Check your location from inside <b className="text-ink">{place}</b> on {v.daysNeeded} different days within {v.windowDays} days to sell and swap. Only your community and the day are kept — never your coordinates.
      </p>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: v.daysNeeded }, (_, i) => (
          <i key={i} className={`h-1.5 flex-1 rounded-full ${i < v.days.length ? 'bg-accent' : 'bg-chip'}`} />
        ))}
      </div>
      <button
        type="button"
        disabled={busy || v.checkedToday || v.attemptsLeft <= 0}
        onClick={() => void check()}
        className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50"
      >
        {v.checkedToday ? 'Checked today — come back tomorrow' : busy ? 'Checking location…' : 'Check my location'}
      </button>
      {note && (
        <div
          role={note.kind === 'warning' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px] leading-snug ${
            note.kind === 'warning'
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200'
              : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <span className="mt-0.5 shrink-0 font-bold" aria-hidden="true">
            {note.kind === 'warning' ? '⚠' : '✓'}
          </span>
          <div className="min-w-0">
            <b className="block">{note.title}</b>
            <span>{note.body}</span>
          </div>
        </div>
      )}
    </section>
  );
}
