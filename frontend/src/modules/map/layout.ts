/**
 * Where houses, halls and roads go (requirement.md v2.4 principle 8, §4.5, §10.2). Pure, no
 * three.js, unit-tested. Road trees come from network.ts.
 *
 * Settlement: a plaza in front of the fort gate is the root. Each of 24 quarters (by real
 * direction from the fort) gets a road from the plaza, found on a cost grid that prefers the
 * historic trails and the village link roads, fords rivers only where it must and branches off the
 * roads already there. Lanes grow off these roads in gentle curves, branch and sometimes loop;
 * house lots line them. A community's houses fill its quarter from the quarter's anchor outward.
 *
 * Villages: an independent (or union) village takes its community's real outline, centre (the
 * hall) and main roads; lanes grow off the main roads inside the outline (homes first, open land
 * kept clear), with overflow lanes beyond the outline for very large villages.
 *
 * Every road and lot is fixed by the data (never by the houses), houses are placed oldest first and
 * each takes the best free lot, so a new house never moves an older one. Only roads that lead to
 * houses, halls or villages are drawn, so roads appear as residents arrive. Nothing stands on a
 * trail, rail, CTrain or link corridor.
 */
import {
  communityArea,
  communityRoads,
  CORRIDOR_HALF,
  corridorClearance,
  LINES,
  LINK_INDEX,
  linkStretches,
  PLAZA,
  SegmentIndex,
  type CommunityArea,
} from './cityData';
import { addRoute, CostGrid, drawNeeded, footOn, growLanes, RoadTree, routeToTree, smoothLine, type LaneSeed, type Need } from './network';
import {
  bankDistance,
  COMMUNITY_PLACES,
  FORT_CLEAR,
  LOT_HALF,
  MARKET_HALF,
  MARKET_LOT,
  NOTICE_BOARD,
  PAN_LIMIT,
  seeded,
  SETTLEMENT_LOTS,
  terrainHeight,
  type CommunityPlace,
  type Vec2,
} from './scene';

export interface SettlementHouse {
  id: string;
  communityCode: string;
  slotSeed: number;
}

export interface PlacedHouse {
  id: string;
  x: number;
  z: number;
  /** Turned to face its road. */
  rotation: number;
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

/** An independent village (one community) or a union village (several), at its real place. */
export interface Village {
  id: string;
  codes: string[];
  name: string;
  stage: Stage;
  /** The hall, at the community's real centre. */
  x: number;
  z: number;
}

/** A small hall in a community's quarter of the settlement (alley stage). */
export interface SmallHall {
  code: string;
  name: string;
  x: number;
  z: number;
  rotation: number;
}

/** Road looks by era, drawn through asset keys (roadAssets.ts). */
export type RoadKey = 'road.fort.trail' | 'road.fort.lane' | 'road.fort.path';
export interface DrawnRoad {
  key: RoadKey;
  width: number;
  points: Vec2[];
}

export interface MapLayout {
  houses: PlacedHouse[];
  villages: Village[];
  halls: SmallHall[];
  /** The roads that lead to houses, halls and villages, with each house's path to its road. */
  roads: DrawnRoad[];
}

/** Houses keep this far apart (centre to centre) and this far from a corridor's edge. */
export const HOUSE_GAP = 3.4;
export const HOUSE_CLEAR = 1.7;
/** Clear ground kept around a village's hall and square. */
export const VILLAGE_SQUARE = 6;
/** The plaza's radius (an irregular disc drawn in front of the fort gate). */
export const PLAZA_RADIUS = 4.6;
const HALL_GAP = 4.5;
const LOT_STEP = 3.6;
const LINK_WIDTH = 1.3;
const ROAD_WIDTH = 1.15;
const LANE_WIDTH = 0.8;
const PATH_WIDTH = 0.45;
/** Lots stand this far from the centre line of a road / a lane. */
const ROAD_OFFSET = 2.8;
const LANE_OFFSET = 2.3;
/** Roads keep this far from a building lot's centre. */
const BUILDING_REACH = 2.1;
const GRID_STEP = 1.5;

/** Lanes: curving, branching, about one lot deep on each side between them. */
const LANES = { spacing: 8.2, minLength: 12, maxLength: 46, every: 10.5, chance: 0.9, depth: 4 };

export interface Lot {
  x: number;
  z: number;
  rotation: number;
  /** The branch it faces and where on it (segment index and the point in front of the lot). */
  branch: number;
  index: number;
  foot: Vec2;
  /** Settlement quarter, or 0 inside a village outline / 1 for its overflow lanes. */
  group: number;
  noise: number;
}

const bearingOf = (x: number, z: number) => ((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360;
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** A small, fixed per-lot jitter (so lots fill a little unevenly but always the same way). */
const lotNoise = (x: number, z: number) => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** Corridors of lines that may be crossed but not followed (rail and CTrain), and the trails. */
const RAILS = new SegmentIndex(6, 6);
const TRAILS = new SegmentIndex(6, 6);
for (const l of LINES) {
  if (l.kind === 'rail' || l.kind === 'ctrain') RAILS.add(l.points, CORRIDOR_HALF[l.kind]);
  if (l.kind === 'trail') TRAILS.add(l.points, CORRIDOR_HALF.trail);
}

/** How steep the land is (height change per unit). */
function slope(x: number, z: number): number {
  const dx = terrainHeight(x + 1, z) - terrainHeight(x - 1, z);
  const dz = terrainHeight(x, z + 1) - terrainHeight(x, z - 1);
  return Math.hypot(dx, dz) / 2;
}

/** The common part of a road's cost: rivers (fordable), steep ground, rail crossings; trails and links are cheap. */
function landCost(x: number, z: number): number {
  const bank = bankDistance(x, z);
  let c = 1 + slope(x, z) * 4;
  if (bank < 0) c += 20;
  else if (bank < 1) c += 5;
  if (RAILS.clearance(x, z) < 0.5) c += 3;
  if (TRAILS.clearance(x, z) < 0.3 || LINK_INDEX.clearance(x, z) < 0.3) c *= 0.4;
  return c;
}

/** Lots every LOT_STEP along a branch on both sides, `offset` from its centre line, facing it. */
function lotsAlong(points: Vec2[], offset: number, branch: number, group: number): Lot[] {
  const out: Lot[] = [];
  let walked = 0;
  let next = LOT_STEP / 2;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len === 0) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    while (next <= walked + len) {
      const t = next - walked;
      const foot: Vec2 = [ax + ux * t, az + uz * t];
      for (const side of [1, -1]) {
        const px = -uz * side;
        const pz = ux * side;
        const x = foot[0] + px * offset;
        const z = foot[1] + pz * offset;
        out.push({ x, z, rotation: Math.atan2(-px, -pz), branch, index: i - 1, foot, group, noise: lotNoise(x, z) });
      }
      next += LOT_STEP;
    }
    walked += len;
  }
  return out;
}

/** Points close to each other, bucketed (for "is anything within d of here"). */
class PointGrid {
  private cells = new Map<number, Vec2[]>();
  private cell: number;
  constructor(cell = 4) {
    this.cell = cell;
  }
  private key(x: number, z: number) {
    return (Math.floor(x / this.cell) + 4096) * 8192 + (Math.floor(z / this.cell) + 4096);
  }
  add(x: number, z: number) {
    const k = this.key(x, z);
    const list = this.cells.get(k);
    if (list) list.push([x, z]);
    else this.cells.set(k, [[x, z]]);
  }
  near(x: number, z: number, d: number): boolean {
    const r = Math.ceil(d / this.cell);
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const list = this.cells.get(this.key(x + i * this.cell, z + j * this.cell));
        if (list) for (const [px, pz] of list) if (Math.hypot(px - x, pz - z) < d) return true;
      }
    return false;
  }
}

