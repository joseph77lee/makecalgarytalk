/**
 * Road and village-land geometry as plain arrays (no three.js, unit-tested): strips laid on the
 * drawn ground (groundHeight) so they never sink under it, merged per asset key so the whole road
 * network is a few draw calls (requirement.md v2.3 §4.5).
 */
import type { DrawnRoad } from './layout';
import { roadStyle } from './roadAssets';
import { bankDistance, bankDistanceExact, cityRiverY, groundHeight, inFortSquare, RIVERS, WATER_Y, type MapSeason, type Vec2 } from './scene';
import { smoothLine } from './network';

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

/** Is this point in water? Near the fort from the fine field; beyond it the map passes the drawn water mask. */
export type WetTest = (x: number, z: number) => boolean;
export const fieldWet: WetTest = (x, z) => bankDistance(x, z) < 0.05;

/**
 * Where a road lies and how much it is a ford: on the drawn ground, except where the ground dips
 * under a river — there it runs across at the water's surface as pale gravel (requirement v2.4
 * §4.5: rivers are forded in the Fort Era), easing in and out over a few units so it never steps.
 */
export type Surface = (x: number, z: number) => { y: number; ford: number };

export function roadSurface(lift: number, wet: WetTest = fieldWet): Surface {
  return (x, z) => {
    const g = groundHeight(x, z) + lift;
    if (inFortSquare(x, z)) {
      const w = WATER_Y + 0.035;
      return g < w ? { y: w, ford: 1 } : { y: g, ford: Math.max(0, Math.min(1, (w + 0.35 - g) / 0.35)) };
    }
    // Beyond the fort square: how much of the neighbourhood is drawn water (a soft ramp onto it).
    let n = 0;
    for (const [dx, dz] of RING) if (wet(x + dx, z + dz)) n++;
    const f = n / RING.length;
    if (f === 0) return { y: g, ford: 0 };
    const w = cityRiverY(x, z) + 0.035;
    return { y: g + (Math.max(g, w) - g) * Math.min(1, f * 1.6), ford: f };
  };
}
const RING: Vec2[] = [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6], [1.1, 1.1], [-1.1, 1.1], [1.1, -1.1], [-1.1, -1.1]];

/** One mesh per asset key for the roads of a season. */
/** Cheap smooth noise along a road (two sines): about -1..1. */
const wobble = (x: number, z: number, seed: number) => 0.6 * Math.sin(x * 0.83 + z * 0.37 + seed) + 0.4 * Math.sin(x * 0.29 - z * 0.91 + seed * 2.3);

/**
 * A road strip that looks made by people: its half-width wobbles a little along it (each side
 * differently), its colour varies with the same noise and darkens slightly at the edges, and both
 * ends are rounded (requirement v2.4 §4.5).
 */
export function addRoad(mesh: StripMesh, points: Vec2[], half: number, surface: Surface, colour: string, fordColour: string, step = 0.8, unevenness = 0.12): void {
  const pts = resample(points, step);
  if (pts.length < 2) return;
  const [r, g, b] = rgb(colour);
  const [fr, fg, fb] = rgb(fordColour);
  const across = [-1, -0.45, 0, 0.45, 1];
  const vertex = (x: number, z: number, edge: number) => {
    const shade = (1 + wobble(x * 0.35, z * 0.35, 1.7) * 0.06) * (1.03 - 0.07 * edge * edge);
    const s = surface(x, z);
    mesh.positions.push(x, s.y, z);
    mesh.colours.push((r + (fr - r) * s.ford) * shade, (g + (fg - g) * s.ford) * shade, (b + (fb - b) * s.ford) * shade);
    return mesh.positions.length / 3 - 1;
  };
  const width = (x: number, z: number, side: number) => half * (1 + unevenness * wobble(x, z, side > 0 ? 0 : 3.1));
  let prev: number[] = [];
  let first: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [px, pz] = pts[Math.max(0, i - 1)];
    const [nx, nz] = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(nx - px, nz - pz) || 1;
    const ox = -(nz - pz) / len;
    const oz = (nx - px) / len;
    const [x, z] = pts[i];
    const row = across.map((t) => {
      const w = width(x, z, t);
      return vertex(x + ox * t * w, z + oz * t * w, t);
    });
    if (i === 0) first = row;
    else for (let k = 0; k < row.length - 1; k++) mesh.indices.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
    prev = row;
  }
  // Rounded ends: a half-circle fan around each end point.
  const cap = (end: Vec2, before: Vec2, row: number[]) => {
    const dx = end[0] - before[0];
    const dz = end[1] - before[1];
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    const centre = row[2];
    let last = row[row.length - 1];
    const startAngle = Math.atan2(-fx, fz); // the right-hand side (+offset)
    for (let k = 1; k < 8; k++) {
      const a = startAngle - (Math.PI * k) / 8;
      const w = width(end[0], end[1], Math.cos(a) > 0 ? 1 : -1);
      const v = vertex(end[0] + Math.cos(a) * w * 0.98, end[1] + Math.sin(a) * w * 0.98, 1);
      mesh.indices.push(centre, last, v);
      last = v;
    }
    mesh.indices.push(centre, last, row[0]);
  };
  cap(pts[pts.length - 1], pts[pts.length - 2], prev);
  cap(pts[0], pts[1], first);
  // Faces may be wound either way; make every triangle face up.
  const p = mesh.positions;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b2, c] = [mesh.indices[t], mesh.indices[t + 1], mesh.indices[t + 2]];
    const cross = (p[b2 * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) - (p[b2 * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]);
    if (cross > 0) {
      mesh.indices[t + 1] = c;
      mesh.indices[t + 2] = b2;
    }
  }
}

/** One mesh per asset key for the roads of a season (smoothed, uneven width and colour, rounded ends, fords). */
export function roadMeshes(roads: DrawnRoad[], season: MapSeason, wet: WetTest = fieldWet): Map<string, StripMesh> {
  const out = new Map<string, StripMesh>();
  for (const road of roads) {
    const style = roadStyle(road.key);
    const ford = roadStyle('road.fort.ford');
    const mesh = out.get(road.key) ?? emptyMesh();
    out.set(road.key, mesh);
    const h = road.width / 2;
    // Coarse link roads get more smoothing; house paths stay straight.
    const smooth = road.key === 'road.fort.path' ? road.points : smoothLine(road.points, 0.75, road.width >= 1.3 ? 2.6 : 1);
    // Across a river the road becomes a ford at the water's surface.
    addRoad(mesh, smooth, h, roadSurface(style.lift, wet), style.colour[season], ford.colour[season], 0.8, road.key === 'road.fort.path' ? 0.05 : 0.12);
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

/** Where drawn roads cross the rivers (fords; a ferry landing at the Bow by the fort). */
export function crossings(lines: { id: string; points: Vec2[] }[]): Crossing[] {
  const out: Crossing[] = [];
  for (const t of lines) {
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
        // A road that only skims the bank is not a crossing.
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
  // The crossing of the Bow nearest the fort has a ferry landing beside its ford.
  const bow = out
    .filter((c) => Math.hypot(...c.from) < 60 && RIVERS.some((r) => r.name === 'Bow River' && bankDistanceExact((c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2, [r]) < 0))
    .sort((a, b) => Math.hypot(...a.from) - Math.hypot(...b.from))[0];
  if (bow) bow.ferry = true;
  return out;
}

