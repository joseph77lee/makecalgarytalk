/**
 * Rules of the World Map's tourist map (requirement.md v1.62 §9), kept apart from the drawing so
 * they can be tested.
 */

/** Share of a community's free land filled with houses, by development level 0-4. */
export const TOUR_FILL = [0, 0.2, 0.4, 0.62, 0.82] as const;

/**
 * The enlarged places of a community (at most two) and their scale, by level: the Welcome sign at
 * 1, the Community Hall from 2, one persona place at 3, the signature landmark with the Hall at 4
 * (only when the community has one; otherwise level 4 looks like level 3). `keys` are the lot keys
 * of the community's island plan.
 */
export function heroesFor(level: number, keys: string[]): { key: string; scale: number }[] {
  const first = (pred: (key: string) => boolean) => keys.filter(pred).slice(0, 1);
  const landmark = first((key) => key.startsWith('landmark.'));
  const hall = first((key) => key === 'community-hall');
  if (level >= 4 && landmark.length) return [{ key: landmark[0]!, scale: 2 }, ...hall.map((key) => ({ key, scale: 1.1 }))];
  if (level >= 3) return [...hall.map((key) => ({ key, scale: 1.3 })), ...first((key) => key.startsWith('place.')).map((key) => ({ key, scale: 1.6 }))];
  if (level >= 2) return hall.map((key) => ({ key, scale: 1.4 }));
  if (level >= 1) return first((key) => key === 'welcome-sign').map((key) => ({ key, scale: 1.8 }));
  return [];
}

/** Pushes each circle (centre, radius) away from the ones before it until none overlap them. */
export function nudgeApart(spots: { at: [number, number]; r: number }[]): { at: [number, number]; r: number }[] {
  const out = spots.map((s) => ({ at: [...s.at] as [number, number], r: s.r }));
  for (let i = 1; i < out.length; i++)
    for (let j = 0; j < i; j++) {
      const a = out[i]!, b = out[j]!;
      let dx = a.at[0] - b.at[0], dz = a.at[1] - b.at[1];
      const dist = Math.hypot(dx, dz);
      if (dist >= a.r + b.r) continue;
      if (dist < 1e-2) [dx, dz] = [1, 0];
      const push = (a.r + b.r - dist) / Math.hypot(dx, dz);
      a.at = [a.at[0] + dx * push, a.at[1] + dz * push];
    }
  return out;
}