/** Resamples a polyline at about `step` and splits it where `blocked` is true. */
export function cutLine(points: Vec2[], blocked: (x: number, z: number) => boolean, step = 0.8): Vec2[][] {
  const out: Vec2[][] = [];
  let run: Vec2[] = [];
  const flush = () => {
    if (run.length >= 2) out.push(run);
    run = [];
  };
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const z = az + ((bz - az) * k) / n;
      if (blocked(x, z)) flush();
      else run.push([x, z]);
    }
  }
  flush();
  return out;
}

/** Lane seeds both sides of a branch every `every` units (from `from` units along it). */
function seedsAlong(tree: RoadTree, branch: number, group: number, every: number, from: number, rnd: () => number): LaneSeed[] {
  const pts = tree.branches[branch].points;
  const out: LaneSeed[] = [];
  let along = 0;
  let next = from + rnd() * every * 0.5;
  for (let i = 1; i < pts.length - 1; i++) {
    along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (along < next) continue;
    // Never from a ford (where a road crosses a river).
    if (bankDistance(pts[i][0], pts[i][1]) < 1.5) continue;
    next = along + every * (0.8 + rnd() * 0.4);
    const dir = Math.atan2(pts[i + 1][1] - pts[i - 1][1], pts[i + 1][0] - pts[i - 1][0]);
    for (const side of [1, -1]) out.push({ at: pts[i], angle: dir + side * (Math.PI / 2 + (rnd() - 0.5) * 0.4), parent: branch, join: i, group, depth: 0 });
  }
  return out;
}

/** Keeps the lots that pass `ok`, at least HOUSE_GAP apart, in order. */
function keepLots(candidates: Lot[], ok: (l: Lot) => boolean): Lot[] {
  const taken = new PointGrid();
  const out: Lot[] = [];
  for (const l of candidates) {
    if (!ok(l) || taken.near(l.x, l.z, HOUSE_GAP)) continue;
    taken.add(l.x, l.z);
    out.push(l);
  }
  return out;
}

/** A SegmentIndex of every branch of a tree (lots keep off other roads). */
function treeIndex(tree: RoadTree, half: (kind: string) => number): SegmentIndex {
  const idx = new SegmentIndex(6, 4);
  for (const b of tree.branches) if (b.points.length >= 2) idx.add(b.points, half(b.kind));
  return idx;
}

// --- settlement ------------------------------------------------------------------------------

export const QUARTERS = 24;
/** Why settlement lanes stopped (for tests and tuning). */
export const LANE_STATS: Record<string, number> = {};

