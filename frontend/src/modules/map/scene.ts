/**
 * Pure scene logic for the Fort Era map (no three.js here, so it is unit-tested):
 * terrain height, rivers, the settlement layout and tree spots. 1 unit = 10 m; x east, z south;
 * origin Fort Calgary (data from fortScene.json, built by data/calgary/map/build_fort_scene.py).
 */
import sceneData from './fortScene.json';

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

interface Field {
  half: number;
  step: number;
  size: number;
  cap: number;
  values: number[];
}
/** The city view: rivers across the whole city and a coarse distance field (same compression as villages). */
export const CITY = sceneData.city as unknown as { r0: number; k: number; rivers: River[]; field: Field };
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
export const MARKET_LOT: Vec2 = [13, 4];
export const MARKET_HALF = 3.2;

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

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function noise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, z: number) => noise(x * 0.03, z * 0.03) + noise(x * 0.08 + 5, z * 0.08) * 0.4 + noise(x * 0.2, z * 0.2 + 9) * 0.12;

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

const FIELD = sceneData.field as Field;

/** Bilinear read of a distance field; null outside it. */
function readField(f: Field, x: number, z: number): number | null {
  const fx = (x + f.half) / f.step;
  const fz = (z + f.half) / f.step;
  const n = f.size;
  if (fx < 0 || fz < 0 || fx > n - 1 || fz > n - 1) return null;
  const ix = Math.min(n - 2, Math.floor(fx));
  const iz = Math.min(n - 2, Math.floor(fz));
  const tx = fx - ix;
  const tz = fz - iz;
  const v = f.values;
  return (v[iz * n + ix] * (1 - tx) + v[iz * n + ix + 1] * tx) * (1 - tz) + (v[(iz + 1) * n + ix] * (1 - tx) + v[(iz + 1) * n + ix + 1] * tx) * tz;
}

/**
 * Signed distance to the river banks (negative in the water, positive on land), read from the
 * precomputed 2-unit field near the fort and the coarse 8-unit city field beyond it: O(1).
 */
