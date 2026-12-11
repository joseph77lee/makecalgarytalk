/**
 * Where houses, halls and streets go (requirement.md v2.3 principle 8, §4.5, §10.2). Pure, no
 * three.js, unit-tested.
 *
 * Settlement: streets leave the fort clearing like spokes (more spokes further out), ring lanes
 * cross them, and the historic trails run through; house lots line the spokes and the trails.
 * Each community's houses fill the lots on its real side of the fort, nearest the fort first.
 *
 * Villages: an independent (or union) village takes its community's real outline, centre and main
 * roads (cityData), and rule-made lanes on a grid turned to its main road; lots fill the homes
 * areas first, from the centre outward; open areas (parks, schools, shops, lakes) stay open.
 *
 * Every lot is fixed by the data (never by the houses), houses are placed oldest first and each
 * takes the best free lot, so a new house never moves an older one. Streets are drawn only where
 * houses stand, so the settlement and villages grow along them. Nothing stands on a corridor.
 */
import {
  communityArea,
  communityRoads,
  CORRIDOR_HALF,
  corridorClearance,
  FORT_KEEP,
  linesOfEra,
  SegmentIndex,
  type CommunityArea,
} from './cityData';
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
  /** Turned to face its street. */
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
export type RoadKey = 'road.fort.trail' | 'road.fort.lane';
export interface DrawnRoad {
  key: RoadKey;
  width: number;
  points: Vec2[];
}

export interface MapLayout {
  houses: PlacedHouse[];
  villages: Village[];
  halls: SmallHall[];
  /** Trails, the streets and lanes that have houses, and village main streets. */
  roads: DrawnRoad[];
}

/** Houses keep this far apart (centre to centre) and this far from a corridor's edge. */
export const HOUSE_GAP = 3.4;
export const HOUSE_CLEAR = 1.7;
/** Clear ground kept around a village's hall and square. */
export const VILLAGE_SQUARE = 6;
const HALL_GAP = 4.5;
const LOT_STEP = 3.6;
const TRAIL_WIDTH = 1.3;
const STREET_WIDTH = 1.15;
const LANE_WIDTH = 0.8;
/** Roads keep this far from a building lot's centre. */
const BUILDING_REACH = 2.1;

interface Lot {
  x: number;
  z: number;
  rotation: number;
  /** The street it faces (an index into its plan's streets). */
  street: number;
  /** Distance along that street. */
  along: number;
  noise: number;
}