export interface Settlement {
  tree: RoadTree;
  lots: Lot[];
  /** Each quarter's anchor (null when its direction has no dry land near the fort). */
  anchors: (Vec2 | null)[];
}

function nearMarket(x: number, z: number, pad: number) {
  return Math.abs(x - MARKET_LOT[0]) < MARKET_HALF + pad && Math.abs(z - MARKET_LOT[1]) < MARKET_HALF + pad;
}

function settlementCost(x: number, z: number): number {
  if (Math.abs(x) > PAN_LIMIT - 1 || Math.abs(z) > PAN_LIMIT - 1) return Infinity;
  if (Math.max(Math.abs(x), Math.abs(z)) < FORT_CLEAR + 0.5 && Math.hypot(x - PLAZA[0], z - PLAZA[1]) > PLAZA_RADIUS) return Infinity;
  if (SETTLEMENT_LOTS.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < LOT_HALF + 0.8)) return Infinity;
  if (nearMarket(x, z, 0.6) || Math.hypot(x - NOTICE_BOARD[0], z - NOTICE_BOARD[1]) < 1.6) return Infinity;
  return landCost(x, z);
}

function settlementLotFree(x: number, z: number): boolean {
  if (Math.abs(x) > PAN_LIMIT - 1 || Math.abs(z) > PAN_LIMIT - 1) return false;
  if (Math.max(Math.abs(x), Math.abs(z)) < FORT_CLEAR + 1.5) return false;
  if (Math.hypot(x - PLAZA[0], z - PLAZA[1]) < PLAZA_RADIUS + 2.2) return false;
  if (nearMarket(x, z, 2) || Math.hypot(x - NOTICE_BOARD[0], z - NOTICE_BOARD[1]) < 2.5) return false;
  if (SETTLEMENT_LOTS.some(([lx, lz]) => Math.abs(x - lx) < LOT_HALF + 1.2 && Math.abs(z - lz) < LOT_HALF + 1.2)) return false;
  if (bankDistance(x, z) < 2.2) return false;
  return corridorClearance(x, z) >= HOUSE_CLEAR && LINK_INDEX.clearance(x, z) >= HOUSE_CLEAR;
}

const settlementHard = (x: number, z: number) => Number.isFinite(settlementCost(x, z)) && bankDistance(x, z) > 1.2;
/** Lanes may cross trails, links and rails (house lots keep off them); they keep off water and the plaza. */
const settlementFree = (x: number, z: number) => settlementCost(x, z) < 6 && Math.hypot(x - PLAZA[0], z - PLAZA[1]) > PLAZA_RADIUS + 1;

/** The direction of a bearing as an angle on the x/z plane (0 = +x, π/2 = +z). */
const bearingAngle = (b: number) => Math.atan2(-Math.cos((b * Math.PI) / 180), Math.sin((b * Math.PI) / 180));

let settlementCache: Settlement | null = null;

