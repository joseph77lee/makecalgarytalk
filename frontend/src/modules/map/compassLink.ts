import * as THREE from 'three';

/**
 * Shared between the DOM compass and the rig inside the canvas (one map on screen). Changed only
 * in event handlers and frame callbacks, never during render.
 */
export const compassLink: { needle: HTMLDivElement | null; turnNorth: boolean } = { needle: null, turnNorth: false };

/** Heading of the view: 0 when looking north (camera south of its target), growing clockwise. */
export function headingOf(camera: THREE.Vector3, target: THREE.Vector3): number {
  return Math.atan2(camera.x - target.x, camera.z - target.z);
}
