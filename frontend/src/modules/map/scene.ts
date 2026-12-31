/**
 * Pure scene logic for the Fort Era map (only three's Color, so it is unit-tested):
 * terrain height, rivers, the settlement layout and tree spots. 1 unit = 10 m; x east, z south;
 * origin Fort Calgary (data from fortScene.json, built by data/calgary/map/build_fort_scene.py).
 */
import { Color } from 'three';
import { corridorClearance } from './cityData';
import sceneData from './fortScene.json';
import { naturalGround, waterEdgeDistance, waterSurface } from './terrain';
import { treeScale } from './treePick';

export type Vec2 = [number, number];
export interface River {
  name: string;
  ring: Vec2[];
}
export interface CommunityPlace {
  bearing: number;
  km: number;
  /** Where its independent village stands on the city view (radially compressed real position). */
  village: Vec2;
}

export const RIVERS = sceneData.rivers as River[];
export const COMMUNITY_PLACES = sceneData.communities as unknown as Record<string, CommunityPlace>;

/** The city view: rivers across the whole city (same compression as villages). */
export const CITY = sceneData.city as unknown as { r0: number; k: number; rivers: River[]; field: { half: number } };
/** Half the side of the city ground. */
export const CITY_HALF = CITY.field.half;

/** Terrain size (units) and the pan limit for the camera target. */
export const TERRAIN_SIZE = 300;
export const PAN_LIMIT = 110;
export const WATER_Y = -0.28;
/** Half the side of the fort's palisade, and the clear ground kept around it. */
export const FORT_HALF = 4.5;
export const FORT_CLEAR = 9;
/** Notice board and market lot positions (outside the gate, which faces south). */
export const NOTICE_BOARD: Vec2 = [3.2, 7.2];
export const MARKET_LOT: Vec2 = [15, 4.5];
export const MARKET_HALF = 3.2;

/**
 * Railway Era landmarks beside the plaza, facing it (requirement v2.5 §5.1: station, general store,
 * post office). Reserved from the start like the corridors (§4.5), so no house ever stands there and
 * nothing moves when the railway arrives. The station itself stands in the CPR corridor (railway.tsx).
 */
export const RAILWAY_LOTS: { key: string; at: Vec2 }[] = [
  { key: 'building.general_store', at: [8.3, 14.8] },
  { key: 'building.post_office', at: [8.6, 10.6] },
];
export const RAILWAY_LOT_HALF = 1.8;
/** Is (x, z) on a reserved Railway Era lot (plus `pad`)? */
export const onRailwayLot = (x: number, z: number, pad = 0) => RAILWAY_LOTS.some((l) => Math.abs(x - l.at[0]) < RAILWAY_LOT_HALF + pad && Math.abs(z - l.at[1]) < RAILWAY_LOT_HALF + pad);

// --- seeded randomness ---------------------------------------------------------------------

/** mulberry32: small seeded random generator. */
export function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// --- rivers ----------------------------------------------------------------------------------

function insideRing(x: number, z: number, ring: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function edgeDistance(x: number, z: number, ring: Vec2[]): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len = dx * dx + dz * dz;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len));
    const ex = ax + t * dx - x;
    const ez = az + t * dz - z;
    const d = ex * ex + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * Signed distance to the water's edge (negative in the water, positive on land): the same drawn
 * water as the terrain and the water surface (terrain.ts; rivers, creeks and lakes), O(1).
 */
export function bankDistance(x: number, z: number): number {
  return waterEdgeDistance(x, z);
}

/** The exact signed distance from the bank polygons (slow: every edge). Used to check the field. */
export function bankDistanceExact(x: number, z: number, rivers: River[] = RIVERS): number {
  let d = Infinity;
  let wet = false;
  for (const r of rivers) {
    if (insideRing(x, z, r.ring)) wet = true;
    d = Math.min(d, edgeDistance(x, z, r.ring));
  }
  return wet ? -d : d;
}

/** True inside the fort's square (the true-scale area around the fort). */
export function inFortSquare(x: number, z: number): boolean {
  return Math.abs(x) < TERRAIN_SIZE / 2 - 2 && Math.abs(z) < TERRAIN_SIZE / 2 - 2;
}