/** The settlement's road tree and house lots (fixed by the data, computed once). */
export function settlement(): Settlement {
  if (settlementCache) return settlementCache;
  const grid = new CostGrid(-PAN_LIMIT - 2, -PAN_LIMIT - 2, PAN_LIMIT + 2, PAN_LIMIT + 2, GRID_STEP, settlementCost);
  const tree = new RoadTree();
  const root = tree.add({ kind: 'root', points: [PLAZA, [PLAZA[0], PLAZA[1] + 0.01]], parent: -1, join: 0, group: -1 });
  grid.claim([PLAZA], root);
  const rnd = seeded(1875);
  // Quarter anchors: on its bearing, on dry land clear of corridors, from 22 units out.
  const anchors: (Vec2 | null)[] = [];
  for (let q = 0; q < QUARTERS; q++) {
    const a = (q * 360) / QUARTERS;
    let found: Vec2 | null = null;
    for (let r = 22; r <= 80 && !found; r += 2) {
      const x = Math.sin((a * Math.PI) / 180) * r;
      const z = -Math.cos((a * Math.PI) / 180) * r;
      if (Number.isFinite(settlementCost(x, z)) && bankDistance(x, z) > 4 && RAILS.clearance(x, z) > 3 && LINK_INDEX.clearance(x, z) > 2 && TRAILS.clearance(x, z) > 2) found = [x, z];
    }
    anchors.push(found);
  }
  // The historic trails inside the settlement are roads of the tree too (drawn once houses stand
  // along them): each joins the tree from its start near the fort.
  const seeds: LaneSeed[] = [];
  for (const l of LINES) {
    if (l.kind !== 'trail') continue;
    const inside: Vec2[] = [];
    for (const p of l.points) {
      if (Math.abs(p[0]) > PAN_LIMIT || Math.abs(p[1]) > PAN_LIMIT) break;
      inside.push(p);
    }
    if (inside.length < 2) continue;
    const join = routeToTree(grid, inside[0]);
    if (!join) continue;
    const stub = join.points.length > 2 ? addRoute(tree, grid, join, 'road', -1) : join.parent;
    const at = tree.branches[stub].points[tree.branches[stub].points.length - 1];
    const pts: Vec2[] = smoothLine([at, ...inside], 1.5, 0.01);
    pts[0] = at;
    const id = tree.add({ kind: 'road', points: pts, parent: stub, join: Math.max(0, tree.branches[stub].points.length - 2), group: -1 });
    grid.claim(pts, id);
  }
  const order = anchors.map((p, q) => ({ p, q })).filter((o): o is { p: Vec2; q: number } => !!o.p).sort((a, b) => Math.hypot(a.p[0] - PLAZA[0], a.p[1] - PLAZA[1]) - Math.hypot(b.p[0] - PLAZA[0], b.p[1] - PLAZA[1]));
  for (const { p, q } of order) {
    const route = routeToTree(grid, p);
    if (!route) {
      anchors[q] = null;
      continue;
    }
    const id = addRoute(tree, grid, route, 'road', q);
    // The quarter's road carries on outward as its first lane, and lanes branch off it.
    const pts = tree.branches[id].points;
    for (const turn of [0, -65, 65]) seeds.push({ at: pts[pts.length - 1], angle: bearingAngle((q * 360) / QUARTERS + turn), parent: id, join: pts.length - 2, group: q, depth: 0 });
    seeds.push(...seedsAlong(tree, id, q, LANES.every, 10, rnd));
  }
  // Lanes off the trails belong to the quarter they leave from.
  tree.branches.forEach((b, i) => {
    if (b.kind !== 'road' || b.group !== -1) return;
    for (const sd of seedsAlong(tree, i, -1, LANES.every, 12, rnd)) seeds.push({ ...sd, group: quarterOf(bearingOf(sd.at[0], sd.at[1]), anchors) });
  });
  growLanes(
    tree,
    seeds,
    {
      ...LANES,
      hard: settlementHard,
      free: settlementFree,
    },
    rnd,
    LANE_STATS,
  );
  // A second pass fills the gaps left between quarters from every lane grown so far.
  const firstPass = tree.branches.length;
  const gapSeeds: LaneSeed[] = [];
  for (let i = 0; i < firstPass; i++) if (tree.branches[i].kind === 'lane') gapSeeds.push(...seedsAlong(tree, i, tree.branches[i].group, LANES.every, 6, rnd));
  growLanes(tree, gapSeeds, { ...LANES, depth: 2, hard: settlementHard, free: settlementFree }, rnd, LANE_STATS);
  const roads = treeIndex(tree, (k) => (k === 'lane' ? LANE_WIDTH / 2 : ROAD_WIDTH / 2));
  const candidates: Lot[] = [];
  tree.branches.forEach((b, i) => {
    if (b.kind === 'root') return;
    candidates.push(...lotsAlong(b.points, b.kind === 'lane' ? LANE_OFFSET : ROAD_OFFSET, i, b.group));
  });
  const lots = keepLots(candidates, (l) => settlementLotFree(l.x, l.z) && roads.clearance(l.x, l.z) >= 1.4);
  settlementCache = { tree, lots, anchors };
  return settlementCache;
}

/** The quarter a community belongs to: the nearest quarter with an anchor, by bearing. */
function quarterOf(bearing: number, anchors: (Vec2 | null)[]): number {
  let best = 0;
  let bestD = Infinity;
  anchors.forEach((a, q) => {
    if (!a) return;
    const d = angleDiff(bearing, (q * 360) / QUARTERS);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  });
  return best;
}

// --- villages ----------------------------------------------------------------------------------

export interface VillagePlan {
  centre: Vec2;
  tree: RoadTree;
  /** House lots in the order houses take them. */
  lots: Lot[];
  /** Building lots around the square, in the order buildings take them. */
  buildingLots: Vec2[];
  /** Real (or rule-made) main streets. */
  mainStreets: Vec2[][];
  members: CommunityArea[];
}

const VILLAGE_MARGIN = 40;
export const VILLAGE_STATS: Record<string, number> = {};
/** Village lanes sit a little closer together than the settlement's (blocks between main streets are narrow). */
const VILLAGE_LANES = { ...LANES, spacing: 7.2, every: 9 };
const VILLAGE_LANE_OFFSET = 2.2;
const plans = new Map<string, VillagePlan | null>();

/** A rule-made cross of main streets through a community's centre, inside its outline. */
function ruleMadeStreets(area: CommunityArea): Vec2[][] {
  const out: Vec2[][] = [];
  for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
    const pts: Vec2[] = [];
    for (const dir of [-1, 1]) {
      const half: Vec2[] = [];
      for (let s = 0; s < 400; s += 1) {
        const x = area.centre[0] + dx * s * dir;
        const z = area.centre[1] + dz * s * dir;
        if (s > 0 && area.kindAt(x, z) === 0) break;
        half.push([x, z]);
      }
      if (dir === -1) pts.push(...half.reverse());
      else pts.push(...half.slice(1));
    }
    if (pts.length >= 2) out.push([pts[0], pts[pts.length - 1]]);
  }
  return out;
}

function hallSpot(start: Vec2, members: CommunityArea[], streets: SegmentIndex): Vec2 {
  const ok = (x: number, z: number) =>
    bankDistance(x, z) > VILLAGE_SQUARE + 2 && corridorClearance(x, z) >= 3 && LINK_INDEX.clearance(x, z) >= 2 && streets.clearance(x, z) >= 2.4 && members.some((m) => m.kindAt(x, z) > 0);
  if (ok(...start)) return start;
  for (let ring = 1; ring < 40; ring++)
    for (let k = 0; k < ring * 8; k++) {
      const a = (k / (ring * 8)) * Math.PI * 2;
      const x = start[0] + Math.cos(a) * ring * 1.5;
      const z = start[1] + Math.sin(a) * ring * 1.5;
      if (ok(x, z)) return [x, z];
    }
  return dryVillageSpot(...start);
}

