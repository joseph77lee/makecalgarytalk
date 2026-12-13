/**
 * The places the map's life uses (requirement.md v2.5 §4a), built once from the layout: where people
 * live and may walk, the river bank by the fort, woods for deer, far prairie for bison, where boats
 * start, chimneys for smoke and where the cat hides today. Pure.
 */
import type { AnimalWorld } from './lifeSim';
import { nearestWalkable, type NpcWorld } from './npcSim';
import { bankDistance, FORT_HALF, MARKET_LOT, waterLevel, type Vec2 } from './scene';

export interface LifeHouse {
  id: string;
  x: number;
  z: number;
  rotation: number;
  communityCode: string;
  dormant: boolean;
  /** Chimney top above the ground. */
  top: number;
}

const FORT_KEEP = FORT_HALF + 0.7;
/** Dry land outside the fort's walls. */
export const walkable = (x: number, z: number) => bankDistance(x, z) > 0.6 && !(Math.abs(x) < FORT_KEEP && Math.abs(z) < FORT_KEEP);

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

/** In front of a house's door (houses face their road). */
export const doorOf = (h: LifeHouse): Vec2 => [h.x + Math.sin(h.rotation) * 1.6, h.z + Math.cos(h.rotation) * 1.6];

export function buildNpcWorld(houses: LifeHouse[], villages: { codes: string[]; x: number; z: number }[], plaza: Vec2): NpcWorld {
  const villageCodes = new Set(villages.flatMap((v) => v.codes));
  const settlement = houses.filter((h) => !villageCodes.has(h.communityCode));
  const homes = settlement.map(doorOf).map((p) => nearestWalkable({ walkable } as NpcWorld, p, 4));
  const bank = pick([0, 0], 8, 45, (x, z) => {
    const d = bankDistance(x, z);
    return d > 0.7 && d < 1.5 && walkable(x, z);
  }, 8, 4);
  return {
    walkable,
    crossesWater,
    homes,
    villages: villages.map((v) => ({ code: v.codes[0], x: v.x, z: v.z, active: houses.filter((h) => v.codes.includes(h.communityCode) && !h.dormant).length })),
    settlementActive: settlement.filter((h) => !h.dormant).length,
    plaza,
    gate: [0, FORT_HALF + 1.2],
    market: nearestWalkable({ walkable } as NpcWorld, [MARKET_LOT[0] - 3.5, MARKET_LOT[1] + 3]),
    bank,
  };
}

export function buildAnimalWorld(plaza: Vec2): AnimalWorld {
  const w = { walkable } as NpcWorld;
  return {
    walkable,
    paddock: nearestWalkable(w, [-14, -2]),
    yard: nearestWalkable(w, [9, -8]),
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
