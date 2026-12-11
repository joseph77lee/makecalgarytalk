/**
 * Road and village-land geometry as plain arrays (no three.js, unit-tested): strips laid on the
 * drawn ground (groundHeight) so they never sink under it, merged per asset key so the whole road
 * network is a few draw calls (requirement.md v2.3 §4.5).
 */
import type { DrawnRoad } from './layout';
import { roadStyle, seasonColour } from './roadAssets';
import { bankDistance, cityRiverY, groundHeight, inFortSquare, WATER_Y, type MapSeason, type Vec2 } from './scene';
import type { MapLine } from './cityData';

export interface StripMesh {
  positions: number[];
  colours: number[];
  indices: number[];
}

export const emptyMesh = (): StripMesh => ({ positions: [], colours: [], indices: [] });

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  // sRGB → linear, as three.js expects vertex colours.
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
}

/** Points along a polyline about `step` apart (keeping its corners). */
export function resample(points: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/**
 * A strip between two offsets from a polyline's centre line (left negative), at height y(x, z),
 * appended to the mesh with one colour.
 */
export function addStrip(mesh: StripMesh, points: Vec2[], from: number, to: number, y: (x: number, z: number) => number, colour: string, step = 1): void {
  const pts = resample(points, step);
  if (pts.length < 2) return;
  const [r, g, b] = rgb(colour);
  const base = mesh.positions.length / 3;
  for (let i = 0; i < pts.length; i++) {
    const [px, pz] = pts[Math.max(0, i - 1)];
    const [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(nx - px, nz - pz) || 1;
    const ox = -(nz - pz) / len;
    const oz = (nx - px) / len;
    const [x, z] = pts[i];
    for (const off of [from, to]) {
      const vx = x + ox * off;
      const vz = z + oz * off;
      mesh.positions.push(vx, y(vx, vz), vz);
      mesh.colours.push(r, g, b);
    }
    if (i > 0) {
      const a = base + (i - 1) * 2;
      mesh.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
}

/** On the drawn ground, `lift` above it. */
const onGround = (lift: number) => (x: number, z: number) => groundHeight(x, z) + lift;

/** One mesh per asset key for the roads of a season. */
export function roadMeshes(roads: DrawnRoad[], season: MapSeason, snow = season === 'winter' ? 1 : 0): Map<string, StripMesh> {
  const out = new Map<string, StripMesh>();
  for (const road of roads) {
    const style = roadStyle(road.key);
    const mesh = out.get(road.key) ?? emptyMesh();
    out.set(road.key, mesh);
    const h = road.width / 2;
    addStrip(mesh, road.points, -h, h, onGround(style.lift), seasonColour(style.colour, season, snow));
    if (style.ruts) {
      // Two wheel ruts, a little above the surface.
      const ruts = onGround(style.lift + 0.008);
      const rut = seasonColour(style.ruts, season, snow);
      addStrip(mesh, road.points, -h * 0.62, -h * 0.4, ruts, rut);
      addStrip(mesh, road.points, h * 0.4, h * 0.62, ruts, rut);
    }
  }
  return out;
}

export interface Crossing {
  lineId: string;
  /** Where the trail enters and leaves the water. */
  from: Vec2;
  to: Vec2;
  /** The water surface there. */
  y: number;
  /** The crossing by the fort over the Bow has a ferry landing beside its ford. */
  ferry: boolean;
}

/** How far into the water (bank distance) a trail must go to count as crossing it. */
export const FORD_DEPTH = 1.2;

/** Where the trails cross the rivers (fords; a ferry landing at the Bow by the fort). */
export function crossings(trails: MapLine[]): Crossing[] {
  const out: Crossing[] = [];
  for (const t of trails) {
    const pts = resample(t.points, 0.5);
    let start: Vec2 | null = null;
    let deepest = 0;
    for (let i = 0; i < pts.length; i++) {
      const bank = bankDistance(...pts[i]);
      const wet = bank < 0;
      if (wet && !start) {
        start = pts[Math.max(0, i - 1)];
        deepest = 0;
      }
      if (wet) deepest = Math.min(deepest, bank);
      if (!wet && start) {
        const end = pts[i];
        // A trail that only skims the bank is not a crossing.
        if (deepest > -FORD_DEPTH) {
          start = null;
          continue;
        }
        const [mx, mz] = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
        const y = inFortSquare(mx, mz) ? WATER_Y + 0.02 : cityRiverY(mx, mz) + 0.02;
        out.push({ lineId: t.id, from: start, to: end, y, ferry: false });
        start = null;
      }
    }
  }
  // The Edmonton Trail's first crossing is the Bow beside the fort.
  const bow = out.find((c) => c.lineId === 'edmonton' && Math.hypot(...c.from) < 60);
  if (bow) bow.ferry = true;
  return out;
}

/** A ford: a pale gravel strip across the water. */
export function fordMesh(list: Crossing[]): StripMesh {
  const mesh = emptyMesh();
  const style = roadStyle('road.fort.ford');
  for (const c of list) {
    const dx = c.to[0] - c.from[0];
    const dz = c.to[1] - c.from[1];
    const len = Math.hypot(dx, dz) || 1;
    const ext: Vec2[] = [
      [c.from[0] - (dx / len) * 0.6, c.from[1] - (dz / len) * 0.6],
      [c.to[0] + (dx / len) * 0.6, c.to[1] + (dz / len) * 0.6],
    ];
    addStrip(mesh, ext, -1.1, 1.1, () => c.y, style.colour.summer, 0.8);
  }
  return mesh;
}
