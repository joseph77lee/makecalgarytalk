import * as THREE from 'three';

/**
 * Shared between the DOM compass and the rig inside the canvas (one map on screen). Changed only
 * in event handlers and frame callbacks, never during render.
 * - `heading`: the view's heading, written by the rig every frame.
 * - `turnTo`: a heading the rig eases the view to (compass tap: north; turn buttons and Q/E: ±45°).
 */
export const compassLink: { needle: HTMLDivElement | null; heading: number; turnTo: number | null } = { needle: null, heading: 0, turnTo: null };

/** One turn step of the buttons and keys. */
export const TURN_STEP = Math.PI / 4;

/** Heading of the view: 0 when looking north (camera south of its target), a quarter turn looking west. */
export function headingOf(camera: THREE.Vector3, target: THREE.Vector3): number {
  return Math.atan2(camera.x - target.x, camera.z - target.z);
}

/** An angle wrapped into (-π, π]. */
export function wrapAngle(a: number): number {
  const w = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  return w === -Math.PI ? Math.PI : w;
}

/** The heading to turn to: one step right (to face what is on the right) or left, from the current heading. */
export function turnTarget(heading: number, direction: 'left' | 'right'): number {
  return wrapAngle(heading + (direction === 'left' ? TURN_STEP : -TURN_STEP));
}

/** The change of heading this frame while easing toward `to` (always the short way round); null once there. */
export function turnStep(heading: number, to: number, dt: number): number | null {
  const left = wrapAngle(to - heading);
  if (Math.abs(left) < 0.002) return null;
  return left * Math.min(1, dt * 6);
}