export function bankDistance(x: number, z: number): number {
  return readField(FIELD, x, z) ?? readField(CITY.field, x, z) ?? CITY.field.cap;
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

/** True inside the fort's detailed square, where riverbeds are carved from the fine 2-unit field. */
export function inFortSquare(x: number, z: number): boolean {
  return Math.abs(x) < FIELD.half - 2 && Math.abs(z) < FIELD.half - 2;
}

/**
 * Terrain height. Around the fort: gentle rolling land, riverbeds carved below the water, the
 * north hill, a flat fort. Beyond, the city view: lower, gentler ground with a shallow valley
 * along each river (from the coarse city field); the rivers themselves are drawn on top from the
 * water mask at the water level (CITY_RIVER_Y), so they stay exact and continuous.
 */
export function terrainHeight(x: number, z: number, bank = bankDistance(x, z)): number {
  const r = Math.hypot(x, z);
  const far = smooth(OUTER_FROM, OUTER_TO, r);
  const land = 0.6 + fbm(x, z) * 2.2 + smooth(-40, -110, z) * 5;
  const low = Math.max(0, 0.3 + fbm(x, z) * 0.2);
  if (!inFortSquare(x, z)) {
    const ground = land * (1 - far) + low * far;
    // Keep a wide band along each river below the river shapes (the city ground mesh is coarse,
    // so a narrow valley would miss its vertices and the ground would cover the river).
    const cap = cityRiverY(x, z) - 0.3;
    return ground - Math.max(0, ground - cap) * (1 - smooth(14, 34, bank));
  }
  // Riverbeds stay below the water everywhere in the square, also in its corners where the land
  // blends into the city's low ground (otherwise the rivers break at the corners).
  if (bank < 0) return -1.1;
  const ground = land * (1 - far) + low * far;
  let h = -1.1 + (ground + 1.1) * smooth(0, 6, bank);
  const f = Math.max(Math.abs(x), Math.abs(z));
  if (f < FORT_CLEAR + 1) h += (1.15 - h) * (1 - smooth(FORT_CLEAR - 2.5, FORT_CLEAR + 1, f));
  return h;
}

/** Where the fort's detailed land gives way to the city view's low ground (radius, units). */
export const OUTER_FROM = 175;
export const OUTER_TO = 215;
/**
 * Height of the city view's river shapes: at the water level where they meet the fort square's
 * carved rivers, rising over a short ramp to stay above the city's low ground.
 */
export const CITY_RIVER_Y = 0.95;
export const RIVER_RAMP: [number, number] = [148, 178];
export function cityRiverY(x: number, z: number): number {
  const start = WATER_Y + 0.02;
  return start + (CITY_RIVER_Y - start) * smooth(RIVER_RAMP[0], RIVER_RAMP[1], Math.max(Math.abs(x), Math.abs(z)));
}

// --- settlement ------------------------------------------------------------------------------

export interface SettlementHouse {
  id: string;
  communityCode: string;
  slotSeed: number;
}

export interface PlacedHouse {
  id: string;
  x: number;
  z: number;
  /** Turned to face the fort gate. */
  rotation: number;
}

const HOUSE_GAP = 3.4;

/** Building lots around the fort (requirement.md v2.1 §12.2): fixed, so houses never take them. */
export const LOT_HALF = 2.6;
export const SETTLEMENT_LOTS: Vec2[] = (() => {
  const out: Vec2[] = [];
  for (const radius of [13.5, 19]) {
    for (let b = 0; b < 360 && out.length < 12; b += 24) {
      const a = (b * Math.PI) / 180;
      const x = Math.round(Math.sin(a) * radius * 10) / 10;
      const z = Math.round(-Math.cos(a) * radius * 10) / 10;
      const nearMarket = Math.abs(x - MARKET_LOT[0]) < MARKET_HALF + LOT_HALF + 1 && Math.abs(z - MARKET_LOT[1]) < MARKET_HALF + LOT_HALF + 1;
      const nearBoard = Math.hypot(x - NOTICE_BOARD[0], z - NOTICE_BOARD[1]) < LOT_HALF + 5;
      const nearLot = out.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < LOT_HALF * 2 + 1);
      if (!nearMarket && !nearBoard && !nearLot && bankDistance(x, z) > LOT_HALF + 2) out.push([x, z]);
    }
  }
  return out;
})();

/** Building lots around a village square, in the order buildings take them. */
export function villageLots(v: { x: number; z: number }): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < 10; i++) {
    const a = ((30 + i * 36) * Math.PI) / 180;
    out.push([v.x + Math.sin(a) * VILLAGE_LOT_RADIUS, v.z - Math.cos(a) * VILLAGE_LOT_RADIUS]);
  }
  return out;
}
const VILLAGE_LOT_RADIUS = 11;

function blocked(x: number, z: number, placed: { x: number; z: number }[]): boolean {
  if (Math.abs(x) > PAN_LIMIT || Math.abs(z) > PAN_LIMIT) return true;
  if (SETTLEMENT_LOTS.some(([lx, lz]) => Math.abs(x - lx) < LOT_HALF + 1.2 && Math.abs(z - lz) < LOT_HALF + 1.2)) return true;
  if (Math.max(Math.abs(x), Math.abs(z)) < FORT_CLEAR + 1.5) return true;
  if (Math.abs(x - MARKET_LOT[0]) < MARKET_HALF + 2 && Math.abs(z - MARKET_LOT[1]) < MARKET_HALF + 2) return true;
  if (Math.hypot(x - NOTICE_BOARD[0], z - NOTICE_BOARD[1]) < 2.5) return true;
  if (bankDistance(x, z) < 2.2) return true;
  return placed.some((p) => Math.hypot(p.x - x, p.z - z) < HOUSE_GAP);
}

export type Stage = 'flag' | 'alley' | 'village' | 'growing' | 'town';
const STAGE_RANK: Record<Stage, number> = { flag: 0, alley: 1, village: 2, growing: 3, town: 4 };

