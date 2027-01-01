import { describe, expect, it } from 'vitest';
import { corridorClearance, LINK_INDEX, PLAZA, segmentDistance } from './cityData';
import { settlement, villagePlan } from './layout';
import { buildObstacles } from './lifeWorld';
import { CABIN_HALF, CABINS, COMMON_PLACES, COOP, doorway, footprintOf, SCHOOL, snowDaySnowman, STABLE } from './npcPlaces';
import { SEATS } from './npcLife';
import { fireSeat } from './npcSim';
import { railwayFootprints, railwaySpots, sampleTrack, STATION_HALF, stationSpot } from './railwayLine';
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
  it('stands the station clear of the carriages and of the houses behind it, the platform across the rails', () => {
    const track = sampleTrack();
    const st = stationSpot(track)!;
    // Its front wall is clear of the carriages (0.4 wide either side of the track).
    for (let k = -STATION_HALF[0]; k <= STATION_HALF[0]; k += 0.4) {
      const x = st.x + Math.sin(st.rotation) * STATION_HALF[1] + Math.cos(st.rotation) * k;
      const z = st.z + Math.cos(st.rotation) * STATION_HALF[1] - Math.sin(st.rotation) * k;
      expect(Math.min(...track.map((p) => Math.hypot(p.x - x, p.z - z)))).toBeGreaterThan(0.55);
    }
    for (const [x, z] of SETTLEMENT_LOTS) expect(Math.max(Math.abs(x - st.x) - STATION_HALF[0], Math.abs(z - st.z) - STATION_HALF[1])).toBeGreaterThan(1.5);
    for (const p of [railwaySpots()!.platform, railwaySpots()!.platformB]) {
      expect(Math.min(...track.map((q) => Math.hypot(q.x - p[0], q.z - p[1])))).toBeGreaterThan(0.8);
      expect(Math.hypot(p[0] - st.x, p[1] - st.z)).toBeGreaterThan(STATION_HALF[1] + 0.3);
    }
  }, 60_000);
  it('stands the stable, the coop and the school on free, dry, level ground too, their doors open', () => {
    const shelters = Object.entries({ STABLE, COOP, SCHOOL });
    for (const [k, b] of shelters) {
      const half = Math.hypot(b.hx, b.hz);
      const [x, z] = b.at;
      const { lot, road } = nearestPlanned(x, z);
      expect(lot, `${k} lot`).toBeGreaterThan(half + 1.6);
      expect(road, `${k} road`).toBeGreaterThan(half + 0.5);
      expect(Math.min(corridorClearance(x, z), LINK_INDEX.clearance(x, z)), `${k} corridor`).toBeGreaterThan(half + 0.4);
      expect(onRailwayLot(x, z, half * 0.7), k).toBe(false);
      expect(bankDistance(x, z), k).toBeGreaterThan(half + 0.8);
      expect(tooSteep(x, z), k).toBe(false);
      expect(Math.max(Math.abs(x), Math.abs(z)) - FORT_HALF - half, `${k} fort`).toBeGreaterThan(0.9);
      expect(Math.max(Math.abs(x - MARKET_LOT[0]), Math.abs(z - MARKET_LOT[1])) - MARKET_HALF - half, `${k} market`).toBeGreaterThan(0.9);
      for (const c of cabins) expect(Math.hypot(c.x - x, c.z - z), `${k}–${c.k}`).toBeGreaterThan(CABIN_HALF + half);
      for (const p of places) expect(Math.hypot(p.x - x, p.z - z), `${k}–${p.k}`).toBeGreaterThan(half + 1);
    }
    const o = buildObstacles({ houses: [], buildings: SETTLEMENT_LOTS.map(([x, z]) => ({ x, z, rotation: 0 })), halls: [], villages: [], trees: [], signposts: [], extra: railwayFootprints() });
    for (const [k, b] of shelters) {
      expect(o.covered(...b.at), k).toBe(true);
      expect(o.open(...doorway(b, 0.8)), `${k} door`).toBe(true);
      expect(o.path(doorway(b, 0.8), PLAZA), k).not.toBeNull();
    }
    expect(footprintOf(SCHOOL).hx).toBe(SCHOOL.hx);
  }, 60_000);
  it('draws water at the river’s edge and keeps the fire and the woodlot dry', () => {
    const at = (p: Vec2) => bankDistance(p[0], p[1]);
    expect(at(COMMON_PLACES.water)).toBeGreaterThan(0.6);
    expect(at(COMMON_PLACES.water)).toBeLessThan(2);
    expect(at(COMMON_PLACES.fire)).toBeGreaterThan(3);
    expect(at(COMMON_PLACES.woodlot)).toBeGreaterThan(3);
    for (const k of ['woodpile', 'table', 'trough', 'cart', 'chess'] as const) expect(at(COMMON_PLACES[k]), k).toBeGreaterThan(0.6);
  });
  it('keeps everyone out of the fire, and leaves the cook and the seats their places round it', () => {
    const o = buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [] });
    const [x, z] = COMMON_PLACES.fire;
    for (const [dx, dz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) expect(o.open(x + dx, z + dz), `${dx},${dz}`).toBe(false);
    expect(o.open(x, z - 0.75)).toBe(true);
    for (let i = 0; i < SEATS; i++) expect(o.open(...fireSeat(i)), `seat ${i}`).toBe(true);
    // Nor does anyone stand in the snow day's snowman.
    expect(o.open(...snowDaySnowman(PLAZA))).toBe(false);
    // The way across goes round it.
    const way = o.path([x - 2, z], [x + 2, z]);
    expect(way?.length).toBeGreaterThan(1);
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