/** A village's centre, road tree and lots (computed once per village from the data). */
export function villagePlan(codes: string[]): VillagePlan | null {
  const id = [...codes].sort().join('+');
  if (plans.has(id)) return plans.get(id)!;
  const members = codes.map(communityArea).filter((a): a is CommunityArea => !!a);
  if (!members.length) {
    plans.set(id, null);
    return null;
  }
  const mainStreets: Vec2[][] = [];
  for (const m of members) {
    const roads = communityRoads(m.code).map((r) => r.points);
    mainStreets.push(...(roads.length ? roads : ruleMadeStreets(m)));
  }
  const streetIndex = new SegmentIndex().add([[0, 0]], 0);
  for (const s of mainStreets) streetIndex.add(s, CORRIDOR_HALF.road);

  // The hall: the real centre (a union: the middle of its members' centres, inside one of them).
  const mean: Vec2 = [members.reduce((t, m) => t + m.centre[0], 0) / members.length, members.reduce((t, m) => t + m.centre[1], 0) / members.length];
  const inside = members.some((m) => m.kindAt(...mean) > 0);
  const start = inside
    ? mean
    : members.map((m) => m.centre).reduce((best, c) => (Math.hypot(c[0] - mean[0], c[1] - mean[1]) < Math.hypot(best[0] - mean[0], best[1] - mean[1]) ? c : best));
  const centre = hallSpot(start, members, streetIndex);

  // Building lots ring the square, clear of water, streets and corridors.
  const buildingLots: Vec2[] = [];
  for (const radius of [11, 13.5, 16, 18.5, 21]) {
    for (let i = 0; i < 10 && buildingLots.length < 10; i++) {
      const a = ((30 + i * 36 + radius * 7) * Math.PI) / 180;
      const x = centre[0] + Math.sin(a) * radius;
      const z = centre[1] - Math.cos(a) * radius;
      const clear =
        bankDistance(x, z) > LOT_HALF + 1.5 &&
        corridorClearance(x, z) > LOT_HALF + 0.3 &&
        LINK_INDEX.clearance(x, z) > LOT_HALF + 0.3 &&
        streetIndex.clearance(x, z) > LOT_HALF + 0.3 &&
        !buildingLots.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < LOT_HALF * 2 + 0.6);
      if (clear) buildingLots.push([x, z]);
    }
  }

  const kindAt = (x: number, z: number) => members.reduce((k, m) => Math.max(k, m.kindAt(x, z)), 0);
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const m of members) {
    x0 = Math.min(x0, m.bbox[0] - VILLAGE_MARGIN);
    z0 = Math.min(z0, m.bbox[1] - VILLAGE_MARGIN);
    x1 = Math.max(x1, m.bbox[2] + VILLAGE_MARGIN);
    z1 = Math.max(z1, m.bbox[3] + VILLAGE_MARGIN);
  }
  const nearBuilding = (x: number, z: number, d: number) => buildingLots.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < d);
  const grid = new CostGrid(x0, z0, x1, z1, GRID_STEP, (x, z) => {
    if (nearBuilding(x, z, LOT_HALF + 0.6)) return Infinity;
    const k = kindAt(x, z);
    return landCost(x, z) * (k === 0 ? 2.5 : k === 3 ? 1.6 : 1);
  });
  const tree = new RoadTree();
  const root = tree.add({ kind: 'root', points: [centre, [centre[0], centre[1] + 0.01]], parent: -1, join: 0, group: 0 });
  grid.claim([centre], root);
  const rnd = seeded(Math.abs(Array.from(id).reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)));

  // Main streets: each joins the tree where it comes closest to it, and runs both ways from there.
  const byDistance = [...mainStreets].sort((a, b) => Math.min(...a.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]))) - Math.min(...b.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]))));
  const streetIds: number[] = [];
  for (const s of byDistance) {
    let at = 0;
    let bestD = Infinity;
    s.forEach((p, i) => {
      const d = Math.hypot(p[0] - centre[0], p[1] - centre[1]);
      if (d < bestD) {
        bestD = d;
        at = i;
      }
    });
    const route = routeToTree(grid, s[at]);
    if (!route) continue;
    const link = addRoute(tree, grid, route, 'road', 0);
    const end = tree.branches[link].points.length - 1;
    for (const part of [s.slice(at), s.slice(0, at + 1).reverse()]) {
      if (part.length < 2) continue;
      const pts = smoothLine([tree.branches[link].points[end], ...part.slice(1)], 1.5, 0.01);
      const b = tree.add({ kind: 'road', points: pts, parent: link, join: Math.max(0, end - 1), group: 0 });
      grid.claim(pts, b);
      streetIds.push(b);
    }
    streetIds.push(link);
  }

  const free = (outside: boolean) => (x: number, z: number) => {
    const k = kindAt(x, z);
    if (k === 3 || (!outside && k === 0)) return false;
    if (x < x0 || z < z0 || x > x1 || z > z1) return false;
    if (bankDistance(x, z) < 1.2) return false;
    if (Math.hypot(x - centre[0], z - centre[1]) < VILLAGE_SQUARE + 1 || nearBuilding(x, z, LOT_HALF + 1)) return false;
    return true;
  };
  // Lanes inside the outline first; overflow lanes beyond it (group 1) for very large villages.
  const seeds = (group: number) => tree.branches.flatMap((b, i) => (b.kind === 'root' ? [] : seedsAlong(tree, i, group, LANES.every, 4, rnd)));
  const hard = (x: number, z: number) => bankDistance(x, z) > 1.2 && x >= x0 && z >= z0 && x <= x1 && z <= z1 && !nearBuilding(x, z, LOT_HALF + 0.6);
  const s0 = seeds(0);
  growLanes(tree, s0, { ...VILLAGE_LANES, hard, free: free(false) }, rnd, VILLAGE_STATS);
  VILLAGE_STATS.seeds0 = (VILLAGE_STATS.seeds0 ?? 0) + s0.length;
  growLanes(tree, seeds(1), { ...VILLAGE_LANES, depth: 3, hard, free: free(true) }, rnd, VILLAGE_STATS);

  const roads = treeIndex(tree, (k) => (k === 'lane' ? LANE_WIDTH / 2 : CORRIDOR_HALF.road));
  const candidates: Lot[] = [];
  tree.branches.forEach((b, i) => {
    if (b.kind === 'root') return;
    candidates.push(...lotsAlong(b.points, b.kind === 'lane' ? VILLAGE_LANE_OFFSET : ROAD_OFFSET, i, b.group));
  });
  const kept = keepLots(candidates, (l) => {
    const k = kindAt(l.x, l.z);
    if (k === 3) return false;
    if (bankDistance(l.x, l.z) < 2.2 || corridorClearance(l.x, l.z) < HOUSE_CLEAR || LINK_INDEX.clearance(l.x, l.z) < HOUSE_CLEAR) return false;
    if (Math.hypot(l.x - centre[0], l.z - centre[1]) < VILLAGE_SQUARE + 1.5) return false;
    if (buildingLots.some(([bx, bz]) => Math.abs(l.x - bx) < LOT_HALF + 1.2 && Math.abs(l.z - bz) < LOT_HALF + 1.2)) return false;
    return roads.clearance(l.x, l.z) >= 1.4 && streetIndex.clearance(l.x, l.z) >= HOUSE_CLEAR - 0.02;
  });
  const score = (l: Lot) => {
    const k = kindAt(l.x, l.z);
    return Math.hypot(l.x - centre[0], l.z - centre[1]) + (k > 0 ? 0 : 300) + (k === 2 ? 0 : 10) + (l.group === 1 ? 300 : 0) + l.noise * 1.5;
  };
  const lots = kept.map((l) => ({ l, s: score(l) })).sort((a, b) => a.s - b.s).map((x) => x.l);
  const plan: VillagePlan = { centre, tree, lots, buildingLots, mainStreets, members };
  plans.set(id, plan);
  return plan;
}

