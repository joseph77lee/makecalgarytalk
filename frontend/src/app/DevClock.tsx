/**
 * Development only: a clock to run the map's day quickly (PLAN M14I). Open the app with `?clock` (or
 * `?clock=18:30`): the slider sets the time of day, Play runs a whole day in about four minutes. It
 * moves only the light and the NPCs' day; nothing is sent to the server.
 */
import { useEffect, useState } from 'react';
import { DAY, type DevClock } from './useDevClock';

const label = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

export function DevClockPanel({ clock, part }: { clock: DevClock; part: string }) {
  const [playing, setPlaying] = useState(false);
  const { minutes, set } = clock;
  useEffect(() => {
    if (!playing || minutes === null) return;
    const id = window.setTimeout(() => set(minutes + 6), 1000);
    return () => window.clearTimeout(id);
  }, [playing, minutes, set]);
  if (minutes === null) return null;
  return (
    <div className="fixed left-1/2 top-2 z-50 flex w-[min(92vw,26rem)] -translate-x-1/2 items-center gap-2 rounded-xl bg-panel-solid px-3 py-2 text-sm text-ink shadow-lg">
      <button type="button" className="rounded-lg bg-ink px-2 py-1 text-on-ink" onClick={() => setPlaying(!playing)}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <input className="min-w-0 flex-1" type="range" min={0} max={DAY - 1} step={5} value={minutes} aria-label="Time of day" onChange={(e) => set(Number(e.target.value))} />
      <span className="whitespace-nowrap tabular-nums">
        {label(minutes)} · {part}
      </span>
    </div>
  );
}
