/**
 * Map labels as plain DOM over the canvas (requirement.md v2.1 §4.2: HTML overlays, never 3D
 * text). One layer outside the canvas renders the labels; one component inside the canvas projects
 * their anchors each frame and moves them through refs (no React state per frame). This replaces
 * drei's Html, which mounts a React root per label and unmounted them mid-render under React 19.
 */
import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { insideX } from './labelPlace';

export interface MapLabel {
  id: string;
  /** World position of the label's bottom centre. */
  at: [number, number, number];
  content: ReactNode;
  /** Takes taps (e.g. the fort's speech bubble); other labels let taps through to the map. */
  interactive?: boolean;
  /** Hidden when the camera is farther than this from its target (settlement details at city zoom). */
  maxDistance?: number;
  /** Slides sideways to stay whole on the screen while its anchor is in view or just past the side (speech bubbles). */
  keepInside?: boolean;
}

/** Shared between the DOM layer and the projector inside the canvas. */
export type LabelRefs = Map<string, HTMLDivElement>;

export function LabelLayer({ labels, refs }: { labels: MapLabel[]; refs: React.RefObject<LabelRefs> }) {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden={false}>
      {labels.map((l) => (
        <div
          key={l.id}
          ref={(el) => {
            if (el) refs.current?.set(l.id, el);
            else refs.current?.delete(l.id);
          }}
          className={`absolute left-0 top-0 ${l.interactive ? 'pointer-events-auto' : ''}`}
          style={{ display: 'none' }}
        >
          {l.content}
        </div>
      ))}
    </div>
  );
}

/** Inside the canvas: projects each label anchor to the screen every frame. */
export function LabelProjector({ labels, refs }: { labels: MapLabel[]; refs: React.RefObject<LabelRefs> }) {
  const v = useRef(new THREE.Vector3());
  /** Each kept-inside label's width, measured once (a new bubble is a new element). */
  const widths = useRef(new WeakMap<HTMLDivElement, number>());
  useFrame(({ camera, size, controls }) => {
    const target = (controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    const distance = target ? camera.position.distanceTo(target) : 0;
    for (const l of labels) {
      const el = refs.current?.get(l.id);
      if (!el) continue;
      v.current.set(l.at[0], l.at[1], l.at[2]).project(camera);
      const near = l.maxDistance === undefined || distance <= l.maxDistance;
      const on = near && v.current.z < 1 && Math.abs(v.current.x) < 1.15 && Math.abs(v.current.y) < 1.15;
      el.style.display = on ? '' : 'none';
      if (on) {
        let x = (v.current.x * 0.5 + 0.5) * size.width;
        if (l.keepInside) {
          const width = widths.current.get(el) ?? el.offsetWidth;
          if (width > 0) widths.current.set(el, width);
          x = insideX(x, width, size.width);
        }
        const y = (-v.current.y * 0.5 + 0.5) * size.height;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    }
  });
  return null;
}