/** Building lots around a village square, in the order buildings take them. */
export function villageLots(v: Village): Vec2[] {
  return villagePlan(v.codes)?.buildingLots ?? [];
}

/** A village spot on dry land: moved outward from the fort until it is clear of water (no area data). */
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

/** A union village's name: "Mahogany & Auburn Bay", or "Mahogany, Auburn Bay & 2 more". */
export function unionName(names: string[]): string {
  if (names.length <= 2) return names.join(' & ');
  if (names.length === 3) return `${names[0]}, ${names[1]} & ${names[2]}`;
  return `${names[0]}, ${names[1]} & ${names.length - 2} more`;
}

/** Villages from the stages: independent communities and union villages, at their real place. */
export function villagesFrom(stages: StageInfo[], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): Village[] {
  const out: Village[] = [];
  const unions = new Map<string, StageInfo[]>();
  const spot = (codes: string[]): Vec2 => {
    const plan = villagePlan(codes);
    if (plan) return plan.centre;
    const mx = codes.reduce((t, c) => t + places[c].village[0], 0) / codes.length;
    const mz = codes.reduce((t, c) => t + places[c].village[1], 0) / codes.length;
    return dryVillageSpot(mx, mz);
  };
  for (const s of stages) {
    if (!places[s.code]) continue;
    if (s.unionId && STAGE_RANK[s.stage] < 2) {
      unions.set(s.unionId, [...(unions.get(s.unionId) ?? []), s]);
    } else if (STAGE_RANK[s.stage] >= 2) {
      const [x, z] = spot([s.code]);
      out.push({ id: s.code, codes: [s.code], name: s.name, stage: s.stage, x, z });
    }
  }
  for (const [id, members] of unions) {
    const sorted = [...members].sort((a, b) => a.code.localeCompare(b.code));
    const codes = sorted.map((m) => m.code);
    const [x, z] = spot(codes);
    out.push({ id, codes, name: unionName(sorted.map((m) => m.name)), stage: 'village', x, z });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// --- the whole map -------------------------------------------------------------------------------

/** The roads of a tree that lead to the needed points, as drawn roads. */
function drawTree(tree: RoadTree, needs: Need[], keepOff?: (x: number, z: number) => boolean): DrawnRoad[] {
  const out: DrawnRoad[] = [];
  for (const s of drawNeeded(tree, needs)) {
    const kind = tree.branches[s.branch].kind;
    const key: RoadKey = kind === 'lane' ? 'road.fort.lane' : 'road.fort.trail';
    const width = kind === 'lane' ? LANE_WIDTH : ROAD_WIDTH;
    for (const p of keepOff ? cutLine(s.points, keepOff, 0.6) : [s.points]) out.push({ key, width, points: p });
  }
  return out;
}

/**
 * A homestead when every lot is taken: the first free spot on a fixed spiral out from `centre`
 * (from `from` units), clear of water, corridors, roads and houses, facing the centre. The spiral
 * order is fixed, so homesteads too never move once placed.
 */
function homestead(centre: Vec2, from: number, roads: SegmentIndex, near: PointGrid): Lot | null {
  for (let i = 0; i < 4000; i++) {
    const r = from + i * 0.12;
    const a = i * 2.399963; // golden angle
    const x = centre[0] + Math.cos(a) * r;
    const z = centre[1] + Math.sin(a) * r;
    if (bankDistance(x, z) < 2.2 || corridorClearance(x, z) < HOUSE_CLEAR || LINK_INDEX.clearance(x, z) < HOUSE_CLEAR || roads.clearance(x, z) < 2) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) < FORT_CLEAR + 2 || near.near(x, z, HOUSE_GAP)) continue;
    const rotation = Math.atan2(centre[0] - x, centre[1] - z);
    return { x, z, rotation, branch: -1, index: 0, foot: [x, z], group: 2, noise: 0 };
  }
  return null;
}