/** A community's stage as the map needs it (from communities_stages). */
export interface StageInfo {
  code: string;
  name: string;
  stage: Stage;
  unionId: string | null;
}

/** An independent village (one community) or a union village (several) on the city view. */
export interface Village {
  id: string;
  codes: string[];
  name: string;
  stage: Stage;
  x: number;
  z: number;
}

/** A small hall in a community's area of the settlement (alley stage). */
export interface SmallHall {
  code: string;
  name: string;
  x: number;
  z: number;
}

export interface MapLayout {
  houses: PlacedHouse[];
  villages: Village[];
  halls: SmallHall[];
}

/** Clear ground kept around a village's hall and square. */
export const VILLAGE_SQUARE = 6;
const HALL_GAP = 4.5;

/** A union village's name: "Mahogany & Auburn Bay", or "Mahogany, Auburn Bay & 2 more". */
export function unionName(names: string[]): string {
  if (names.length <= 2) return names.join(' & ');
  if (names.length === 3) return `${names[0]}, ${names[1]} & ${names[2]}`;
  return `${names[0]}, ${names[1]} & ${names.length - 2} more`;
}

/** A village spot on dry land: moved outward from the fort until it is clear of water. */
function dryVillageSpot(x: number, z: number): Vec2 {
  const r = Math.hypot(x, z) || 1;
  const ux = x / r;
  const uz = z / r;
  for (let i = 0; i < 40; i++) {
    const px = x + ux * i * 6;
    const pz = z + uz * i * 6;
    if (bankDistance(px, pz) > VILLAGE_SQUARE + 4) return [px, pz];
  }
  return [x, z];
}

