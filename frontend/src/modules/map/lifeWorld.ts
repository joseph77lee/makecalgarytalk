/**
 * The places the map's life uses (requirement.md v2.5 §4a), built once from the layout: where people
 * may walk, the river bank by the fort, woods for deer, far prairie for bison, where boats
 * start, chimneys for smoke and where the cat hides today. Pure.
 */
import { PLAZA } from './cityData';
import type { AnimalWorld } from './lifeSim';
import { CABIN_HALF, CABINS, COMMON_PLACES, COOP, doorway, footprintOf, snowDaySnowman, STABLE } from './npcPlaces';
import { cabinDoor, HEN_YARD, nearestWalkable, route, type NpcWorld } from './npcSim';
import { Obstacles, type Footprint } from './obstacles';
import { bankDistance, FORT_HALF, MARKET_HALF, MARKET_LOT, NOTICE_BOARD, waterLevel, type Vec2 } from './scene';

export interface LifeHouse {
  id: string;
  x: number;
  z: number;
  rotation: number;
  communityCode: string;
  dormant: boolean;
  /** Chimney top above the ground. */
  top: number;
  /** Half the house's footprint width. */
  half: number;
}

const FORT_KEEP = FORT_HALF + 0.7;
/** Dry land (not the rivers). */
export const dry = (x: number, z: number) => bankDistance(x, z) > 0.6;
/** Dry land outside the fort's walls. */
export const walkable = (x: number, z: number) => dry(x, z) && !(Math.abs(x) < FORT_KEEP && Math.abs(z) < FORT_KEEP);

/** Does a straight walk cross water (sampled every unit)? */
export function crossesWater(a: Vec2, b: Vec2): boolean {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(d));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (bankDistance(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) < 0.2) return true;
  }
  return false;
}

/** Points on a ring grid around `centre` that pass `test`, nearest first, at least `gap` apart. */
function pick(centre: Vec2, from: number, to: number, test: (x: number, z: number) => boolean, count: number, gap: number): Vec2[] {
  const found: { p: Vec2; d: number }[] = [];
  for (let r = from; r <= to; r += 1.5) {
    const steps = Math.max(12, Math.round((2 * Math.PI * r) / 1.5));
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const p: Vec2 = [centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r];
      if (test(p[0], p[1])) found.push({ p, d: r });
    }
  }
  const out: Vec2[] = [];
  for (const f of found.sort((a, b) => a.d - b.d)) {
    if (out.every((q) => Math.hypot(q[0] - f.p[0], q[1] - f.p[1]) >= gap)) out.push(f.p);
    if (out.length >= count) break;
  }
  return out;
}

/** In front of a house's door (houses face their road), just outside its footprint. */
export const doorOf = (h: LifeHouse): Vec2 => {
  const d = Math.max(1.6, h.half + 0.5);
  return [h.x + Math.sin(h.rotation) * d, h.z + Math.cos(h.rotation) * d];
};

/** How many NPC routes are worked out in one frame (lifeView refills the budget each frame). */
export const ROUTES_PER_FRAME = 3;

/** What stands on the map and must be walked around (besides the fort, which `walkable` keeps out). */
export interface MapThings {
  houses: LifeHouse[];
  /** Settlement and village buildings (finished or scaffolded) and small halls: x, z, facing. */
  buildings: { x: number; z: number; rotation: number }[];
  halls: { x: number; z: number; rotation: number }[];
  /** Village squares (their hall stands behind the centre). */
  villages: { x: number; z: number }[];
  trees: { x: number; z: number; scale: number }[];
  signposts: Vec2[];
  /** Other footprints (the Railway Era's station, general store and post office). */
  extra?: Footprint[];
}