const faceTo = (fx: number, fz: number) => Math.atan2(fx, fz);
const bearingOf = (x: number, z: number) => ((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360;
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** A small, fixed per-lot jitter (so lots fill a little unevenly but always the same way). */
const lotNoise = (x: number, z: number) => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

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

function lineLength(points: Vec2[]): number {
  let t = 0;
  for (let i = 1; i < points.length; i++) t += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return t;
}

/** Lots every LOT_STEP along a polyline on both sides, `offset` from its centre line, facing it. */
function lotsAlong(points: Vec2[], offset: number, street: number, limit = Infinity): Lot[] {
  const out: Lot[] = [];
  let walked = 0;
  let next = LOT_STEP / 2;
  for (let i = 1; i < points.length && next <= limit; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len === 0) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    while (next <= walked + len && next <= limit) {
      const t = next - walked;
      const cx = ax + ux * t;
      const cz = az + uz * t;
      for (const side of [1, -1]) {
        const px = -uz * side;
        const pz = ux * side;
        const x = cx + px * offset;
        const z = cz + pz * offset;
        out.push({ x, z, rotation: faceTo(-px, -pz), street, along: next, noise: lotNoise(x, z) });
      }
      next += LOT_STEP;
    }
    walked += len;
  }
  return out;
}

// --- settlement ------------------------------------------------------------------------------

/** Ring lanes around the fort (radius); the first runs round the fort clearing. */
export const SETTLEMENT_RINGS = [FORT_KEEP, 24, 37, 50, 63, 76, 89, 102];
const SPOKE_END = 160;

interface Street {
  kind: 'trail' | 'spoke';
  points: Vec2[];
}

interface SettlementPlat {
  streets: Street[];
  lots: Lot[];
}

function settlementLotFree(x: number, z: number): boolean {
  if (Math.abs(x) > PAN_LIMIT - 1 || Math.abs(z) > PAN_LIMIT - 1) return false;
  if (Math.max(Math.abs(x), Math.abs(z)) < FORT_CLEAR + 1.5 || Math.hypot(x, z) < FORT_KEEP + 2.5) return false;
  const r = Math.hypot(x, z);
  if (SETTLEMENT_RINGS.some((ring, i) => i > 0 && Math.abs(r - ring) < 2)) return false;
  if (Math.abs(x - MARKET_LOT[0]) < MARKET_HALF + 2 && Math.abs(z - MARKET_LOT[1]) < MARKET_HALF + 2) return false;
  if (Math.hypot(x - NOTICE_BOARD[0], z - NOTICE_BOARD[1]) < 2.5) return false;
  if (SETTLEMENT_LOTS.some(([lx, lz]) => Math.abs(x - lx) < LOT_HALF + 1.2 && Math.abs(z - lz) < LOT_HALF + 1.2)) return false;
  if (bankDistance(x, z) < 2.2) return false;
  return corridorClearance(x, z) >= HOUSE_CLEAR;
}

let settlementPlat: SettlementPlat | null = null;

/** The settlement's streets and house lots (fixed by the data, computed once). */
export function settlement(): SettlementPlat {
  if (settlementPlat) return settlementPlat;
  const streets: Street[] = [];
  const candidates: Lot[] = [];
  // The historic trails first: their lots are the settlement's main street fronts.
  for (const t of linesOfEra('fort')) {
    const i = streets.push({ kind: 'trail', points: t.points }) - 1;
    candidates.push(...lotsAlong(t.points, CORRIDOR_HALF.trail + HOUSE_CLEAR + 0.2, i, 200));
  }
  // Spokes: 24 from the fort clearing, more between them further out (so lots stay close together).
  const spokes: [number, number][] = [];
  for (let k = 0; k < 24; k++) spokes.push([k * 15, FORT_KEEP]);
  for (let k = 0; k < 24; k++) spokes.push([k * 15 + 7.5, SETTLEMENT_RINGS[2]]);
  for (let k = 0; k < 48; k++) spokes.push([k * 7.5 + 3.75, SETTLEMENT_RINGS[5]]);
  for (const [b, r0] of spokes) {
    const a = (b * Math.PI) / 180;
    const dx = Math.sin(a);
    const dz = -Math.cos(a);
    const points: Vec2[] = [
      [dx * r0, dz * r0],
      [dx * SPOKE_END, dz * SPOKE_END],
    ];
    const i = streets.push({ kind: 'spoke', points }) - 1;
    candidates.push(...lotsAlong(points, 2.0, i));
  }
  const taken = new PointGrid();
  const lots: Lot[] = [];
  for (const l of candidates) {
    if (!settlementLotFree(l.x, l.z) || taken.near(l.x, l.z, HOUSE_GAP)) continue;
    taken.add(l.x, l.z);
    lots.push(l);
  }
  settlementPlat = { streets, lots };
  return settlementPlat;
}

/** Streets and ring lanes drawn where settlement houses stand (plus the lane from the gate). */
function settlementRoads(occupied: Lot[]): DrawnRoad[] {
  const plat = settlement();
  const out: DrawnRoad[] = [];
  const keepOff = (x: number, z: number) =>
    bankDistance(x, z) < 0.8 ||
    // Lanes pass a building lot's edge (the buildings stand within about 1.8 of its centre).
    SETTLEMENT_LOTS.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < BUILDING_REACH) ||
    (Math.abs(x - MARKET_LOT[0]) < MARKET_HALF + 0.3 && Math.abs(z - MARKET_LOT[1]) < MARKET_HALF + 0.3);
  const lane = (points: Vec2[], width = LANE_WIDTH) => {
    for (const p of cutLine(points, keepOff)) out.push({ key: 'road.fort.lane', width, points: p });
  };
  // Out of the gate (south) to the ring lane round the clearing, and the ring itself.
  out.push({ key: 'road.fort.lane', width: STREET_WIDTH, points: [[0, 4.8], [0, FORT_KEEP]] });
  const ringPts: Vec2[] = [];
  for (let d = 0; d <= 360; d += 4) ringPts.push([Math.sin((d * Math.PI) / 180) * FORT_KEEP, -Math.cos((d * Math.PI) / 180) * FORT_KEEP]);
  lane(ringPts, STREET_WIDTH);
  // Spokes up to their outermost house.
  const reach = new Map<number, number>();
  for (const l of occupied) if (plat.streets[l.street].kind === 'spoke') reach.set(l.street, Math.max(reach.get(l.street) ?? 0, l.along));
  for (const [i, along] of reach) {
    const [[ax, az], [bx, bz]] = plat.streets[i].points;
    const len = Math.hypot(bx - ax, bz - az);
    const t = Math.min(1, (along + 1.8) / len);
    lane([[ax, az], [ax + (bx - ax) * t, az + (bz - az) * t]], STREET_WIDTH);
  }
  // Ring lanes across the quarters that have houses near them.
  for (const ring of SETTLEMENT_RINGS.slice(1)) {
    const bearings = occupied.filter((l) => Math.abs(Math.hypot(l.x, l.z) - ring) < 6.5).map((l) => bearingOf(l.x, l.z)).sort((a, b) => a - b);
    if (!bearings.length) continue;
    const groups: [number, number][] = [];
    for (const b of bearings) {
      const g = groups[groups.length - 1];
      if (g && b - g[1] < 24) g[1] = b;
      else groups.push([b, b]);
    }
    for (const [from, to] of groups) {
      const pts: Vec2[] = [];
      for (let d = from - 4; d <= to + 4; d += 2) pts.push([Math.sin((d * Math.PI) / 180) * ring, -Math.cos((d * Math.PI) / 180) * ring]);
      lane(pts);
    }
  }
  return out;
}

