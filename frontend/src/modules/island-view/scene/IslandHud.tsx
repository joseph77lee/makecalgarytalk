import { useEffect, useRef, useState, type ReactNode } from 'react';
import { developmentLevel } from '../development';
import type { CommunityViewState } from '../types';
import { useIslandUi } from '../uiStore';
import { SoundToggle } from '../../sound';

/** Top bar: optional left slot (e.g. my profile), community name with its development level (§7.4), the labels menu. */
export function IslandHud({ state, left, right }: { state: CommunityViewState; left?: ReactNode; right?: ReactNode }) {
  const level = developmentLevel(state.buildings);

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-[35] flex items-start justify-between gap-2 p-3">
      <div className="pointer-events-auto flex w-10 shrink-0 justify-start">{left}</div>
      <div className="flex min-w-0 items-center gap-2 rounded-full bg-white/85 px-4 py-1.5 shadow-sm backdrop-blur">
        <span className="truncate text-sm font-bold text-slate-800">{state.communityName}</span>
        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700" title="Development level: grows with every new building">
          Lv {level}
        </span>
      </div>
      <div className="pointer-events-auto flex shrink-0 items-start gap-2">
      {right}
      <SoundToggle />
      <LabelsMenu />
      </div>
    </div>
  );
}

/**
 * The 💬 button opens two switches: building labels and speech bubbles. The button is crossed out
 * when both are off and faded when only one is.
 */
function LabelsMenu() {
  const labels = useIslandUi((u) => u.showBuildingLabels);
  const bubbles = useIslandUi((u) => u.showBubbles);
  const setLabels = useIslandUi((u) => u.setShowBuildingLabels);
  const setBubbles = useIslandUi((u) => u.setShowBubbles);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const none = !labels && !bubbles;
  const some = labels !== bubbles;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Labels and bubbles"
        title="Labels and bubbles"
        className={`pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-sm backdrop-blur transition-colors ${
          none ? 'bg-slate-800/75 text-white' : some ? 'bg-white/85 text-slate-400' : 'bg-white/85 text-slate-700'
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.4A8 8 0 1 1 21 12Z" />
          {none && <path d="M4 4l16 16" />}
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-40 w-52 rounded-2xl bg-white p-2 shadow-lg">
          <MenuSwitch icon="🏗️" label="Building labels" on={labels} onChange={setLabels} />
          <MenuSwitch icon="💬" label="Speech bubbles" on={bubbles} onChange={setBubbles} />
        </div>
      )}
    </div>
  );
}

function MenuSwitch({ icon, label, on, onChange }: { icon: string; label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm text-slate-700 active:bg-slate-50"
    >
      <span aria-hidden>{icon}</span>
      <span className="flex-1 font-semibold">{label}</span>
      <span className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-emerald-400' : 'bg-slate-300'}`} aria-hidden>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[1.125rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}
