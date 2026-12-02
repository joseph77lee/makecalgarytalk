import { useCallback, useEffect, useRef, useState } from 'react';
import { formatCountdown, msUntil, useNow } from '../common';
import { energyShown } from './actionQueue';
import { useDailyActions } from './liveStore';
import { helpState } from './helpRule';
import { projectIcon } from './projectIcons';

/**
 * Bottom action bar: energy, the active projects, tap to help (requirement.md §8, §10.2). A new
 * player first sees only the Welcome sign tutorial (v1.55 §7.6d): 3 free helps raise it.
 * `highlightKey`: a construction picked on the build map ("Help build it today", §7.6a) glows.
 */
export function ActionBar({ highlightKey = null }: { highlightKey?: string | null } = {}) {
  const server = useDailyActions((s) => s.server);
  const queue = useDailyActions((s) => s.queue);
  const act = useDailyActions((s) => s.act);
  const actTutorial = useDailyActions((s) => s.actTutorial);
  const now = useNow(30_000);
  // More cards to the right: the edge fades and a "›" shows until the row is scrolled to its end.
  const rowRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const updateMore = useCallback(() => {
    const row = rowRef.current;
    setMore(!!row && row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
  }, []);
  const cardCount = server?.projects.length ?? 0;
  useEffect(() => {
    updateMore();
    window.addEventListener('resize', updateMore);
    return () => window.removeEventListener('resize', updateMore);
  }, [cardCount, updateMore]);
  if (!server || !queue) return null;

  const energy = energyShown(queue);
  const viewOnly = !server.me?.member;
  const resetIn = formatCountdown(msUntil(new Date(server.next_day_start), now));
  const tutorial = server.me?.member ? (server.me.tutorial_project ?? null) : null;

  if (tutorial) {
    const left = tutorial.required - tutorial.progress;
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="pointer-events-auto w-full max-w-xl rounded-3xl bg-white/90 p-2.5 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={actTutorial}
            aria-label={`${tutorial.title}: help ${left} more ${left === 1 ? 'time' : 'times'}`}
            className="flex w-full items-center gap-3 rounded-2xl bg-amber-50 p-3 text-left ring-2 ring-amber-300 transition active:scale-[0.98]"
          >
            <span className="text-3xl" aria-hidden>
              {projectIcon(tutorial.building_key)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-slate-800">{tutorial.title}</span>
              <span className="block text-xs text-slate-600">Tap to help build it</span>
            </span>
            <span className="flex gap-1" aria-hidden>
              {Array.from({ length: tutorial.required }, (_, i) => (
                <span key={i} className={`flex h-7 w-7 items-center justify-center rounded-full text-sm ${i < tutorial.progress ? 'bg-emerald-400 text-white' : 'animate-pulse bg-amber-300'}`}>
                  {i < tutorial.progress ? '✓' : '⚡'}
                </span>
              ))}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto w-full max-w-xl rounded-3xl bg-white/90 p-2.5 shadow-lg backdrop-blur">
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="flex items-center gap-1" aria-label={`Energy ${energy} of ${queue.energyMax}`}>
            {Array.from({ length: queue.energyMax }, (_, i) => (
              <span
                key={i}
                className={`flex h-6 w-6 items-center justify-center rounded-full text-sm transition-all duration-300 ${
                  i < energy ? 'scale-100 bg-amber-300' : 'scale-90 bg-slate-200 grayscale'
                }`}
              >
                ⚡
              </span>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            {energy > 0 ? (viewOnly ? `Help ${server.community.name}` : 'Tap a project to help') : `New energy in ${resetIn}`}
          </span>
        </div>
        {/* up to 5 constructions (3 starter steps + one per other track): with more than 3 the 4th card
            peeks in and the edge shows "›", so it is clear the row scrolls sideways */}
        <div className="relative">
        <div ref={rowRef} onScroll={updateMore} className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-0.5" aria-label="Constructions">
          {server.projects.map((p, i) => {
            const mine = queue.today[p.id] ?? 0;
            const waiting = queue.pending.filter((x) => x.projectId === p.id).length;
            const pct = Math.round((Math.min(p.progress, p.required) / p.required) * 100);
            const state = helpState(server, { ...p, today: Math.max(p.today ?? 0, mine + waiting) });
            const off = energy === 0 || state !== 'open';
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => act(i)}
                aria-disabled={off}
                data-highlight={highlightKey === p.building_key || undefined}
                className={`group flex ${cardCount > 3 ? 'w-[27%] min-w-[5.75rem]' : 'w-[31.5%] min-w-[6.5rem]'} shrink-0 snap-start flex-col gap-1 rounded-2xl bg-slate-50 p-2 text-left transition active:scale-95 ${
                  off ? 'opacity-60' : ''
                } ${highlightKey === p.building_key ? 'animate-pulse ring-2 ring-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.8)]' : ''}`}
              >
                <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-slate-700">
                  <span aria-hidden>{projectIcon(p.building_key)}</span>
                  <span className="truncate">{p.title}</span>
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <span className="block h-full rounded-full bg-emerald-400 transition-[width] duration-700" style={{ width: `${pct}%` }} />
                </span>
                <span className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                  {state === 'done_today' ? (
                    <span className="font-semibold text-emerald-700">✓ Done for today ☀️</span>
                  ) : state === 'residents' ? (
                    <span>🏠 Residents</span>
                  ) : state === 'link' ? (
                    <span>🔗 Link account</span>
                  ) : (
                    <span>
                      {p.progress}/{p.required}
                    </span>
                  )}
                  {state === 'open' && mine + waiting > 0 && (
                    <span className="rounded-full bg-emerald-100 px-1.5 font-semibold text-emerald-700" title="Shows on the bar tomorrow">
                      +{mine + waiting}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
          {more && (
            <div className="pointer-events-none absolute inset-y-0 -right-1 flex w-9 items-center justify-end bg-gradient-to-l from-white/95 to-transparent pr-0.5">
              <button
                type="button"
                aria-label="More places"
                onClick={() => rowRef.current?.scrollBy({ left: rowRef.current.clientWidth * 0.7, behavior: 'smooth' })}
                className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full bg-white text-lg font-bold leading-none text-slate-600 shadow"
              >
                ›
              </button>
            </div>
          )}
        </div>
        <p className="mt-1.5 px-1 text-center text-[10px] text-slate-400">Today's help shows in the community tomorrow ☀️</p>
      </div>
    </div>
  );
}
