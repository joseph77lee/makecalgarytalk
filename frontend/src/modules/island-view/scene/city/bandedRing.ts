/**
 * A polygon ring prepared for fast point-in-polygon tests (M32): its edges are sorted into
 * horizontal bands, so a test casts its ray only across the edges of the point's band instead of
 * the whole ring (rivers and lakes have thousands of points). Same answer as testing every edge.
 */
export interface BandedRing {
  /** Bounds: minX, minY, maxX, maxY. */
  b: [number, number, number, number];
  y0: number;
  bandH: number;
  /** Per band: edges as flat [xi, yi, xj, yj, ...]. */
  bands: Float64Array[];
}

export function bandRing(r: number[], bandCount = Math.max(1, Math.min(256, Math.round(r.length / 16)))): BandedRing {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    minX = Math.min(minX, r[i]!);
    maxX = Math.max(maxX, r[i]!);
    minY = Math.min(minY, r[i + 1]!);
    maxY = Math.max(maxY, r[i + 1]!);
  }
  const bandH = Math.max(1e-9, (maxY - minY) / bandCount);
  const lists: number[][] = Array.from({ length: bandCount }, () => []);
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    const lo = Math.max(0, Math.floor((Math.min(yi, yj) - minY) / bandH));
    const hi = Math.min(bandCount - 1, Math.floor((Math.max(yi, yj) - minY) / bandH));
    for (let k = lo; k <= hi; k++) lists[k]!.push(xi, yi, xj, yj);
  }
  return { b: [minX, minY, maxX, maxY], y0: minY, bandH, bands: lists.map((l) => Float64Array.from(l)) };
}

/** Even-odd test, like casting a ray across every edge of the ring. */
export function inBandedRing(g: BandedRing, x: number, y: number): boolean {
  if (x < g.b[0] || x > g.b[2] || y < g.b[1] || y > g.b[3]) return false;
  const k = Math.min(g.bands.length - 1, Math.max(0, Math.floor((y - g.y0) / g.bandH)));
  const e = g.bands[k]!;
  let hit = false;
  for (let i = 0; i < e.length; i += 4) {
    const xi = e[i]!, yi = e[i + 1]!, xj = e[i + 2]!, yj = e[i + 3]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