/** Villages from the stages: independent communities and union villages, at their real direction. */
export function villagesFrom(stages: StageInfo[], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): Village[] {
  const out: Village[] = [];
  const unions = new Map<string, StageInfo[]>();
  for (const s of stages) {
    if (!places[s.code]) continue;
    if (s.unionId && STAGE_RANK[s.stage] < 2) {
      unions.set(s.unionId, [...(unions.get(s.unionId) ?? []), s]);
    } else if (STAGE_RANK[s.stage] >= 2) {
      const [x, z] = dryVillageSpot(...places[s.code].village);
      out.push({ id: s.code, codes: [s.code], name: s.name, stage: s.stage, x, z });
    }
  }
  for (const [id, members] of unions) {
    const sorted = [...members].sort((a, b) => a.code.localeCompare(b.code));
    const mx = sorted.reduce((t, m) => t + places[m.code].village[0], 0) / sorted.length;
    const mz = sorted.reduce((t, m) => t + places[m.code].village[1], 0) / sorted.length;
    const [x, z] = dryVillageSpot(mx, mz);
    out.push({ id, codes: sorted.map((m) => m.code), name: unionName(sorted.map((m) => m.name)), stage: 'village', x, z });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function placeInVillage(h: SettlementHouse, v: Village, placed: PlacedHouse[]): PlacedHouse | null {
  const rnd = seeded(h.slotSeed);
  const start = rnd() * 360;
  // Houses ring the village outside its building lots.
  let radius = VILLAGE_LOT_RADIUS + LOT_HALF + 2.5 + rnd() * 3;
  for (let i = 0; i < 400; i++) {
    const a = ((start + i * 37) * Math.PI) / 180;
    const x = v.x + Math.sin(a) * radius;
    const z = v.z - Math.cos(a) * radius;
    const clear = bankDistance(x, z) >= 2.2 && !placed.some((p) => Math.hypot(p.x - x, p.z - z) < HOUSE_GAP);
    if (clear) return { id: h.id, x, z, rotation: Math.atan2(v.x - x, v.z - z) };
    if (i % 10 === 9) radius += 2.6;
  }
  return null;
}

function placeInSettlement(h: SettlementHouse, places: Record<string, CommunityPlace>, placed: PlacedHouse[]): PlacedHouse | null {
  const bearing = places[h.communityCode]?.bearing ?? 180;
  const rnd = seeded(h.slotSeed);
  const jitter = (rnd() - 0.5) * 34;
  let radius = 14 + rnd() * 8;
  for (let i = 0; i < 400; i++) {
    // Spread sideways first, then step outward.
    const side = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 4;
    const a = ((bearing + jitter + side) * Math.PI) / 180;
    const x = Math.sin(a) * radius;
    const z = -Math.cos(a) * radius;
    if (!blocked(x, z, placed)) return { id: h.id, x, z, rotation: Math.atan2(-x, -z) };
    if (i % 12 === 11) radius += 2.6;
  }
  return null;
}

/** A small hall at the fort-facing edge of its community's area, clear of houses and other halls. */
function placeHall(s: StageInfo, places: Record<string, CommunityPlace>, houses: PlacedHouse[], halls: SmallHall[]): SmallHall | null {
  const bearing = places[s.code]?.bearing ?? 180;
  let radius = 13;
  for (let i = 0; i < 300; i++) {
    const side = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 5;
    const a = ((bearing + side) * Math.PI) / 180;
    const x = Math.sin(a) * radius;
    const z = -Math.cos(a) * radius;
    const clear =
      !blocked(x, z, []) &&
      bankDistance(x, z) > 3 &&
      !houses.some((p) => Math.hypot(p.x - x, p.z - z) < HALL_GAP) &&
      !halls.some((p) => Math.hypot(p.x - x, p.z - z) < HALL_GAP * 1.6);
    if (clear) return { code: s.code, name: s.name, x, z };
    if (i % 10 === 9) radius += 3;
  }
  return null;
}

/**
 * Lays the map out (requirement.md v2.1 §9, §10.2). Houses of communities still in the settlement
 * sit around the fort on the side facing their real direction; houses of independent and union
 * villages sit around their village's square at its real direction on the city view. Houses are
 * placed oldest first and each takes the first free spot from its own seed, so a new house never
 * moves an older one and the same data always gives the same layout. Small halls come after the
 * houses, at the fort-facing edge of each alley community's area.
 */
export function layoutMap(houses: SettlementHouse[], stages: StageInfo[] = [], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): MapLayout {
  const villages = villagesFrom(stages, places);
  const villageOf = new Map<string, Village>();
  for (const v of villages) for (const c of v.codes) villageOf.set(c, v);
  const placed: PlacedHouse[] = [];
  for (const h of houses) {
    const v = villageOf.get(h.communityCode);
    const spot = v ? placeInVillage(h, v, placed) : placeInSettlement(h, places, placed);
    if (spot) placed.push(spot);
  }
  const halls: SmallHall[] = [];
  for (const s of [...stages].sort((a, b) => a.code.localeCompare(b.code))) {
    if (s.stage !== 'alley' || s.unionId || villageOf.has(s.code)) continue;
    const hall = placeHall(s, places, placed, halls);
    if (hall) halls.push(hall);
  }
  return { houses: placed, villages, halls };
}

/** The settlement alone (every community still around the fort). */
export function layoutSettlement(houses: SettlementHouse[], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): PlacedHouse[] {
  return layoutMap(houses, [], places).houses;
}

// --- trees -----------------------------------------------------------------------------------

export interface TreeSpot {
  x: number;
  z: number;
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
    if (SETTLEMENT_LOTS.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < LOT_HALF + 2)) continue;
    const conifer = z < -40 && rnd() < 0.8;
    const nearWater = bank < 12;
    if (!conifer && !nearWater && rnd() > (r < 45 ? 0.18 : 0.3)) continue;
    if (out.some((t) => Math.hypot(t.x - x, t.z - z) < 1.8)) continue;
    out.push({ x, z, scale: 0.8 + rnd() * 0.6, conifer, shade: rnd() });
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
    const t = { x, z, scale: 1.2 + rnd() * 0.8, conifer: foothills ? rnd() < 0.8 : rnd() < 0.25, shade: rnd() };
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