// --- villages ----------------------------------------------------------------------------------

export interface VillagePlan {
  centre: Vec2;
  /** House lots in the order houses take them. */
  lots: Lot[];
  /** Building lots around the square, in the order buildings take them. */
  buildingLots: Vec2[];
  /** Real (or rule-made) main streets. */
  mainStreets: Vec2[][];
  /** Rule-made lanes (index = Lot.street - mainStreets.length) in the village frame. */
  lanes: { kind: 'along' | 'across'; at: number }[];
  theta: number;
  members: CommunityArea[];
}

const LANE_SPACING = 9;
const CROSS_SPACING = 25;
const VILLAGE_MARGIN = 20;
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
    bankDistance(x, z) > VILLAGE_SQUARE + 2 && corridorClearance(x, z) >= 3 && streets.clearance(x, z) >= 2.4 && members.some((m) => m.kindAt(x, z) > 0);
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

/** A village's centre, streets and lots (computed once per village from the data). */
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

  // Lanes run along (and across) the longest main street.
  const longest = mainStreets.reduce<Vec2[] | null>((b, s) => (!b || lineLength(s) > lineLength(b) ? s : b), null);
  let theta = 0;
  if (longest && longest.length >= 2) {
    const [ax, az] = longest[0];
    const [bx, bz] = longest[longest.length - 1];
    theta = Math.atan2(bz - az, bx - ax);
  }
  theta = ((theta % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const toWorld = (u: number, v: number): Vec2 => [centre[0] + u * cos - v * sin, centre[1] + u * sin + v * cos];
  const toLocal = (x: number, z: number): Vec2 => [(x - centre[0]) * cos + (z - centre[1]) * sin, -(x - centre[0]) * sin + (z - centre[1]) * cos];

  // Building lots ring the square, clear of water and streets.
  const buildingLots: Vec2[] = [];
  for (const radius of [11, 13.5, 16, 18.5, 21]) {
    for (let i = 0; i < 10 && buildingLots.length < 10; i++) {
      const a = ((30 + i * 36 + radius * 7) * Math.PI) / 180;
      const x = centre[0] + Math.sin(a) * radius;
      const z = centre[1] - Math.cos(a) * radius;
      const clear =
        bankDistance(x, z) > LOT_HALF + 1.5 &&
        corridorClearance(x, z) > LOT_HALF + 0.3 &&
        streetIndex.clearance(x, z) > LOT_HALF + 0.3 &&
        !buildingLots.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < LOT_HALF * 2 + 0.6);
      if (clear) buildingLots.push([x, z]);
    }
  }

  const candidates: Lot[] = [];
  mainStreets.forEach((s, i) => candidates.push(...lotsAlong(s, CORRIDOR_HALF.road + HOUSE_CLEAR + 0.1, i)));
  const lanes: VillagePlan['lanes'] = [];
  let [uMin, vMin, uMax, vMax] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const m of members) {
    const [x0, z0, x1, z1] = m.bbox;
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
      const [u, v] = toLocal(x, z);
      uMin = Math.min(uMin, u - VILLAGE_MARGIN);
      uMax = Math.max(uMax, u + VILLAGE_MARGIN);
      vMin = Math.min(vMin, v - VILLAGE_MARGIN);
      vMax = Math.max(vMax, v + VILLAGE_MARGIN);
    }
  }
  const crossAt = (u: number) => (Math.round(u / CROSS_SPACING - 0.5) + 0.5) * CROSS_SPACING;
  for (let k = Math.floor(vMin / LANE_SPACING); k <= Math.ceil(vMax / LANE_SPACING); k++) {
    const vLane = (k + 0.5) * LANE_SPACING;
    const street = mainStreets.length + lanes.push({ kind: 'along', at: vLane }) - 1;
    for (const side of [1, -1]) {
      for (let u = Math.floor(uMin / LOT_STEP) * LOT_STEP + LOT_STEP / 2; u <= uMax; u += LOT_STEP) {
        if (Math.abs(u - crossAt(u)) < 2.4) continue;
        const [x, z] = toWorld(u, vLane + side * 2.2);
        // Faces the lane: the village frame's v axis is (-sin, cos) in the world.
        candidates.push({ x, z, rotation: faceTo(side * sin, -side * cos), street, along: u, noise: lotNoise(x, z) });
      }
    }
  }
  for (let m = Math.floor(uMin / CROSS_SPACING); m <= Math.ceil(uMax / CROSS_SPACING); m++) lanes.push({ kind: 'across', at: (m + 0.5) * CROSS_SPACING });

  const kindAt = (x: number, z: number) => members.reduce((k, m) => Math.max(k, m.kindAt(x, z)), 0);
  const taken = new PointGrid();
  const scored: { lot: Lot; score: number }[] = [];
  for (const l of candidates) {
    const kind = kindAt(l.x, l.z);
    if (kind === 3) continue; // open: parks, schools, shops, lakes
    if (bankDistance(l.x, l.z) < 2.2 || corridorClearance(l.x, l.z) < HOUSE_CLEAR || streetIndex.clearance(l.x, l.z) < HOUSE_CLEAR) continue;
    if (Math.hypot(l.x - centre[0], l.z - centre[1]) < VILLAGE_SQUARE + 1.5) continue;
    if (buildingLots.some(([bx, bz]) => Math.abs(l.x - bx) < LOT_HALF + 1.2 && Math.abs(l.z - bz) < LOT_HALF + 1.2)) continue;
    if (taken.near(l.x, l.z, HOUSE_GAP)) continue;
    taken.add(l.x, l.z);
    const score = Math.hypot(l.x - centre[0], l.z - centre[1]) + (kind > 0 ? 0 : 300) + (kind === 2 ? 0 : 10) + l.noise * 1.5;
    scored.push({ lot: l, score });
  }
  scored.sort((a, b) => a.score - b.score);
  const plan: VillagePlan = { centre, lots: scored.map((s) => s.lot), buildingLots, mainStreets, lanes, theta, members };
  plans.set(id, plan);
  return plan;
}

