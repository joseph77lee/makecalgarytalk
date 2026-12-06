/**
 * Stored island plans (requirement.md §7.8): one JSON file per community, generated once by
 * frontend/scripts/island_plans.py and never regenerated after launch, so positions never change.
 * Coordinates: tile (x, z); the plaza is tiles x, z ∈ {-1, 0}; its centre is the world origin.
 */
import { LAND_STAGE_COUNT, LOT_SPECS, lotKind } from './buildingTree';

export interface Tile {
  x: number;
  z: number;
}
export interface PlanTile extends Tile {
  stage: number;
}
export interface LotRect extends Tile {
  w: number;
  d: number;
  /** Quarter turns of the model (plan v4): 0 faces +z, 1 +x, 2 −z, 3 −x; an odd turn swaps w and d. */
  face?: number;
}

/** One CTrain track run across the island, tiles in track order (4-connected). */
export interface RailRun {
  line: string;
  tiles: Tile[];
}
/** A CTrain station platform beside the track, at the real station's position. */
export interface StationLot {
  name: string;
  lines: string[];
  rect: LotRect;
}
/** Where the track leaves the island: the next station beyond it, and the outward direction. */
export interface RailEnd {
  line: string;
  next: string;
  tile: Tile;
  dir: Tile;
}

/** The island's place on the map: its north-west corner, metres per tile and the tile shift. */
export interface PlanGeo {
  west: number;
  north: number;
  metres: number;
  shiftX: number;
  shiftZ: number;
}

const KX = Math.cos((51.05 * Math.PI) / 180) * 111320;
const KY = 110540;

/** Longitude and latitude of a point in tile space (a tile's centre is x + 0.5, z + 0.5). */
export function tileLonLat(geo: PlanGeo, x: number, z: number): [number, number] {
  return [geo.west + ((x + geo.shiftX) * geo.metres) / KX, geo.north - ((z + geo.shiftZ) * geo.metres) / KY];
}

/** The point in tile space of a longitude and latitude (inverse of `tileLonLat`). */
export function lonLatTile(geo: PlanGeo, lon: number, lat: number): [number, number] {
  return [((lon - geo.west) * KX) / geo.metres - geo.shiftX, ((geo.north - lat) * KY) / geo.metres - geo.shiftZ];
}

export interface IslandPlan {
  code: string;
  name: string;
  /** All tiles of the full island, in reveal order. */
  tiles: PlanTile[];
  paths: Tile[];
  lots: Record<string, LotRect>;
  /** House lots, centre outward (residents take them in order). */
  houses: Tile[];
  trees: Tile[];
  /** Real water (City Hydrology) inside the island: never walkable, never built on. */
  water: Tile[];
  /** Path tiles that cross water (also listed in `paths`). */
  bridges: Tile[];
  /** CTrain track (walkable level crossings, never built on), stations and track ends (plan v3). */
  rail: RailRun[];
  stations: StationLot[];
  railEnds: RailEnd[];
  /** Cumulative DRY land per stage (the first two may be a little larger next to central water). */
  tiers: number[];
  /**
   * Stored per-community camera angle (long side vertical). Not used since requirement.md v1.30:
   * every island opens with the World Map orientation (scene/camera.ts ISLAND_AZIMUTH).
   * Kept so stored plans decode unchanged.
   */
  cameraAzimuth: number;
  /** Where the island lies (M34; plans made before have none): see `tileLonLat`. */
  geo?: PlanGeo;
  /** The community's persona (plan v4); picks its build map's persona places. */
  persona: string | null;
}

export const tileKey = ({ x, z }: Tile): string => `${x},${z}`;
export const PLAZA: Tile[] = [
  { x: -1, z: -1 },
  { x: 0, z: -1 },
  { x: -1, z: 0 },
  { x: 0, z: 0 },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIntArray = (v: unknown, group: number): v is number[] =>
  Array.isArray(v) && v.length % group === 0 && v.every((n) => Number.isInteger(n));

function pairs(flat: number[]): Tile[] {
  const out: Tile[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] });
  return out;
}

