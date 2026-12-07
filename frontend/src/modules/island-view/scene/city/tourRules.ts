/**
 * Rules of the World Map's tourist map (requirement.md v1.62 §9), kept apart from the drawing so
 * they can be tested.
 */

/** Share of a community's free land filled with houses, by development level 0-4. */
export const TOUR_FILL = [0, 0.2, 0.4, 0.62, 0.82] as const;

/**
 * The enlarged places of a community (at most two) and their scale, by level: the Welcome sign at
 * 1, the Community Hall from 2, the community's distinctive place with the Hall at 3 (its
 * `feature`, chosen in towns.json so neighbours differ; else its first persona place), the
 * signature landmark with the Hall at 4 (only when the community has one; otherwise level 4 looks
 * like level 3). `keys` are the lot keys of the community's island plan (requirement v1.65 §9).
 */
export function heroesFor(level: number, keys: string[], feature: string | null = null): { key: string; scale: number }[] {
  const first = (pred: (key: string) => boolean) => keys.filter(pred).slice(0, 1);
  const landmark = first((key) => key.startsWith('landmark.'));
  const hall = first((key) => key === 'community-hall');
  if (level >= 4 && landmark.length) return [{ key: landmark[0]!, scale: 2 }, ...hall.map((key) => ({ key, scale: 1.1 }))];
  const own = feature && keys.includes(feature) ? [feature] : first((key) => key.startsWith('place.'));
  if (level >= 3) return [...hall.map((key) => ({ key, scale: 1.3 })), ...own.map((key) => ({ key, scale: 1.6 }))];
  if (level >= 2) return hall.map((key) => ({ key, scale: 1.4 }));
  if (level >= 1) return first((key) => key === 'welcome-sign').map((key) => ({ key, scale: 1.8 }));
  return [];
}

/**
 * Share of a community's houses that are apartment blocks: none far from downtown, more the
 * closer it is (`d` in map units from the downtown core, `reach` the distance where it stops).
 */
export function blockShare(d: number, reach: number): number {
  return Math.max(0, Math.min(0.55, 0.55 * (1 - d / reach)));
}

/** Height of a downtown block by its distance from the core: tall in the middle, lower outwards. */
export function blockHeight(d: number, core: number, jitter: number): number {
  const h = 0.95 - 0.28 * (d / core);
  return Math.max(0.16, Math.min(0.95, h)) * (0.75 + 0.5 * jitter);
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

/**
 * A test "is this map point within `margin` of a CTrain line?" for lines given in metres
 * (`unit` metres per map unit); segments are bucketed on a 2-unit grid, so a test checks only the
 * segments nearby. Houses and trees are never placed on the track.
 */
export function railTest(lines: { points: number[] }[], unit: number): (x: number, z: number, margin: number) => boolean {
  const CELL = 2;
  const grid = new Map<string, number[]>();
  for (const l of lines)
    for (let i = 0; i + 3 < l.points.length; i += 2) {
      const [ax, az, bx, bz] = [l.points[i]! / unit, l.points[i + 1]! / unit, l.points[i + 2]! / unit, l.points[i + 3]! / unit];
      for (let gx = Math.floor(Math.min(ax, bx) / CELL) - 1; gx <= Math.floor(Math.max(ax, bx) / CELL) + 1; gx++)
        for (let gz = Math.floor(Math.min(az, bz) / CELL) - 1; gz <= Math.floor(Math.max(az, bz) / CELL) + 1; gz++) {
          const key = `${gx},${gz}`;
          const list = grid.get(key) ?? [];
          list.push(ax, az, bx, bz);
          grid.set(key, list);
        }
    }
  return (x, z, margin) => {
    const segs = grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!segs) return false;
    for (let i = 0; i < segs.length; i += 4) {
      const [ax, az, bx, bz] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - t * dx, z - az - t * dz) < margin) return true;
    }
    return false;
  };
}