/** The obstacle grid people and animals walk around (obstacles.ts). */
export function buildObstacles(things: MapThings): Obstacles {
  const o = new Obstacles(dry);
  // The fort: nobody walks inside its walls (`walkable` keeps it out too).
  o.addFootprint({ x: 0, z: 0, hx: FORT_KEEP, hz: FORT_KEEP, rotation: 0 }, 0);
  // House models are a little narrower than their width at the eaves.
  for (const h of things.houses) o.addFootprint({ x: h.x, z: h.z, hx: h.half * 0.85, hz: h.half * 0.85, rotation: h.rotation });
  for (const b of [...things.buildings, ...things.halls]) o.addFootprint({ x: b.x, z: b.z, hx: 2, hz: 1.6, rotation: b.rotation });
  for (const v of things.villages) {
    const r = Math.atan2(-v.x, -v.z);
    o.addFootprint({ x: v.x - Math.sin(r) * 1.5, z: v.z - Math.cos(r) * 1.5, hx: 2.9, hz: 2.1, rotation: r });
  }
  const fixed: Footprint[] = [
    { x: NOTICE_BOARD[0], z: NOTICE_BOARD[1], hx: 0.9, hz: 0.15, rotation: 0 },
    { x: MARKET_LOT[0], z: MARKET_LOT[1], hx: MARKET_HALF, hz: MARKET_HALF, rotation: 0 },
    // The fort's two corner blockhouses stand out past the palisade (models.tsx FortModel).
    { x: -FORT_HALF, z: -FORT_HALF, hx: 1, hz: 1, rotation: 0 },
    { x: FORT_HALF, z: FORT_HALF, hx: 1, hz: 1, rotation: 0 },
  ];
  // The NPCs' own cabins.
  for (const c of Object.values(CABINS)) fixed.push({ x: c.at[0], z: c.at[1], hx: CABIN_HALF, hz: CABIN_HALF, rotation: c.rotation });
  // What they work at: the woodpile, the table and the horses' trough.
  const [wood, table, trough] = [COMMON_PLACES.woodpile, COMMON_PLACES.table, COMMON_PLACES.trough];
  fixed.push({ x: wood[0], z: wood[1], hx: 0.5, hz: 0.5, rotation: 0 }, { x: table[0], z: table[1], hx: 0.9, hz: 0.3, rotation: 0 }, { x: trough[0], z: trough[1], hx: 0.75, hz: 0.22, rotation: 0 });
  const [cx, cz] = COMMON_PLACES.chess;
  fixed.push({ x: cx, z: cz, hx: 0.2, hz: 0.2, rotation: 0 });
  fixed.push(footprintOf(STABLE), footprintOf(COOP));
  const [sx, sz] = snowDaySnowman(PLAZA);
  o.addDisc({ x: sx, z: sz, r: 0.22 }, 0.1);
  // Nobody steps into the cook's fire (the cook stands 0.75 from it, the seats are farther out).
  o.addDisc({ x: COMMON_PLACES.fire[0], z: COMMON_PLACES.fire[1], r: 0.42 }, 0.1);
  for (const f of [...fixed, ...(things.extra ?? [])]) o.addFootprint(f);
  for (const t of things.trees) o.addDisc({ x: t.x, z: t.z, r: 0.22 * t.scale }, 0.15);
  for (const [x, z] of things.signposts) o.addDisc({ x, z, r: 0.12 }, 0.1);
  return o;
}

export function buildNpcWorld(houses: LifeHouse[], villages: { codes: string[]; x: number; z: number }[], plaza: Vec2, obstacles?: Obstacles, railway?: NpcWorld['railway']): NpcWorld {
  const villageCodes = new Set(villages.flatMap((v) => v.codes));
  const settlement = houses.filter((h) => !villageCodes.has(h.communityCode));
  const open = obstacles ? (x: number, z: number) => obstacles.open(x, z) : walkable;
  const bank = pick([0, 0], 8, 45, (x, z) => {
    const d = bankDistance(x, z);
    return d > 0.7 && d < 1.5 && walkable(x, z);
  }, 8, 4);
  return {
    walkable: open,
    crossesWater,
    path: obstacles ? (a, b) => obstacles.path(a, b) : undefined,
    routeBudget: obstacles
      ? {
          left: ROUTES_PER_FRAME,
          refill() {
            this.left = ROUTES_PER_FRAME;
          },
        }
      : undefined,
    villages: villages.map((v) => ({ code: v.codes[0], x: v.x, z: v.z, active: houses.filter((h) => v.codes.includes(h.communityCode) && !h.dormant).length })),
    settlementActive: settlement.filter((h) => !h.dormant).length,
    plaza,
    gate: [0, FORT_HALF + 1.2],
    market: nearestWalkable({ walkable: open } as NpcWorld, [MARKET_LOT[0] - MARKET_HALF - 0.8, MARKET_LOT[1] + 3]),
    bank,
    railway,
  };
}