/** The levelled ground of the fort and the plaza in front of its gate. */
const FORT_FLAT_FROM = FORT_CLEAR - 2.5;
const FORT_FLAT_TO = FORT_CLEAR + 1.5;
const PLAZA_AT: Vec2 = [0, 13.5];
const PLAZA_FLAT = 5;
let fortGround: number | null = null;

/**
 * Ground height: Calgary's real terrain with its rivers carved (terrain.ts, requirement v2.5
 * §4.1), with the fort's ground and the plaza in front of its gate levelled.
 */
/** The river banks: across this many units around the water's edge the ground follows a smooth bank profile. */
const SHORE_BAND = 1.6;
const BED_DEPTH = 0.55;
const SHORE_SLOPE = 0.4;

export function terrainHeight(x: number, z: number): number {
  let h = naturalGround(x, z);
  // The banks follow the continuous edge distance (not the grid cells), so the shoreline is smooth
  // and lies exactly where the water is drawn: at the water level on the edge, sloping into the bed.
  // Only across the fort square: beyond it the rivers are narrower than the mesh cells and the
  // water is laid over the natural ground (terrainMesh.ts), so the banks fade out at its edge.
  const inner = 1 - smooth(TERRAIN_SIZE / 2 - 2, TERRAIN_SIZE / 2 + 7, Math.max(Math.abs(x), Math.abs(z)));
  const d = inner > 0 ? waterEdgeDistance(x, z) : Infinity;
  if (d < SHORE_BAND) {
    const surface = waterSurface(x, z);
    const bank = surface + Math.max(-BED_DEPTH, Math.min(0.06, d * SHORE_SLOPE));
    let shaped = bank + (h - bank) * smooth(0, SHORE_BAND, d);
    // Dry land never lies under the water beside it.
    if (d > 0) shaped = Math.max(shaped, bank);
    h += (shaped - h) * inner;
  }
  fortGround ??= Math.max(naturalGround(0, 0), naturalGround(0, PLAZA_AT[1]));
  const f = Math.max(Math.abs(x), Math.abs(z));
  if (f < FORT_FLAT_TO) h += (fortGround - h) * (1 - smooth(FORT_FLAT_FROM, FORT_FLAT_TO, f));
  const dp = Math.hypot(x - PLAZA_AT[0], z - PLAZA_AT[1]);
  if (dp < PLAZA_FLAT + 3) h += (fortGround - h) * (1 - smooth(PLAZA_FLAT, PLAZA_FLAT + 3, dp));
  return h;
}

/** The water surface (rivers and lakes; spread over the land nearby — draw it only where the water mask is wet). */
export function waterLevel(x: number, z: number): number {
  return waterSurface(x, z);
}

/** Lots are never on ground steeper than this (height change per unit across a house's width). */
export const MAX_LOT_SLOPE = 0.3;

/** The steepest ground slope around a point (rise per unit over ±1 unit, both axes). */
export function slopeAt(x: number, z: number): number {
  const sx = Math.abs(terrainHeight(x + 1, z) - terrainHeight(x - 1, z)) / 2;
  const sz = Math.abs(terrainHeight(x, z + 1) - terrainHeight(x, z - 1)) / 2;
  return Math.max(sx, sz);
}

/** True where a house or building may not stand because the ground is too steep (valley sides, hills). */
export const tooSteep = (x: number, z: number): boolean => slopeAt(x, z) > MAX_LOT_SLOPE;

// --- settlement building lots ----------------------------------------------------------------

