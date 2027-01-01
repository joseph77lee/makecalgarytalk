import { describe, expect, it } from 'vitest';
import { corridorClearance, LINK_INDEX, PLAZA, segmentDistance } from './cityData';
import { settlement, villagePlan } from './layout';
import { buildObstacles } from './lifeWorld';
import { CABIN_HALF, CABINS, COMMON_PLACES } from './npcPlaces';
import { bankDistance, COMMUNITY_PLACES, FORT_HALF, MARKET_HALF, MARKET_LOT, NOTICE_BOARD, onRailwayLot, SETTLEMENT_LOTS, tooSteep, type Vec2 } from './scene';

const cabins = Object.entries(CABINS).map(([k, c]) => ({ k, x: c.at[0], z: c.at[1], rotation: c.rotation }));
const places = Object.entries(COMMON_PLACES).map(([k, p]) => ({ k, x: p[0], z: p[1] }));
/** Just outside a cabin's door. */
const door = (c: { x: number; z: number; rotation: number }): Vec2 => [c.x + Math.sin(c.rotation) * (CABIN_HALF + 0.6), c.z + Math.cos(c.rotation) * (CABIN_HALF + 0.6)];

/** Distance to the nearest house or building lot, and to the nearest road or lane, that any community can have. */
function nearestPlanned(x: number, z: number): { lot: number; road: number } {
  let lot = Math.min(...SETTLEMENT_LOTS.map(([a, b]) => Math.hypot(a - x, b - z)));
  let road = Infinity;
  for (const p of [settlement(), ...Object.keys(COMMUNITY_PLACES).map((c) => villagePlan([c]))]) {
    if (!p) continue;
    for (const l of p.lots) lot = Math.min(lot, Math.hypot(l.x - x, l.z - z));
    if ('buildingLots' in p) for (const [a, b] of p.buildingLots) lot = Math.min(lot, Math.hypot(a - x, b - z));
    for (const b of p.tree.branches)
      for (let i = 1; i < b.points.length; i++) road = Math.min(road, segmentDistance(x, z, ...b.points[i - 1], ...b.points[i]));
  }
  return { lot, road };
}

describe('where the NPCs live and work', () => {
  it('keeps the cabins off every lot, road, trail and rail any community can have', () => {
    for (const c of cabins) {
      const { lot, road } = nearestPlanned(c.x, c.z);
      expect(lot, `${c.k} lot`).toBeGreaterThan(3.9);
      expect(road, `${c.k} road`).toBeGreaterThan(CABIN_HALF + 0.8);
      expect(corridorClearance(c.x, c.z), `${c.k} corridor`).toBeGreaterThan(CABIN_HALF + 0.4);
      expect(LINK_INDEX.clearance(c.x, c.z), `${c.k} link`).toBeGreaterThan(CABIN_HALF + 0.4);
      expect(onRailwayLot(c.x, c.z, CABIN_HALF), c.k).toBe(false);
    }
  }, 60_000);
  it('keeps the shared places off lots and roads too', () => {
    for (const p of places) {
      const { lot, road } = nearestPlanned(p.x, p.z);
      expect(lot, `${p.k} lot`).toBeGreaterThan(3.4);
      expect(road, `${p.k} road`).toBeGreaterThan(1.2);
      expect(corridorClearance(p.x, p.z), `${p.k} corridor`).toBeGreaterThan(1.2);
    }
  }, 60_000);
  it('stands the cabins on dry, level ground clear of the fort, the market, the board, the plaza and each other', () => {
    for (const c of cabins) {
      expect(bankDistance(c.x, c.z), c.k).toBeGreaterThan(CABIN_HALF + 1);
      expect(tooSteep(c.x, c.z), c.k).toBe(false);
      expect(Math.max(Math.abs(c.x), Math.abs(c.z)) - FORT_HALF - CABIN_HALF, `${c.k} fort`).toBeGreaterThan(1.5);
      expect(Math.max(Math.abs(c.x - MARKET_LOT[0]), Math.abs(c.z - MARKET_LOT[1])) - MARKET_HALF - CABIN_HALF, `${c.k} market`).toBeGreaterThan(1);
      expect(Math.hypot(c.x - NOTICE_BOARD[0], c.z - NOTICE_BOARD[1])).toBeGreaterThan(5);
      for (const o of cabins) if (o !== c) expect(Math.hypot(o.x - c.x, o.z - c.z), `${c.k}–${o.k}`).toBeGreaterThan(CABIN_HALF * 2 + 0.9);
    }
  });
  it('draws water at the river’s edge and keeps the fire and the woodlot dry', () => {
    const at = (p: Vec2) => bankDistance(p[0], p[1]);
    expect(at(COMMON_PLACES.water)).toBeGreaterThan(0.6);
    expect(at(COMMON_PLACES.water)).toBeLessThan(2);
    expect(at(COMMON_PLACES.fire)).toBeGreaterThan(3);
    expect(at(COMMON_PLACES.woodlot)).toBeGreaterThan(3);
    for (const k of ['woodpile', 'table', 'trough', 'cart', 'chess'] as const) expect(at(COMMON_PLACES[k]), k).toBeGreaterThan(0.6);
  });
  it('can be walked to: from every door to the plaza, the fire, the water and the woodlot', () => {
    const o = buildObstacles({ houses: cabins.map((c) => ({ id: c.k, x: c.x, z: c.z, rotation: c.rotation, communityCode: '', dormant: false, top: 2, half: CABIN_HALF })), buildings: SETTLEMENT_LOTS.map(([x, z]) => ({ x, z, rotation: 0 })), halls: [], villages: [], trees: [], signposts: [] });
    for (const c of cabins) {
      const d = door(c);
      expect(o.open(...d), `${c.k} door`).toBe(true);
      for (const to of [PLAZA, COMMON_PLACES.fire, COMMON_PLACES.water, COMMON_PLACES.woodlot]) {
        const path = o.path(d, to);
        expect(path, `${c.k} → ${to}`).not.toBeNull();
        let wet = false;
        let from = d;
        for (const p of path!) {
          const n = Math.ceil(Math.hypot(p[0] - from[0], p[1] - from[1]) * 4);
          for (let i = 1; i <= n; i++) if (bankDistance(from[0] + ((p[0] - from[0]) * i) / n, from[1] + ((p[1] - from[1]) * i) / n) < 0) wet = true;
          from = p;
        }
        expect(wet, `${c.k} → ${to} wades`).toBe(false);
      }
    }
  });
});