/** Decodes a stored plan file; throws with a clear message if it is malformed. */
export function decodePlan(raw: unknown): IslandPlan {
  const fail = (what: string): never => {
    throw new Error(`Invalid island plan: ${what}`);
  };
  if (!isObj(raw)) return fail('not an object');
  if (raw.v !== 2 && raw.v !== 3 && raw.v !== 4) fail(`unsupported version ${String(raw.v)}`);
  if (typeof raw.code !== 'string' || typeof raw.name !== 'string') fail('code/name');
  if (!isIntArray(raw.tiles, 3)) fail('tiles');
  if (!isIntArray(raw.paths, 2) || !isIntArray(raw.houses, 2) || !isIntArray(raw.trees, 2)) fail('paths/houses/trees');
  if (!isIntArray(raw.water, 2) || !isIntArray(raw.bridges, 2)) fail('water/bridges');
  if (!isIntArray(raw.tiers, 1) || (raw.tiers as number[]).length !== LAND_STAGE_COUNT) fail('tiers');
  if (!isObj(raw.lots)) fail('lots');
  if (typeof raw.cameraAzimuth !== 'number' || !Number.isFinite(raw.cameraAzimuth)) fail('cameraAzimuth');
  const t = raw.tiles as number[];
  const tiles: PlanTile[] = [];
  for (let i = 0; i < t.length; i += 3) {
    if (t[i + 2] < 0 || t[i + 2] >= LAND_STAGE_COUNT) fail(`tile stage ${t[i + 2]}`);
    tiles.push({ x: t[i], z: t[i + 1], stage: t[i + 2] });
  }
  const lots: Record<string, LotRect> = {};
  for (const [k, v] of Object.entries(raw.lots as Obj)) {
    const n = raw.v === 4 ? 5 : 4;
    if (!isIntArray(v, n) || (v as number[]).length !== n) fail(`lot ${k}`);
    const [x, z, w, d, face] = v as number[];
    if (face !== undefined && (face < 0 || face > 3)) fail(`lot ${k} face`);
    lots[k] = face === undefined ? { x, z, w, d } : { x, z, w, d, face };
  }
  for (const k of [raw.v === 4 ? 'welcome-sign' : 'entrance', ...Object.keys(LOT_SPECS)]) if (!lots[k]) fail(`missing lot ${k}`);
  let geo: PlanGeo | undefined;
  if (raw.geo !== undefined) {
    const g = raw.geo;
    if (!Array.isArray(g) || g.length !== 5 || !g.every((n) => typeof n === 'number' && Number.isFinite(n)) || (g[2] as number) <= 0) fail('geo');
    const [west, north, metres, shiftX, shiftZ] = g as number[];
    geo = { west: west!, north: north!, metres: metres!, shiftX: shiftX!, shiftZ: shiftZ! };
  }
  // v3 adds the CTrain; v2 plans (communities without track) have none.
  const rail: RailRun[] = [];
  const stations: StationLot[] = [];
  const railEnds: RailEnd[] = [];
  if (raw.v === 3 || raw.v === 4) {
    if (!Array.isArray(raw.rail) || !Array.isArray(raw.stations) || !Array.isArray(raw.railEnds)) fail('rail/stations/railEnds');
    for (const r of raw.rail as Obj[]) {
      if (!isObj(r) || typeof r.line !== 'string' || !isIntArray(r.tiles, 2)) fail('rail run');
      rail.push({ line: r.line as string, tiles: pairs(r.tiles as number[]) });
    }
    for (const st of raw.stations as Obj[]) {
      const rc = st?.rect;
      if (!isObj(st) || typeof st.name !== 'string' || !Array.isArray(st.lines) || !isIntArray(rc, 4) || (rc as number[]).length !== 4) fail('station');
      const [x, z, w, d] = rc as number[];
      stations.push({ name: st.name as string, lines: (st.lines as unknown[]).map(String), rect: { x, z, w, d } });
    }
    for (const e of raw.railEnds as Obj[]) {
      if (!isObj(e) || typeof e.line !== 'string' || typeof e.next !== 'string' || !isIntArray(e.tile, 2) || !isIntArray(e.dir, 2)) fail('rail end');
      const [tx, tz] = e.tile as number[];
      const [dx, dz] = e.dir as number[];
      railEnds.push({ line: e.line as string, next: e.next as string, tile: { x: tx, z: tz }, dir: { x: dx, z: dz } });
    }
  }
  return {
    code: raw.code as string,
    name: raw.name as string,
    persona: typeof raw.persona === 'string' ? raw.persona : null,
    tiles,
    paths: pairs(raw.paths as number[]),
    lots,
    houses: pairs(raw.houses as number[]),
    trees: pairs(raw.trees as number[]),
    water: pairs(raw.water as number[]),
    bridges: pairs(raw.bridges as number[]),
    rail,
    stations,
    railEnds,
    tiers: raw.tiers as number[],
    cameraAzimuth: raw.cameraAzimuth as number,
    ...(geo ? { geo } : {}),
  };
}

