/** Development only: the time of day set by `?clock` (see DevClock.tsx). */
import { useCallback, useEffect, useState } from 'react';

export const DAY = 24 * 60;

function startMinutes(): number | null {
  if (!import.meta.env.DEV) return null;
  const q = new URLSearchParams(window.location.search).get('clock');
  if (q === null) return null;
  const m = /^(\d{1,2}):?(\d{2})?$/.exec(q);
  return m ? Math.min(DAY - 1, Number(m[1]) * 60 + Number(m[2] ?? 0)) : 6 * 60;
}

export interface DevClock {
  /** Minutes since midnight, or null when the clock is not in use. */
  minutes: number | null;
  set: (minutes: number) => void;
}

export function useDevClock(): DevClock {
  const [minutes, setMinutes] = useState(startMinutes);
  const set = useCallback((m: number) => setMinutes(((m % DAY) + DAY) % DAY), []);
  const on = minutes !== null;
  useEffect(() => {
    if (!on) return;
    const w = window as unknown as { __clock?: (m: number) => void };
    w.__clock = set;
    return () => {
      delete w.__clock;
    };
  }, [on, set]);
  return { minutes, set };
}