const homesteadRoads = new Map<RoadTree, SegmentIndex>();
function roadIndexOf(tree: RoadTree): SegmentIndex {
  let idx = homesteadRoads.get(tree);
  if (!idx) {
    idx = treeIndex(tree, () => ROAD_WIDTH / 2);
    homesteadRoads.set(tree, idx);
  }
  return idx;
}

/**
 * Joins drawn roads of the same look that continue one another (one ends where the next begins and
 * no other road meets there), so a route is drawn as one smooth line instead of pieces meeting at
 * an angle.
 */
export function joinChains(roads: DrawnRoad[]): DrawnRoad[] {
  const groups = new Map<string, DrawnRoad[]>();
  for (const r of roads) {
    const k = `${r.key}|${r.width}`;
    groups.set(k, [...(groups.get(k) ?? []), { ...r, points: r.points.slice() }]);
  }
  const out: DrawnRoad[] = [];
  const key = (p: Vec2) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
  for (const list of groups.values()) {
    if (list[0].key === 'road.fort.path') {
      out.push(...list);
      continue;
    }
    let merged = true;
    while (merged) {
      merged = false;
      // How many road ends and passing points touch each spot.
      const touches = new Map<string, number>();
      for (const r of list) for (const p of [r.points[0], r.points[r.points.length - 1]]) touches.set(key(p), (touches.get(key(p)) ?? 0) + 1);
      for (let a = 0; a < list.length && !merged; a++) {
        const A = list[a];
        const end = key(A.points[A.points.length - 1]);
        if (touches.get(end) !== 2) continue;
        for (let b = 0; b < list.length; b++) {
          if (b === a) continue;
          const B = list[b];
          if (key(B.points[0]) === end) A.points.push(...B.points.slice(1));
          else if (key(B.points[B.points.length - 1]) === end) A.points.push(...B.points.slice(0, -1).reverse());
          else continue;
          list.splice(b, 1);
          merged = true;
          break;
        }
      }
    }
    out.push(...list);
  }
  return out;
}

/** A house's short path from its door to its road. */
function driveway(lot: Lot): DrawnRoad {
  const fx = Math.sin(lot.rotation);
  const fz = Math.cos(lot.rotation);
  return { key: 'road.fort.path', width: PATH_WIDTH, points: [[lot.x + fx * 1.1, lot.z + fz * 1.1], lot.foot] };
}

/**
 * Lays the map out. Houses are placed oldest first; each takes the best free lot of its
 * community (its village's lots, or the settlement lots of its quarter, nearest the quarter's
 * anchor first), so a new house never moves an older one and the same data always gives the same
 * map. Small halls come after the houses, on a free lot of their quarter. Roads are drawn where
 * they lead to houses, halls and villages.
 */