/** Building lots around the fort (requirement.md v2.1 §12.2): fixed, so houses never take them. */
export const LOT_HALF = 2.6;
export const SETTLEMENT_LOTS: Vec2[] = (() => {
  const out: Vec2[] = [];
  for (const radius of [13.5, 19, 24.5, 30]) {
    for (let b = 0; b < 360 && out.length < 12; b += 24) {
      const a = (b * Math.PI) / 180;
      const x = Math.round(Math.sin(a) * radius * 10) / 10;
      const z = Math.round(-Math.cos(a) * radius * 10) / 10;
      const nearMarket = Math.abs(x - MARKET_LOT[0]) < MARKET_HALF + LOT_HALF + 1 && Math.abs(z - MARKET_LOT[1]) < MARKET_HALF + LOT_HALF + 1;
      const nearBoard = Math.hypot(x - NOTICE_BOARD[0], z - NOTICE_BOARD[1]) < LOT_HALF + 5 || onRailwayLot(x, z, LOT_HALF + 1);
      const nearLot = out.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < LOT_HALF * 2 + 1);
      // Never on a trail, rail or CTrain corridor (requirement.md v2.3 §4.5).
      const onCorridor = corridorClearance(x, z) < LOT_HALF + 0.4;
      if (!nearMarket && !nearBoard && !nearLot && !onCorridor && bankDistance(x, z) > LOT_HALF + 2 && !tooSteep(x, z)) out.push([x, z]);
    }
  }
  return out;
})();

// --- ground height as drawn ---------------------------------------------------------------------

/**
 * Grid lines of the one terrain mesh (both axes): every 2 units across the fort square, every
 * OUTER_STEP units beyond it, so there is no seam anywhere (requirement v2.5 §4.1).
 */
const OUTER_STEP = 8;
export const MESH_LINES: number[] = (() => {
  const out: number[] = [];
  for (let v = -CITY_HALF; v < -TERRAIN_SIZE / 2; v += OUTER_STEP) out.push(v);
  for (let v = -TERRAIN_SIZE / 2; v < TERRAIN_SIZE / 2; v += 2) out.push(v);
  for (let v = TERRAIN_SIZE / 2; v < CITY_HALF; v += OUTER_STEP) out.push(v);
  out.push(CITY_HALF);
  return out;
})();

let vertexHeights: Float32Array | null = null;
/** terrainHeight at mesh vertex (column i, row j), computed once. */
export function meshVertexHeight(i: number, j: number): number {
  const n = MESH_LINES.length;
  vertexHeights ??= new Float32Array(n * n).fill(NaN);
  const k = j * n + i;
  let h = vertexHeights[k];
  if (Number.isNaN(h)) h = vertexHeights[k] = terrainHeight(MESH_LINES[i], MESH_LINES[j]);
  return h;
}