/** Building lots around a village square, in the order buildings take them. */
export function villageLots(v: Village): Vec2[] {
  return villagePlan(v.codes)?.buildingLots ?? [];
}

/** The village's main streets and the lanes that have houses. */
function villageRoads(plan: VillagePlan, occupied: Lot[], others: PointGrid): DrawnRoad[] {
  const out: DrawnRoad[] = [];
  const cos = Math.cos(plan.theta);
  const sin = Math.sin(plan.theta);
  const [cx, cz] = plan.centre;
  const toWorld = (u: number, v: number): Vec2 => [cx + u * cos - v * sin, cz + u * sin + v * cos];
  const keepOff = (x: number, z: number) =>
    bankDistance(x, z) < 0.8 ||
    plan.buildingLots.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < BUILDING_REACH) ||
    others.near(x, z, 1.9);
  for (const s of plan.mainStreets) for (const p of cutLine(s, keepOff)) out.push({ key: 'road.fort.trail', width: STREET_WIDTH, points: p });
  const base = plan.mainStreets.length;
  const ranges = new Map<number, [number, number]>();
  for (const l of occupied) {
    if (l.street < base) continue;
    const r = ranges.get(l.street);
    ranges.set(l.street, r ? [Math.min(r[0], l.along), Math.max(r[1], l.along)] : [l.along, l.along]);
  }
  const along: { v: number; from: number; to: number }[] = [];
  for (const [street, [from, to]] of ranges) {
    const v = plan.lanes[street - base].at;
    along.push({ v, from: from - 1.8, to: to + 1.8 });
    for (const p of cutLine([toWorld(from - 1.8, v), toWorld(to + 1.8, v)], keepOff)) out.push({ key: 'road.fort.lane', width: LANE_WIDTH, points: p });
  }
  if (along.length) {
    // Cross lanes join the lanes they meet; the one nearest the hall also reaches the square.
    const across = plan.lanes.filter((l) => l.kind === 'across');
    const nearest = across.reduce((b, l) => (Math.abs(l.at) < Math.abs(b.at) ? l : b), across[0]);
    for (const c of across) {
      const vs = along.filter((a) => a.from <= c.at && c.at <= a.to).map((a) => a.v);
      if (c === nearest) vs.push(0);
      if (vs.length < 2) continue;
      for (const p of cutLine([toWorld(c.at, Math.min(...vs)), toWorld(c.at, Math.max(...vs))], keepOff))
        out.push({ key: 'road.fort.lane', width: LANE_WIDTH, points: p });
    }
  }
  return out;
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

