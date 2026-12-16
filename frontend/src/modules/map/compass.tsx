/**
 * The compass (requirement.md v2.2 §4.2): a DOM needle that follows the camera's heading every
 * frame through a ref (no React state per frame), a tap that turns the view back to north, and
 * turn buttons (and the Q / E keys) for full rotation without a right mouse button or two fingers.
 */
import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { compassLink, headingOf, turnStep, turnTarget } from './compassLink';
import { useMapData } from './mapStore';

type Controls = { target: THREE.Vector3 };
const UP = new THREE.Vector3(0, 1, 0);

/** Inside the canvas: moves the needle and runs the eased turns. */
export function CompassRig() {
  const offset = useRef(new THREE.Vector3());
  useFrame((state, dt) => {
    const controls = state.controls as unknown as Controls | null;
    const l = compassLink;
    if (!controls) return;
    const t = controls.target;
    let heading = headingOf(state.camera.position, t);
    if (l.turnTo !== null) {
      // Turn around the target at the same height and distance.
      const step = turnStep(heading, l.turnTo, dt);
      if (step === null) l.turnTo = null;
      else {
        offset.current.subVectors(state.camera.position, t).applyAxisAngle(UP, step);
        state.camera.position.copy(t).add(offset.current);
        state.camera.lookAt(t);
        heading += step;
      }
    }
    l.heading = heading;
    // North on screen turns opposite to the view's heading.
    if (l.needle) l.needle.style.transform = `rotate(${heading.toFixed(4)}rad)`;
  });
  return null;
}

const turn = (direction: 'left' | 'right') => {
  compassLink.turnTo = turnTarget(compassLink.turnTo ?? compassLink.heading, direction);
};

const turnButton = 'pointer-events-auto grid size-10 place-items-center rounded-full border border-ink/25 bg-panel text-ink shadow-md';

/** The compass button (tap to face north) with turn-left / turn-right and label toggle buttons under it. */
export function Compass() {
  const showLabels = useMapData((s) => s.showLabels);
  const toggleLabels = useMapData((s) => s.toggleLabels);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      if (e.key === 'q' || e.key === 'Q') turn('left');
      if (e.key === 'e' || e.key === 'E') turn('right');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    // Top right beside the top card on wide screens; on phones the top card spans the width and
    // grows (weather line, Hold the Wall), so the compass sits bottom right above the navigation.
    <div className="pointer-events-none fixed right-3 bottom-[calc(max(10px,env(safe-area-inset-bottom))+128px)] z-20 flex flex-col items-center gap-1.5 min-[520px]:top-[max(196px,calc(env(safe-area-inset-top)+184px))] min-[520px]:bottom-auto">
      <button
        type="button"
        aria-label="Compass: face north"
        onClick={() => {
          compassLink.turnTo = 0;
        }}
        className="pointer-events-auto grid size-16 place-items-center rounded-full border-2 border-ink/25 bg-panel shadow-lg"
      >
        <div
          ref={(el) => {
            compassLink.needle = el;
          }}
          className="relative size-14"
        >
          <span className="absolute left-1/2 top-0 -translate-x-1/2 text-[13px] font-extrabold leading-none text-accent">N</span>
          <span className="absolute right-0.5 top-1/2 -translate-y-1/2 text-[11px] font-bold leading-none text-ink">E</span>
          <span className="absolute bottom-0 left-1/2 -translate-x-1/2 text-[11px] font-bold leading-none text-ink">S</span>
          <span className="absolute left-0.5 top-1/2 -translate-y-1/2 text-[11px] font-bold leading-none text-ink">W</span>
          <svg viewBox="0 0 24 24" className="absolute inset-3" aria-hidden="true">
            <path d="M12 2 L15 12 L12 11 L9 12 Z" fill="var(--color-accent, #b5322a)" />
            <path d="M12 22 L15 12 L12 13 L9 12 Z" fill="currentColor" opacity="0.45" />
          </svg>
        </div>
      </button>
      <div className="flex gap-1.5">
        <button type="button" aria-label="Turn the view left (Q)" title="Turn left (Q)" onClick={() => turn('left')} className={turnButton}>
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: 'scaleX(-1)' }}>
            <path d="M20 12a8 8 0 1 1-2.6-5.9" />
            <path d="M20 3v5h-5" />
          </svg>
        </button>
        <button type="button" aria-label="Turn the view right (E)" title="Turn right (E)" onClick={() => turn('right')} className={turnButton}>
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 12a8 8 0 1 1-2.6-5.9" />
            <path d="M20 3v5h-5" />
          </svg>
        </button>
      </div>
      <button
        type="button"
        aria-label={showLabels ? 'Hide map labels' : 'Show map labels'}
        aria-pressed={showLabels}
        title={showLabels ? 'Hide building labels' : 'Show building labels'}
        onClick={toggleLabels}
        className={`pointer-events-auto flex min-h-9 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-semibold shadow-md ${
          showLabels ? 'border-accent/50 bg-panel text-ink' : 'border-ink/20 bg-panel/80 text-muted'
        }`}
      >
        <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <circle cx="7" cy="7" r="1.2" fill="currentColor" />
          {!showLabels && <path d="M3 21L21 3" />}
        </svg>
        Labels
      </button>
    </div>
  );
}
