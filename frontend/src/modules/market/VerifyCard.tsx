import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { checkLocation, fetchVerification, type Verification } from './market';

/** The browser's position for one check; never kept after it is sent. */
function currentPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This browser cannot share a location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'Location permission was declined.' : 'Could not get your location. Try again outdoors.')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

/**
 * Location verification (requirement.md v2.6 §13.2): check from inside your community on 3 different
 * Calgary days within 7 days. Only the community and the day are stored; the position is discarded
 * on the server after the check.
 */
export function VerifyCard({ client, onVerified }: { client: SupabaseClient; onVerified?: () => void }) {
  const [v, setV] = useState<Verification | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetchVerification(client)
      .then((x) => alive && setV(x))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client]);
  if (!v || !v.open) return null;
  const check = async () => {
    setBusy(true);
    setNote(null);
    try {
      const next = await checkLocation(client, await currentPosition());
      setV(next);
      if (next.newlyVerified) {
        showToast('You are a verified resident! You can now sell and swap.', 'reward');
        onVerified?.();
      } else if (next.inside === false) setNote('That spot is outside your community. Check again from home or anywhere inside your community.');
      else setNote(`Checked for today (${next.days.length}/${next.daysNeeded}).`);
    } catch (e) {
      setNote(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="Verified resident">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">{v.verified ? 'Verified resident ✓' : 'Become a verified resident'}</h2>
        {!v.verified && (
          <span className="text-[12.5px] text-muted">
            {v.days.length} / {v.daysNeeded} days
          </span>
        )}
      </div>
      {v.verified ? (
        <p className="text-[12.5px] text-muted">Your location was checked inside your community. You can sell and swap.</p>
      ) : (
        <>
          <p className="text-[12.5px] text-muted">
            Check your location from inside your community on {v.daysNeeded} different days within {v.windowDays} days. Only your community and the day are kept, never where you were.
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
            {v.checkedToday ? 'Checked today — come back tomorrow' : busy ? 'Checking…' : 'Check my location'}
          </button>
        </>
      )}
      {note && (
        <p className="text-[12.5px]" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