/**
 * Lays the map out. Houses are placed oldest first; each takes the best free lot of its
 * community (its village's lots, or the settlement lots on its real side of the fort), so a new
 * house never moves an older one and the same data always gives the same map. Small halls come
 * after the houses, on a free lot at the fort-facing edge of their community's quarter.
 */
export function layoutMap(houses: SettlementHouse[], stages: StageInfo[] = [], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): MapLayout {
  const villages = villagesFrom(stages, places);
  const villageOf = new Map<string, Village>();
  for (const v of villages) for (const c of v.codes) villageOf.set(c, v);
  const plat = settlement();
  const placed: PlacedHouse[] = [];
  const near = new PointGrid();
  const usedSettlement = new Set<Lot>();
  const usedVillage = new Map<string, Set<Lot>>();
  const settlementHouses = new PointGrid();
  const villageHouses = new Map<string, PointGrid>();
  const take = (h: SettlementHouse, lot: Lot) => {
    placed.push({ id: h.id, x: lot.x, z: lot.z, rotation: lot.rotation });
    near.add(lot.x, lot.z);
  };

  for (const h of houses) {
    const v = villageOf.get(h.communityCode);
    const plan = v ? villagePlan(v.codes) : null;
    if (v && plan) {
      const used = usedVillage.get(v.id) ?? new Set<Lot>();
      usedVillage.set(v.id, used);
      const lot = plan.lots.find((l) => !used.has(l) && !near.near(l.x, l.z, HOUSE_GAP));
      if (lot) {
        used.add(lot);
        take(h, lot);
        const g = villageHouses.get(v.id) ?? new PointGrid();
        g.add(lot.x, lot.z);
        villageHouses.set(v.id, g);
      }
      continue;
    }
    const rnd = seeded(h.slotSeed);
    const want = (places[h.communityCode]?.bearing ?? 180) + (rnd() - 0.5) * 16;
    let best: Lot | null = null;
    let bestScore = Infinity;
    for (const l of plat.lots) {
      if (usedSettlement.has(l)) continue;
      const score = angleDiff(bearingOf(l.x, l.z), want) * 0.45 + Math.hypot(l.x, l.z) + l.noise;
      if (score < bestScore && !near.near(l.x, l.z, HOUSE_GAP)) {
        best = l;
        bestScore = score;
      }
    }
    if (best) {
      usedSettlement.add(best);
      take(h, best);
      settlementHouses.add(best.x, best.z);
    }
  }

  const halls: SmallHall[] = [];
  for (const s of [...stages].sort((a, b) => a.code.localeCompare(b.code))) {
    if (s.stage !== 'alley' || s.unionId || villageOf.has(s.code)) continue;
    const want = places[s.code]?.bearing ?? 180;
    let best: Lot | null = null;
    let bestScore = Infinity;
    for (const l of plat.lots) {
      if (usedSettlement.has(l) || near.near(l.x, l.z, HALL_GAP) || halls.some((o) => Math.hypot(o.x - l.x, o.z - l.z) < HALL_GAP * 1.6)) continue;
      const score = angleDiff(bearingOf(l.x, l.z), want) * 0.45 + Math.hypot(l.x, l.z);
      if (score < bestScore) {
        best = l;
        bestScore = score;
      }
    }
    if (best) {
      usedSettlement.add(best);
      halls.push({ code: s.code, name: s.name, x: best.x, z: best.z, rotation: best.rotation });
    }
  }

  const roads: DrawnRoad[] = linesOfEra('fort').map((t) => ({ key: 'road.fort.trail', width: TRAIL_WIDTH, points: t.points }));
  const hallLots = plat.lots.filter((l) => halls.some((h) => h.x === l.x && h.z === l.z));
  roads.push(...settlementRoads([...usedSettlement, ...hallLots]));
  for (const v of villages) {
    const plan = villagePlan(v.codes);
    if (!plan) continue;
    // Village streets keep off houses that are not the village's own (an inner village on settlement land).
    const others = new PointGrid();
    for (const p of placed) if (!villageHouses.get(v.id)?.near(p.x, p.z, 0.01)) others.add(p.x, p.z);
    roads.push(...villageRoads(plan, [...(usedVillage.get(v.id) ?? [])], others));
  }
  return { houses: placed, villages, halls, roads };
}

/** The settlement alone (every community still around the fort). */
export function layoutSettlement(houses: SettlementHouse[], places: Record<string, CommunityPlace> = COMMUNITY_PLACES): PlacedHouse[] {
  return layoutMap(houses, [], places).houses;
}