export const lotTiles = (r: LotRect): Tile[] => {
  const out: Tile[] = [];
  for (let i = 0; i < r.w; i++) for (let j = 0; j < r.d; j++) out.push({ x: r.x + i, z: r.z + j });
  return out;
};

/** Stage of every tile ("x,z" → stage). */
export function stageMap(plan: IslandPlan): Map<string, number> {
  return new Map(plan.tiles.map((t) => [tileKey(t), t.stage]));
}

/** Land stage at which a lot has fully risen (its highest tile, at least its spec's stage). */
export function lotStage(plan: IslandPlan, key: string, stages: Map<string, number> = stageMap(plan)): number {
  return Math.max(LOT_SPECS[key]?.landStage ?? 0, ...lotTiles(plan.lots[key]).map((t) => stages.get(tileKey(t)) ?? 99));
}

/** Lot keys that exist on this land stage (the entrance never blocks walking). */
export function activeLots(plan: IslandPlan, landStage: number): string[] {
  const stages = stageMap(plan);
  return Object.keys(plan.lots).filter((k) => lotStage(plan, k, stages) <= landStage);
}

/**
 * Tiles reachable on foot from the plaza on a land stage: land of that stage minus lot tiles
 * on land (all lots, or only `usedLots`; the entrance never blocks), the first `houseCount`
 * house lots shown, and trees. Plans are generated so this holds with every lot blocked,
 * so leaving empty lots walkable can never cut a path.
 */
/**
 * House lots in slot order (requirement.md v1.26 §7.2): by land stage, then plan order. The server
 * gives each resident a slot; slot i is always this tile, so growing the island never moves a house.
 */
export function houseLotOrder(plan: IslandPlan): Tile[] {
  const stages = stageMap(plan);
  return plan.houses
    .map((t, i) => ({ t, i, s: stages.get(tileKey(t)) ?? 99 }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.t);
}

/** `houses`: how many lots are taken in slot order (plan checks), or the exact taken tiles (game). */
export function walkableTiles(plan: IslandPlan, landStage: number, houses: number | Iterable<string>, usedLots?: Iterable<string>): Tile[] {
  const stages = stageMap(plan);
  const on = (t: Tile) => (stages.get(tileKey(t)) ?? 99) <= landStage;
  const blocked = new Set<string>();
  // By default every lot on land blocks (the strictest case, used to validate plans);
  // the game passes only lots that have something on them, so empty plots stay walkable.
  const lotKeys = usedLots ? new Set(usedLots) : new Set(Object.keys(plan.lots));
  for (const [k, r] of Object.entries(plan.lots)) {
    if (lotKind(k) === 'entrance' || k === 'entrance' || !lotKeys.has(k)) continue;
    lotTiles(r).filter(on).forEach((t) => blocked.add(tileKey(t)));
  }
  if (typeof houses === 'number') plan.houses.filter(on).slice(0, houses).forEach((t) => blocked.add(tileKey(t)));
  else for (const k of houses) blocked.add(k);
  plan.trees.filter(on).forEach((t) => blocked.add(tileKey(t)));
  plan.water.forEach((t) => blocked.add(tileKey(t)));
  // Station platforms block once on land; the track itself is walkable (level crossings).
  for (const st of plan.stations) lotTiles(st.rect).filter(on).forEach((t) => blocked.add(tileKey(t)));
  const out: Tile[] = [];
  const seen = new Set(PLAZA.map(tileKey));
  const queue = [...PLAZA];
  while (queue.length > 0) {
    const t = queue.shift() as Tile;
    out.push(t);
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = { x: t.x + dx, z: t.z + dz };
      const k = tileKey(n);
      if (!seen.has(k) && on(n) && !blocked.has(k)) {
        seen.add(k);
        queue.push(n);
      }
    }
  }
  return out;
}
