/**
 * The compass (requirement.md v2.2 §4.2): a DOM needle that follows the camera's heading every
 * frame through a ref (no React state per frame), and a tap that turns the view back to north.
 */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { compassLink, headingOf } from './compassLink';

type Controls = { target: THREE.Vector3 };

/** Inside the canvas: moves the needle and runs the turn back to north. */
export function CompassRig() {
  const offset = useRef(new THREE.Vector3());
  useFrame((state, dt) => {
    const controls = state.controls as unknown as Controls | null;
    const l = compassLink;
    if (!controls) return;
    const t = controls.target;
    let heading = headingOf(state.camera.position, t);
    if (l.turnNorth) {
      // Turn around the target at the same height and distance, easing to heading 0.
      const step = -heading * Math.min(1, dt * 5);
      offset.current.subVectors(state.camera.position, t).applyAxisAngle(new THREE.Vector3(0, 1, 0), step);
      state.camera.position.copy(t).add(offset.current);
      state.camera.lookAt(t);
      heading += step;
      if (Math.abs(heading) < 0.002) l.turnNorth = false;
    }
    // North on screen turns opposite to the view's heading.
    if (l.needle) l.needle.style.transform = `rotate(${heading.toFixed(4)}rad)`;
  });
  return null;
}

/** The compass button: N/E/S/W around a needle; tap to face north. */
export function Compass() {
  return (
    <button
      type="button"
      aria-label="Compass: turn the map to face north"
      onClick={() => {
        compassLink.turnNorth = true;
      }}
      className="pointer-events-auto fixed right-3 top-[max(196px,calc(env(safe-area-inset-top)+184px))] z-10 grid size-14 place-items-center rounded-full border border-line bg-panel/90 shadow-md"
    >
      <div
        ref={(el) => {
          compassLink.needle = el;
        }}
        className="relative size-12"
      >
        <span className="absolute left-1/2 top-0 -translate-x-1/2 text-[11px] font-extrabold leading-none text-accent">N</span>
        <span className="absolute right-0.5 top-1/2 -translate-y-1/2 text-[9px] font-bold leading-none text-muted">E</span>
        <span className="absolute bottom-0 left-1/2 -translate-x-1/2 text-[9px] font-bold leading-none text-muted">S</span>
        <span className="absolute left-0.5 top-1/2 -translate-y-1/2 text-[9px] font-bold leading-none text-muted">W</span>
        <svg viewBox="0 0 24 24" className="absolute inset-3" aria-hidden="true">
          <path d="M12 2 L15 12 L12 11 L9 12 Z" fill="var(--color-accent, #b5322a)" />
          <path d="M12 22 L15 12 L12 13 L9 12 Z" fill="currentColor" opacity="0.45" />
        </svg>
      </div>
    </button>
  );
}
