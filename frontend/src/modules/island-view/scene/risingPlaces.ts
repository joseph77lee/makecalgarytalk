import type { PlacedObject } from '../layout';

/** Seconds before the first place starts rising (the sign's celebration goes first). */
export const RISE_FIRST_S = 0.6;
/** Seconds between two places starting to rise. */
export const RISE_GAP_S = 0.35;
/** Seconds one place takes to rise. */
export const RISE_S = 0.9;

/** The place a drawn object stands for (construction sites, buildings, ready silhouettes), or null. */
export function placeKey(o: PlacedObject): string | null {
  return 'buildingKey' in o && typeof o.buildingKey === 'string' ? o.buildingKey : null;
}

/** Every place drawn on the island now. */
export function placeKeys(objects: PlacedObject[]): Set<string> {
  const keys = new Set<string>();
  for (const o of objects) {
    const k = placeKey(o);
    if (k) keys.add(k);
  }
  return keys;
}

/**
 * Places that appeared since `before` (requirement.md v1.60 §7.6d: after the Welcome sign
 * tutorial the places neighbours already built or are building rise from the ground one after
 * another), with the delay (s) at which each one starts rising: nearest to `from` (the Welcome
 * sign) first. A place that only changed form (a construction site that became its building)
 * keeps its key and does not rise.
 */
export function risingPlaces(before: Set<string>, objects: PlacedObject[], from: { x: number; z: number }): Map<string, number> {
  const fresh = objects
    .filter((o) => {
      const k = placeKey(o);
      return k !== null && !before.has(k);
    })
    .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z) || a.id.localeCompare(b.id));
  return new Map(fresh.map((o, i) => [o.id, RISE_FIRST_S + i * RISE_GAP_S]));
}

/** Two key sets hold the same places. */
export function sameKeys(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}
