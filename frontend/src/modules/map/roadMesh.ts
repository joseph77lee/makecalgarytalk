/**
 * Road and village-land geometry as plain arrays (no three.js, unit-tested): strips laid on the
 * drawn ground (groundHeight) so they never sink under it, merged per asset key so the whole road
 * network is a few draw calls (requirement.md v2.3 §4.5).
 */
import type { DrawnRoad } from './layout';
import { roadStyle, seasonColour } from './roadAssets';
import { bankDistance, bankDistanceExact, groundHeight, RIVERS, waterLevel, type MapSeason, type Vec2 } from './scene';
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

/** Is this point in water? The map passes the drawn water mask (water.png); tests use the river field. */
export type WetTest = (x: number, z: number) => boolean;
export const fieldWet: WetTest = (x, z) => bankDistance(x, z) < 0.05;

/**
 * Where a road lies: on the drawn ground. Across a river it dips under the water with the bed (a
 * ford), and stepping stones mark the crossing (FordStones), so nothing floats on the water.
 */
export type Surface = (x: number, z: number) => { y: number; ford: number };

export function roadSurface(lift: number): Surface {
  return (x, z) => ({ y: groundHeight(x, z) + lift, ford: 0 });
}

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
export function roadMeshes(roads: DrawnRoad[], season: MapSeason, snow = season === 'winter' ? 1 : 0): Map<string, StripMesh> {
  const out = new Map<string, StripMesh>();
  for (const road of roads) {
    const style = roadStyle(road.key);
    const ford = roadStyle(road.key.replace(/\.[a-z]+$/, '.ford'));
    const mesh = out.get(road.key) ?? emptyMesh();
    out.set(road.key, mesh);
    const h = road.width / 2;
    // Coarse link roads get more smoothing; house paths stay straight.
    const path = road.key.endsWith('.path');
    const smooth = path ? road.points : smoothLine(road.points, 0.75, road.width >= 1.3 ? 2.6 : 1);
    // Across a river the road dips under the water (a ford); stepping stones mark it.
    addRoad(mesh, smooth, h, roadSurface(style.lift), seasonColour(style.colour, season, snow), seasonColour(ford.colour, season, snow), 0.8, path ? 0.05 : 0.12);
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

/** Where drawn roads cross the rivers (fords; a ferry landing at the Bow by the fort). */
export function crossings(lines: { id: string; points: Vec2[] }[], wet: WetTest = fieldWet): Crossing[] {
  const out: Crossing[] = [];
  for (const t of lines) {
    const pts = resample(t.points, 0.5);
    let start = -1;
    for (let i = 0; i <= pts.length; i++) {
      const isWet = i < pts.length && wet(pts[i][0], pts[i][1]);
      if (isWet && start < 0) start = i;
      if (!isWet && start >= 0) {
        // A crossing starts and ends on land and is a river's width long (a road lying along a
        // river is not a ford).
        const len = (i - start) * 0.5;
        if (start > 0 && i < pts.length && len >= 1 && len <= 40) {
          const from = pts[start - 1];
          const to = pts[i];
          const [mx, mz] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
          const y = waterLevel(mx, mz) + 0.02;
          out.push({ lineId: t.id, from, to, y, ferry: false });
        }
        start = -1;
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

/** Stepping stones across a ford: two staggered rows of flat stones at the water's surface. */
export function fordStones(list: Crossing[]): { x: number; y: number; z: number; s: number; r: number }[] {
  const out: { x: number; y: number; z: number; s: number; r: number }[] = [];
  for (const c of list) {
    const dx = c.to[0] - c.from[0];
    const dz = c.to[1] - c.from[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    for (let t = 0.4, k = 0; t < len - 0.2; t += 0.85, k++) {
      const side = k % 2 === 0 ? 0.28 : -0.28;
      const n = Math.sin(c.from[0] * 3.1 + t * 7.7) * 0.5 + 0.5;
      out.push({ x: c.from[0] + ux * t - uz * side, y: c.y, z: c.from[1] + uz * t + ux * side, s: 0.26 + n * 0.12, r: n * 6 });
    }
  }
  return out;
}

