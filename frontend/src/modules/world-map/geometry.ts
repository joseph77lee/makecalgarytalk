/**
 * World Map geometry (pure, tested): shapes in metres (x east, y south), point-in-polygon, icon
 * placement inside each community and the screen transform.
 */

export interface MapCommunity {
  code: string;
  name: string;
  /** m² */
  area: number;
  /** A point well inside the community (labels, the main icon). */
  label: [number, number];
  /** Flat [x0, y0, x1, y1, …] rings in metres. */
  rings: number[][];
}

/** CTrain lines and stations in the same metres (requirement.md §7.9). */
export interface MapCtrain {
  lines: { line: string; colour: string; points: number[] }[];
  stations: { name: string; at: [number, number]; lines: string[] }[];
}

export interface MapShapes {
  width: number;
  height: number;
  communities: MapCommunity[];
  ctrain?: MapCtrain;
}

/** The CTrain part of the map file, or none when it is missing or malformed (the map still works). */
export function mapCtrain(v: unknown): MapCtrain | null {
  const c = (v as { ctrain?: unknown } | null)?.ctrain as Record<string, unknown> | undefined;
  if (!c || !Array.isArray(c.lines) || !Array.isArray(c.stations)) return null;
  const linesOk = c.lines.every(
    (l) => typeof l?.line === 'string' && typeof l?.colour === 'string' && Array.isArray(l?.points) && l.points.length >= 4 && l.points.length % 2 === 0,
  );
  const stationsOk = c.stations.every((st) => typeof st?.name === 'string' && Array.isArray(st?.at) && st.at.length === 2 && Array.isArray(st?.lines));
  return linesOk && stationsOk ? (c as unknown as MapCtrain) : null;
}

export function isShapes(v: unknown): v is MapShapes {
  const o = v as Record<string, unknown> | null;
  return (
    !!o &&
    typeof o.width === 'number' &&
    typeof o.height === 'number' &&
    Array.isArray(o.communities) &&
    o.communities.every(
      (c) =>
        typeof c?.code === 'string' &&
        typeof c?.name === 'string' &&
        typeof c?.area === 'number' &&
        Array.isArray(c?.label) &&
        Array.isArray(c?.rings) &&
        (c.rings as unknown[]).every((r) => Array.isArray(r) && (r as unknown[]).length >= 6),
    )
  );
}

export function inRing(ring: number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i]!, yi = ring[i + 1]!, xj = ring[j]!, yj = ring[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export function inCommunity(c: MapCommunity, x: number, y: number): boolean {
  return c.rings.some((r) => inRing(r, x, y));
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bbox(c: MapCommunity): Box {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const r of c.rings)
    for (let i = 0; i < r.length; i += 2) {
      b.minX = Math.min(b.minX, r[i]!);
      b.maxX = Math.max(b.maxX, r[i]!);
      b.minY = Math.min(b.minY, r[i + 1]!);
      b.maxY = Math.max(b.maxY, r[i + 1]!);
    }
  return b;
}

/** The community under a map point, or null (smallest first if outlines overlap). */
export function communityAt(list: { c: MapCommunity; box: Box }[], x: number, y: number): MapCommunity | null {
  let best: MapCommunity | null = null;
  for (const { c, box } of list) {
    if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
    if (inCommunity(c, x, y) && (!best || c.area < best.area)) best = c;
  }
  return best;
}