export function buildAnimalWorld(plaza: Vec2, obstacles?: Obstacles): AnimalWorld {
  const open = obstacles ? (x: number, z: number) => obstacles.open(x, z) : walkable;
  const w = { walkable: open } as NpcWorld;
  return {
    walkable: open,
    path: (a, b) => route({ walkable: open, crossesWater, plaza, path: obstacles ? (p, q) => obstacles.path(p, q) : undefined } as NpcWorld, a, b),
    stable: { door: nearestWalkable(w, doorway(STABLE, 1)), inside: STABLE.at },
    coop: { door: nearestWalkable(w, doorway(COOP)), inside: COOP.at },
    kennel: { door: nearestWalkable(w, cabinDoor(CABINS.farmer, 3)), inside: CABINS.farmer.at },
    trough: COMMON_PLACES.trough,
    fire: COMMON_PLACES.fire,
    near: pick([0, 0], 24, 40, (x, z) => bankDistance(x, z) > 2 && open(x, z), 3, 16),
    clear: obstacles ? (a, b) => obstacles.clear(a, b) : undefined,
    paddock: nearestWalkable(w, [-14, -2]),
    yard: nearestWalkable(w, HEN_YARD),
    woods: pick([0, 0], 45, 120, (x, z) => {
      const d = bankDistance(x, z);
      return d > 3 && d < 8 && walkable(x, z);
    }, 3, 30),
    prairie: pick([0, 0], 105, 140, (x, z) => bankDistance(x, z) > 15 && walkable(x, z), 2, 40),
    plaza,
  };
}

/** Where canoes and the raft start: in the rivers upstream of the fort (the Bow to the west, the Elbow to the south-west). */
export function boatStarts(): Vec2[] {
  const inRiver = (x: number, z: number) => bankDistance(x, z) < -2 && waterLevel(x, z) > -50;
  const bow = pick([-90, -60], 0, 40, inRiver, 2, 12);
  const elbow = pick([-40, 70], 0, 35, inRiver, 1, 12);
  return [...bow.slice(0, 1), ...elbow, ...bow.slice(1)];
}

/** Trail pieces near the fort (riders and carts travel them). */
export function nearbyTrails(roads: { key: string; points: Vec2[] }[], limit = 140): Vec2[][] {
  const out: Vec2[][] = [];
  for (const r of roads) {
    if (r.key !== 'road.fort.trail') continue;
    let piece: Vec2[] = [];
    for (const p of r.points) {
      if (Math.max(Math.abs(p[0]), Math.abs(p[1])) < limit) piece.push(p);
      else {
        if (piece.length > 1) out.push(piece);
        piece = [];
      }
    }
    if (piece.length > 1) out.push(piece);
  }
  return out;
}

/** Where the cat hides on a Calgary day: behind one of the settlement's houses, a different one each day. */
export function catSpot(calgaryDay: string, houses: LifeHouse[]): Vec2 | null {
  if (!houses.length) return null;
  let h = 7;
  for (const ch of calgaryDay) h = (h * 31 + ch.charCodeAt(0)) % 100003;
  const house = houses[h % houses.length];
  const back: Vec2 = [house.x - Math.sin(house.rotation) * 1.9, house.z - Math.cos(house.rotation) * 1.9];
  return nearestWalkable({ walkable } as NpcWorld, back, 4);
}
