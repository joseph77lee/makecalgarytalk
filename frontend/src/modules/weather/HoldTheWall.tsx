import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { useWeather } from './store';
import { HOLD_MS, holdProgress, type Weather } from './weather';

/**
 * Hold the Wall on severe-weather days: press and hold for 10 seconds with the other residents.
 * The reward is a badge and a decoration (social), never Materials.
 */
export function HoldTheWall({ client, weather, signedIn }: { client: SupabaseClient; weather: Weather; signedIn: boolean }) {
  const holdWall = useWeather((s) => s.holdWall);
  const [progress, setProgress] = useState(0);
  const started = useRef<number | null>(null);
  const frame = useRef(0);
  const busy = useRef(false);

  const stop = () => {
    started.current = null;
    cancelAnimationFrame(frame.current);
    setProgress(0);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const start = () => {
    if (started.current !== null || busy.current) return;
    started.current = performance.now();
    const tick = () => {
      const p = holdProgress(started.current, performance.now());
      setProgress(p);
      if (p < 1) {
        frame.current = requestAnimationFrame(tick);
        return;
      }
      started.current = null;
      busy.current = true;
      holdWall(client)
        .then((n) => showToast(`You held the wall with ${n === 1 ? 'the fort' : `${n - 1} neighbours`}! A wall shield is on its way to your yard.`))
        .catch((e) => showToast(errorMessage(e)))
        .finally(() => {
          busy.current = false;
          setProgress(0);
        });
    };
    frame.current = requestAnimationFrame(tick);
  };

  const { wall } = weather;
  const reason = weather.condition ?? 'Storm';
  return (
    <section className="panel pointer-events-auto px-3 py-2.5" aria-label="Hold the Wall">
      <p className="text-[12px] text-muted">{reason} at the fort</p>
      <p className="text-[14px] font-semibold">
        {wall.mine ? `You held the wall today · ${wall.defenders} defender${wall.defenders === 1 ? '' : 's'}` : `Hold the Wall! ${wall.defenders} defender${wall.defenders === 1 ? '' : 's'} so far`}
      </p>
      {!wall.mine &&
        (signedIn ? (
          <button
            type="button"
            className="relative mt-2 w-full overflow-hidden rounded-xl bg-accent px-3 py-2 text-[14px] font-semibold text-on-accent select-none"
            onPointerDown={start}
            onPointerUp={stop}
            onPointerLeave={stop}
            onPointerCancel={stop}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                e.preventDefault();
                start();
              }
            }}
            onKeyUp={stop}
            onContextMenu={(e) => e.preventDefault()}
            aria-valuenow={Math.round(progress * 100)}
          >
            <i className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${progress * 100}%` }} aria-hidden="true" />
            <span className="relative">{progress > 0 ? `Hold… ${Math.ceil((1 - progress) * (HOLD_MS / 1000))} s` : 'Press and hold for 10 seconds'}</span>
          </button>
        ) : (
          <p className="mt-1 text-[12px] text-muted">Sign in on Home to join the defenders.</p>
        ))}
    </section>
  );
}