/** The cell of the mesh lines a coordinate falls in. */
function cellOf(v: number): number {
  let lo = 0;
  let hi = MESH_LINES.length - 2;
  if (v <= MESH_LINES[0]) return 0;
  if (v >= MESH_LINES[hi + 1]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (MESH_LINES[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The height of the ground as drawn: terrainHeight interpolated over the mesh's triangles (the cell
 * a-b-d / b-c-d split the map builds), so roads and village land lie on it, a little above.
 */
export function groundHeight(x: number, z: number): number {
  const i = cellOf(x);
  const j = cellOf(z);
  const u = Math.min(1, Math.max(0, (x - MESH_LINES[i]) / (MESH_LINES[i + 1] - MESH_LINES[i])));
  const v = Math.min(1, Math.max(0, (z - MESH_LINES[j]) / (MESH_LINES[j + 1] - MESH_LINES[j])));
  const ha = meshVertexHeight(i, j);
  const hb = meshVertexHeight(i, j + 1);
  const hc = meshVertexHeight(i + 1, j + 1);
  const hd = meshVertexHeight(i + 1, j);
  return u + v <= 1 ? ha + u * (hd - ha) + v * (hb - ha) : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

// --- trees -----------------------------------------------------------------------------------

export interface TreeSpot {
  x: number;
  z: number;
  /** Times the model's own height (treePick.ts treeScale). */
  scale: number;
  conifer: boolean;
  shade: number;
}

/**
 * Tree spots: broadleaf trees along the river banks, conifers on the north hill, kept clear of
 * the fort, the market lot and the inner settlement ring (so trees never jump when houses arrive).
 */
export function treeSpots(count = 700, seed = 11): TreeSpot[] {
  const rnd = seeded(seed);
  const out: TreeSpot[] = [];
  for (let i = 0; i < count * 30 && out.length < count; i++) {
    const x = (rnd() - 0.5) * TERRAIN_SIZE * 0.9;
    const z = (rnd() - 0.5) * TERRAIN_SIZE * 0.9;
    const r = Math.hypot(x, z);
    // The fort's clearing stays open; beyond it groves thicken outward (houses clear their spot).
    if (r < 24) continue;
    const bank = bankDistance(x, z);
    if (bank < 1.4) continue;
    if (SETTLEMENT_LOTS.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < LOT_HALF + 2) || onRailwayLot(x, z, 2)) continue;
    const conifer = z < -40 && rnd() < 0.8;
    const nearWater = bank < 12;
    if (!conifer && !nearWater && rnd() > (r < 45 ? 0.18 : 0.3)) continue;
    if (out.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue;
    const size = rnd();
    const look = { conifer, shade: rnd() };
    out.push({ x, z, ...look, scale: treeScale(look, size) });
  }
  return out;
}

/**
 * Trees across the city view (beyond the fort square): woods along the river valleys, conifers
 * toward the western foothills, scattered trees on the open prairie. Seeded, so always the same.
 */
export function cityTreeSpots(count = 2400, seed = 23): TreeSpot[] {
  const rnd = seeded(seed);
  const out: TreeSpot[] = [];
  const cell = 4;
  const grid = new Map<string, TreeSpot[]>();
  const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < count * 40 && out.length < count; i++) {
    const x = (rnd() - 0.5) * (CITY_HALF * 2 - 20);
    const z = (rnd() - 0.5) * (CITY_HALF * 2 - 20);
    if (Math.max(Math.abs(x), Math.abs(z)) < TERRAIN_SIZE / 2 + 4) continue;
    const bank = bankDistance(x, z);
    if (bank < 3) continue;
    const foothills = x < -320;
    const chance = bank < 26 ? 0.9 : foothills ? 0.18 : 0.02;
    if (rnd() > chance) continue;
    const near = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => grid.get(key(x + dx * cell, z + dz * cell)) ?? []));
    if (near.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue;
    const size = rnd();
    const look = { conifer: foothills ? rnd() < 0.8 : rnd() < 0.25, shade: rnd() };
    const t = { x, z, ...look, scale: treeScale(look, size) };
    out.push(t);
    const k = key(x, z);
    grid.set(k, [...(grid.get(k) ?? []), t]);
  }
  return out;
}

// --- seasons ---------------------------------------------------------------------------------

export type MapSeason = 'spring' | 'summer' | 'autumn' | 'winter';

/** Ground colours: [grass, grass on hills, bank, path, river bed]. */
export const GROUND: Record<MapSeason, string[]> = {
  spring: ['#8cc266', '#a3c978', '#9fb56a', '#a5865d', '#6b6852'],
  summer: ['#76ab4c', '#93b55c', '#86a957', '#a5865d', '#6b6852'],
  autumn: ['#d6a548', '#c4964a', '#b19a58', '#9c7a52', '#6b6852'],
  winter: ['#eef3f7', '#e6edf2', '#dfe6ea', '#d3cdc2', '#6b6852'],
};
/** Winter ground with no snow lying: dormant grass and bare earth (a chinook or a dry spell). */
export const WINTER_BARE = ['#a9a07d', '#b3a983', '#9d9878', '#9a8466', '#6b6852'];

/**
 * Ground colours for a season and the server's snow cover (0..1): the season's colours (winter's
 * dormant grass when bare) blended toward snow. Snow can lie in any season (a May snowfall).
 */
export function groundColours(season: MapSeason, snow: number): Color[] {
  const base = season === 'winter' ? WINTER_BARE : GROUND[season];
  return base.map((c, i) => new Color(c).lerp(new Color(GROUND.winter[i]), i === 4 ? 0 : Math.min(1, Math.max(0, snow))));
}

export const LEAVES: Record<MapSeason, string[]> = {
  spring: ['#a5d36f', '#93c862', '#b8dd84'],
  summer: ['#5f9e46', '#6aa84f', '#4f8f3c'],
  autumn: ['#f2b233', '#e8892c', '#f4cf4a', '#d9622b'],
  winter: ['#80705f', '#76695c'],
};
export const WATER: Record<MapSeason, string> = { spring: '#5b8aa3', summer: '#3f86b0', autumn: '#3d78a0', winter: '#a9c9da' };

/** A short first line of a post for the speech bubble over a building. */
export function bubbleLine(text: string, max = 42): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}