export function layoutMap(houses: SettlementHouse[], stages: StageInfo[] = [], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): MapLayout {
  const villages = villagesFrom(stages, places);
  const villageOf = new Map<string, Village>();
  for (const v of villages) for (const c of v.codes) villageOf.set(c, v);
  const plat = settlement();
  const placed: PlacedHouse[] = [];
  const lotOf: Lot[] = [];
  const near = new PointGrid();
  const usedSettlement = new Set<Lot>();
  const usedVillage = new Map<string, Lot[]>();
  const villageHouses = new Map<string, PointGrid>();
  const take = (h: SettlementHouse, lot: Lot) => {
    placed.push({ id: h.id, x: lot.x, z: lot.z, rotation: lot.rotation });
    lotOf.push(lot);
    near.add(lot.x, lot.z);
  };

  for (const h of houses) {
    const v = villageOf.get(h.communityCode);
    const plan = v ? villagePlan(v.codes) : null;
    if (v && plan) {
      const used = usedVillage.get(v.id) ?? [];
      usedVillage.set(v.id, used);
      const lot = plan.lots.find((l) => !used.includes(l) && !near.near(l.x, l.z, HOUSE_GAP)) ?? homestead(plan.centre, VILLAGE_SQUARE + 30, roadIndexOf(plan.tree), near);
      if (lot) {
        used.push(lot);
        take(h, lot);
        const g = villageHouses.get(v.id) ?? new PointGrid();
        g.add(lot.x, lot.z);
        villageHouses.set(v.id, g);
      }
      continue;
    }
    const rnd = seeded(h.slotSeed);
    const want = (places[h.communityCode]?.bearing ?? 180) + (rnd() - 0.5) * 16;
    const q = quarterOf(want, plat.anchors);
    const anchor = plat.anchors[q]!;
    let best: Lot | null = null;
    let bestScore = Infinity;
    for (const l of plat.lots) {
      if (usedSettlement.has(l)) continue;
      const score = (l.group === q ? 0 : 60) + angleDiff(bearingOf(l.x, l.z), want) * 0.25 + Math.hypot(l.x - anchor[0], l.z - anchor[1]) + l.noise;
      if (score < bestScore && !near.near(l.x, l.z, HOUSE_GAP)) {
        best = l;
        bestScore = score;
      }
    }
    best ??= homestead([0, 0], 60, roadIndexOf(plat.tree), near);
    if (best) {
      usedSettlement.add(best);
      take(h, best);
    }
  }

  const halls: SmallHall[] = [];
  const hallLots: Lot[] = [];
  for (const s of [...stages].sort((a, b) => a.code.localeCompare(b.code))) {
    if (s.stage !== 'alley' || s.unionId || villageOf.has(s.code)) continue;
    const want = places[s.code]?.bearing ?? 180;
    const q = quarterOf(want, plat.anchors);
    const anchor = plat.anchors[q]!;
    let best: Lot | null = null;
    let bestScore = Infinity;
    for (const l of plat.lots) {
      if (usedSettlement.has(l) || near.near(l.x, l.z, HALL_GAP) || halls.some((o) => Math.hypot(o.x - l.x, o.z - l.z) < HALL_GAP * 1.6)) continue;
      const score = (l.group === q ? 0 : 60) + angleDiff(bearingOf(l.x, l.z), want) * 0.25 + Math.hypot(l.x - anchor[0], l.z - anchor[1]);
      if (score < bestScore) {
        best = l;
        bestScore = score;
      }
    }
    if (best) {
      usedSettlement.add(best);
      hallLots.push(best);
      halls.push({ code: s.code, name: s.name, x: best.x, z: best.z, rotation: best.rotation });
    }
  }

  // The lane out of the fort gate to the plaza is always there.
  const roads: DrawnRoad[] = [{ key: 'road.fort.lane', width: ROAD_WIDTH, points: [[0, 4.8], [PLAZA[0], PLAZA[1] - PLAZA_RADIUS * 0.6]] }];
  // Village link roads (trails where they follow one), only for villages that exist.
  for (const pts of linkStretches(villages.flatMap((v) => v.codes))) roads.push({ key: 'road.fort.trail', width: LINK_WIDTH, points: pts });
  // Settlement roads to every house and hall.
  const settlementLots = [...usedSettlement];
  roads.push(...drawTree(plat.tree, settlementLots.filter((l) => l.branch >= 0).map((l) => ({ branch: l.branch, index: l.index, point: l.foot }))));
  for (const v of villages) {
    const plan = villagePlan(v.codes);
    if (!plan) continue;
    // A village's main streets are drawn whole; lanes up to their houses. Streets keep off houses
    // that are not the village's own (an inner village on settlement land).
    const own = villageHouses.get(v.id);
    const others = new PointGrid();
    for (const p of placed) if (!own?.near(p.x, p.z, 0.01)) others.add(p.x, p.z);
    const needs: Need[] = plan.tree.branches.flatMap((b, i) => (b.kind === 'road' ? [{ branch: i, index: b.points.length - 1 }] : []));
    for (const l of usedVillage.get(v.id) ?? []) if (l.branch >= 0) needs.push({ branch: l.branch, index: l.index, point: l.foot });
    roads.push(
      ...drawTree(plan.tree, needs, (x, z) => others.near(x, z, 1.9) || bankDistance(x, z) < 0.3 || plan.buildingLots.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < BUILDING_REACH)),
    );
  }
  for (const lot of lotOf) if (lot.branch >= 0) roads.push(driveway(lot));
  return { houses: placed, villages, halls, roads: joinChains(roads) };
}

/** The settlement alone (every community still around the fort). */
export function layoutSettlement(houses: SettlementHouse[], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): PlacedHouse[] {
  return layoutMap(houses, [], places).houses;
}

/** The foot of a point on a branch (exported for tests). */
export { footOn };
