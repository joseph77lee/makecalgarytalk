import { describe, expect, it } from 'vitest';
import { AREA, communityArea, CORRIDOR_HALF, corridorClearance, FORT_KEEP, LINES, LINKS, linesOfEra, linkStretches, PLAZA, segmentDistance } from './cityData';
import {
  HOUSE_CLEAR,
  HOUSE_GAP,
  layoutMap,
  layoutSettlement,
  settlement,
  VILLAGE_SQUARE,
  villageLots,
  villagePlan,
  villagesFrom,
  type DrawnRoad,
  type SettlementHouse,
  type StageInfo,
} from './layout';
import { bankDistance, COMMUNITY_PLACES, FORT_CLEAR, LOT_HALF, SETTLEMENT_LOTS } from './scene';

const houses = (n: number, community = 'MAH', prefix = community): SettlementHouse[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, communityCode: community, slotSeed: (i * 2654435761) % 268435456 }));
const stage = (code: string, name: string, s: StageInfo['stage']): StageInfo => ({ code, name, stage: s });

/** Distance from a point to the centre line of the nearest drawn road. */
function roadDistance(roads: DrawnRoad[], x: number, z: number): number {
  let best = Infinity;
  for (const r of roads) for (let i = 1; i < r.points.length; i++) best = Math.min(best, segmentDistance(x, z, ...r.points[i - 1], ...r.points[i]));
  return best;
}

/** Every corridor of every era, from the raw lines (independent of the index under test). */
function rawClearance(x: number, z: number): number {
  let best = Infinity;
  for (const l of LINES) {
    if (l.kind === 'road') continue;
    for (let i = 1; i < l.points.length; i++) best = Math.min(best, segmentDistance(x, z, ...l.points[i - 1], ...l.points[i]) - CORRIDOR_HALF[l.kind]);
  }
  return best;
}

const MIXED = () => [
  ...houses(60, 'MAH'),
  ...houses(50, 'BNF'),
  ...houses(40, 'TUX'),
  ...houses(40, 'HIL'),
  ...houses(40, 'DOV'),
  ...houses(30, 'ING'),
  ...houses(30, 'EVN'),
];

describe('layout data', () => {
  it('has the three Fort Era trails, the CPR line (Railway Era) and two CTrain lines (later)', () => {
    expect(linesOfEra('fort').map((l) => l.id).sort()).toEqual(['edmonton', 'macleod', 'morley']);
    expect(LINES.find((l) => l.id === 'cpr')?.era).toBe('railway');
    expect(LINES.filter((l) => l.kind === 'ctrain').map((l) => l.era)).toEqual(['later', 'later']);
  });
  it('sends the trails their real way: Macleod south, Edmonton north, Morley west', () => {
    const end = (id: string) => LINES.find((l) => l.id === id)!.points.at(-1)!;
    expect(end('macleod')[1]).toBeGreaterThan(600);
    expect(end('edmonton')[1]).toBeLessThan(-600);
    expect(end('morley')[0]).toBeLessThan(-600);
  });
  it('keeps every line out of the fort clearing', () => {
    for (const l of LINES) for (const [x, z] of l.points) expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(FORT_KEEP - 0.1);
    // Nothing within the index's reach (6) of the fort's centre.
    expect(corridorClearance(0, 0)).toBe(6);
    expect(FORT_KEEP).toBeGreaterThan(FORT_CLEAR);
  });
  it('matches the corridor index with the raw lines', () => {
    for (const [x, z] of [[0, 20], [10, 22], [-40, -60], [-92, 44], [200, 150], [-300, -200]] as const) {
      expect(Math.min(6, corridorClearance(x, z))).toBeCloseTo(Math.min(6, rawClearance(x, z)), 5);
    }
  });
  it('has community areas with homes and open land (Mahogany)', () => {
    const a = communityArea('MAH')!;
    expect(a).not.toBeNull();
    expect(a.kindAt(...a.centre)).toBeGreaterThan(0);
    let homes = 0;
    let open = 0;
    for (let x = a.bbox[0]; x < a.bbox[2]; x += 2) for (let z = a.bbox[1]; z < a.bbox[3]; z += 2) {
      const k = a.kindAt(x, z);
      if (k === AREA.homes) homes++;
      if (k === AREA.open) open++;
    }
    expect(homes).toBeGreaterThan(100);
    expect(open).toBeGreaterThan(20);
    expect(a.kindAt(a.bbox[2] + 50, a.bbox[3] + 50)).toBe(AREA.outside);
  });
});

describe('settlement', () => {
  it('gives the same layout for the same data', () => {
    expect(layoutMap(MIXED())).toEqual(layoutMap(MIXED()));
  });
  it('never moves older houses when new ones arrive', () => {
    const all = MIXED();
    const interleaved = all.map((_, i) => all[(i * 7) % all.length]).filter((h, i, a) => a.indexOf(h) === i);
    const before = layoutSettlement(interleaved.slice(0, 150));
    const after = layoutSettlement(interleaved);
    expect(after.slice(0, 150)).toEqual(before);
  });
  it('keeps houses off the water, out of the fort, apart and off every corridor', () => {
    const placed = layoutSettlement(MIXED());
    expect(placed).toHaveLength(290);
    for (const p of placed) {
      expect(bankDistance(p.x, p.z)).toBeGreaterThan(2);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeGreaterThan(FORT_CLEAR);
      expect(rawClearance(p.x, p.z)).toBeGreaterThanOrEqual(HOUSE_CLEAR - 1e-6);
    }
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) expect(Math.hypot(placed[i].x - placed[j].x, placed[i].z - placed[j].z)).toBeGreaterThanOrEqual(HOUSE_GAP - 1e-6);
  });
  it('never puts a lot on a corridor or a building lot, also where no line is drawn yet (CPR, CTrain)', () => {
    const { lots } = settlement();
    expect(lots.length).toBeGreaterThan(600);
    for (const l of lots) {
      expect(rawClearance(l.x, l.z)).toBeGreaterThanOrEqual(HOUSE_CLEAR - 1e-6);
      for (const [x, z] of SETTLEMENT_LOTS) expect(Math.abs(l.x - x) < LOT_HALF + 1 && Math.abs(l.z - z) < LOT_HALF + 1).toBe(false);
    }
    // The CPR passes south of the fort: no lot within its corridor there.
    const cpr = LINES.find((l) => l.id === 'cpr')!;
    const nearFort = cpr.points.filter(([x, z]) => Math.hypot(x, z) < 60);
    expect(nearFort.length).toBeGreaterThan(0);
  });
  it('puts a community on its real side (Mahogany south-east, Tuxedo Park north)', () => {
    const placed = layoutSettlement([...houses(10, 'MAH'), ...houses(10, 'TUX')]);
    const mah = placed.filter((p) => p.id.startsWith('MAH'));
    const tux = placed.filter((p) => p.id.startsWith('TUX'));
    expect(mah.reduce((t, p) => t + p.x, 0)).toBeGreaterThan(0);
    expect(mah.reduce((t, p) => t + p.z, 0)).toBeGreaterThan(0);
    expect(tux.reduce((t, p) => t + p.z, 0)).toBeLessThan(0);
  });
  it('stands every house on a drawn street, lane or trail, facing it', () => {
    const { houses: placed, roads: all } = layoutMap(MIXED());
    const roads = all.filter((r) => r.key !== 'road.fort.path');
    let facing = 0;
    for (const p of placed) {
      expect(roadDistance(roads, p.x, p.z)).toBeLessThan(CORRIDOR_HALF.trail + HOUSE_CLEAR + 0.6);
      // The point in front of the house is nearer a road than the house itself (not always at corners).
      const fx = p.x + Math.sin(p.rotation) * 1.5;
      const fz = p.z + Math.cos(p.rotation) * 1.5;
      if (roadDistance(roads, fx, fz) < roadDistance(roads, p.x, p.z)) facing++;
    }
    expect(facing / placed.length).toBeGreaterThan(0.9);
  });
  it('draws no roads but the lane from the gate before anyone lives there, and roads grow with houses', () => {
    const empty = layoutMap([]).roads;
    expect(empty).toHaveLength(1);
    expect(empty[0].key).toBe('road.fort.lane');
    const few = layoutMap(houses(5)).roads.length;
    const many = layoutMap(MIXED()).roads.length;
    expect(few).toBeGreaterThan(empty.length);
    expect(many).toBeGreaterThan(few);
  });
  it('lays 1,500 houses out quickly (map start), homesteads once the lots are full', () => {
    const big = Array.from({ length: 30 }, (_, i) => Object.keys(COMMUNITY_PLACES)[i * 7]).flatMap((c) => houses(50, c));
    const t = performance.now();
    const { houses: placed } = layoutMap(big, [stage('MAH', 'Mahogany', 'village')]);
    const ms = performance.now() - t;
    expect(placed.length).toBeGreaterThan(1400);
    expect(ms).toBeLessThan(2500);
  });
});

describe('villages', () => {
  it('makes a village only for an independent community — neighbours never share one (requirement v2.5)', () => {
    const v = villagesFrom([stage('EVN', 'Evanston', 'flag'), stage('TUX', 'Tuxedo Park', 'alley'), stage('HIL', 'Hillhurst', 'village'), stage('MAH', 'Mahogany', 'alley'), stage('AUB', 'Auburn Bay', 'alley')]);
    expect(v.map((x) => x.id)).toEqual(['HIL']);
    expect(v[0]).toMatchObject({ codes: ['HIL'], name: 'Hillhurst' });
  });
  it('puts the hall at the real centre, on dry land inside the outline, off streets and corridors', () => {
    for (const code of ['MAH', 'HIL', 'TUX', 'BRI', 'EVN', 'DOV', 'BEL']) {
      const [v] = villagesFrom([stage(code, code, 'village')]);
      const area = communityArea(code)!;
      expect(bankDistance(v.x, v.z), code).toBeGreaterThan(VILLAGE_SQUARE);
      expect(area.kindAt(v.x, v.z), code).toBeGreaterThan(0);
      expect(Math.hypot(v.x - area.centre[0], v.z - area.centre[1]), code).toBeLessThan(25);
      expect(corridorClearance(v.x, v.z), code).toBeGreaterThan(2);
      expect(Math.sign(v.x)).toBe(Math.sign(COMMUNITY_PLACES[code].village[0]));
    }
  });
  it('fills a village inside its outline, homes first, never on open land or a corridor', () => {
    // Mahogany's compressed outline holds about 75 lane lots (the rest of it is open land or main streets).
    const { houses: placed, villages } = layoutMap(houses(60), [stage('MAH', 'Mahogany', 'village')]);
    const area = communityArea('MAH')!;
    expect(placed).toHaveLength(60);
    let homes = 0;
    for (const p of placed) {
      const k = area.kindAt(p.x, p.z);
      expect(k).not.toBe(AREA.outside);
      expect(k).not.toBe(AREA.open);
      if (k === AREA.homes) homes++;
      expect(bankDistance(p.x, p.z)).toBeGreaterThan(2);
      expect(rawClearance(p.x, p.z)).toBeGreaterThanOrEqual(HOUSE_CLEAR - 1e-6);
      expect(Math.hypot(p.x - villages[0].x, p.z - villages[0].z)).toBeGreaterThan(VILLAGE_SQUARE);
    }
    // Most in the homes area (since M7C the lake shores are kept clear too, as the drawn water includes lakes).
    expect(homes / placed.length).toBeGreaterThan(0.55);
    // From the centre outward: the first houses are nearer the hall than the last ones.
    const d = (i: number) => Math.hypot(placed[i].x - villages[0].x, placed[i].z - villages[0].z);
    const first = [0, 1, 2, 3, 4].map(d).reduce((a, b) => a + b) / 5;
    const last = [55, 56, 57, 58, 59].map(d).reduce((a, b) => a + b) / 5;
    expect(first).toBeLessThan(last);
  });
  it('keeps houses off the real main streets and draws them once the village exists', () => {
    const before = layoutMap(houses(30), []).roads;
    const { houses: placed, roads } = layoutMap(houses(30), [stage('MAH', 'Mahogany', 'village')]);
    const plan = villagePlan(['MAH'])!;
    expect(plan.mainStreets.length).toBeGreaterThan(0);
    for (const p of placed) for (const s of plan.mainStreets) for (let i = 1; i < s.length; i++) expect(segmentDistance(p.x, p.z, ...s[i - 1], ...s[i])).toBeGreaterThan(CORRIDOR_HALF.road + HOUSE_CLEAR - 0.03);
    expect(roads.filter((r) => r.key === 'road.fort.trail').length).toBeGreaterThan(before.filter((r) => r.key === 'road.fort.trail').length);
  });
  it('gives a community without road data rule-made main streets inside its outline', () => {
    const plan = villagePlan(['BEL'])!;
    expect(plan.mainStreets.length).toBe(2);
    const area = communityArea('BEL')!;
    for (const s of plan.mainStreets) for (const [x, z] of s) expect(area.kindAt(x, z)).toBeGreaterThan(0);
  });
  it('fits every resident of a big village (overflow lots beyond the outline come last)', () => {
    const { houses: placed } = layoutMap(houses(400, 'HIL'), [stage('HIL', 'Hillhurst', 'village')]);
    expect(placed).toHaveLength(400);
  });
  it('is deterministic and never moves older village houses', () => {
    const stages = [stage('MAH', 'Mahogany', 'village'), stage('BNF', 'Banff Trail', 'alley')];
    const all = () => [...houses(12), ...houses(6, 'BNF')];
    expect(layoutMap(all(), stages)).toEqual(layoutMap(all(), stages));
    const before = layoutMap(houses(40), stages).houses;
    const after = layoutMap(houses(41), stages).houses;
    expect(after.slice(0, 40)).toEqual(before);
  });
  it('keeps village houses outside the building lots, and the lots clear of water and corridors', () => {
    const { houses: placed, villages } = layoutMap(houses(60), [stage('MAH', 'Mahogany', 'village')]);
    const lots = villageLots(villages[0]);
    expect(lots).toHaveLength(10);
    for (const [x, z] of lots) {
      expect(bankDistance(x, z)).toBeGreaterThan(LOT_HALF + 1);
      expect(rawClearance(x, z)).toBeGreaterThan(LOT_HALF);
    }
    for (const p of placed) for (const [x, z] of lots) expect(Math.abs(p.x - x) < LOT_HALF + 1 && Math.abs(p.z - z) < LOT_HALF + 1).toBe(false);
  });
  it('gives an alley community a small hall in its quarter, clear of houses', () => {
    const stages = [stage('MAH', 'Mahogany', 'village'), stage('BNF', 'Banff Trail', 'alley')];
    const { halls, houses: placed } = layoutMap([...houses(12), ...houses(6, 'BNF')], stages);
    expect(halls.map((h) => h.code)).toEqual(['BNF']);
    const hall = halls[0];
    for (const p of placed) expect(Math.hypot(p.x - hall.x, p.z - hall.z)).toBeGreaterThan(4);
    expect(bankDistance(hall.x, hall.z)).toBeGreaterThan(2);
    expect(rawClearance(hall.x, hall.z)).toBeGreaterThan(HOUSE_CLEAR - 1e-6);
  });
  it('gives a small hall to alley communities only', () => {
    const { halls } = layoutMap(houses(3), [stage('MAH', 'Mahogany', 'flag'), stage('AUB', 'Auburn Bay', 'alley'), stage('CRA', 'Cranston', 'alley')]);
    expect(halls.map((h) => h.code)).toEqual(['AUB', 'CRA']);
  });

});

describe('lots on the real terrain (M7C)', () => {
  it('never puts a house, hall or building lot on steep ground', async () => {
    const { tooSteep } = await import('./scene');
    for (const [code, kind] of [['MAH', 'village'], ['HIL', 'village'], ['TUX', 'village']] as const) {
      const { houses: placed, villages } = layoutMap(houses(40, code), [stage(code, code, kind)]);
      for (const p of placed) expect(tooSteep(p.x, p.z), `${code} ${p.x},${p.z}`).toBe(false);
      for (const v of villages) for (const [x, z] of villagePlan(v.codes)?.buildingLots ?? []) expect(tooSteep(x, z)).toBe(false);
    }
    const { houses: settlers } = layoutMap(houses(120, 'XXX'));
    for (const p of settlers) expect(tooSteep(p.x, p.z), `${p.x},${p.z}`).toBe(false);
    for (const [x, z] of SETTLEMENT_LOTS) expect(tooSteep(x, z)).toBe(false);
  });
});

describe('road meshes and crossings', () => {
  it('finds fords where drawn roads cross the rivers, with stepping stones and a ferry at the Bow by the fort', async () => {
    const { crossings, fordStones } = await import('./roadMesh');
    const { groundHeight, waterLevel } = await import('./scene');
    const lines = (r: DrawnRoad[]) => r.filter((x) => x.key !== 'road.fort.path').map((x, i) => ({ id: String(i), points: x.points }));
    // Nobody north of the Bow: no ferry (Mahogany's road fords the Elbow only).
    expect(crossings(lines(layoutMap(houses(3, 'MAH')).roads)).filter((c) => c.ferry)).toEqual([]);
    // Tuxedo Park lies north of the Bow: its road fords the river by the fort, with the ferry beside it.
    const list = crossings(lines(layoutMap(houses(3, 'TUX')).roads));
    expect(list.filter((c) => c.ferry)).toHaveLength(1);
    for (const c of list) {
      expect(bankDistance(...c.from)).toBeGreaterThan(-0.1);
      expect(bankDistance(...c.to)).toBeGreaterThan(-0.1);
      expect(Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1])).toBeLessThanOrEqual(41);
    }
    const stones = fordStones(list.filter((c) => c.ferry));
    expect(stones.length).toBeGreaterThan(5);
    for (const c of list) expect(c.y).toBeCloseTo(waterLevel((c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2) + 0.02, 5);
    // The stones sit on the water, above the riverbed.
    for (const st of stones) expect(st.y).toBeGreaterThan(groundHeight(st.x, st.z));
  });
  it('merges the roads into one mesh per asset key, lying on the drawn ground', async () => {
    const { roadMeshes } = await import('./roadMesh');
    const { groundHeight } = await import('./scene');
    const { roads } = layoutMap(MIXED());
    const meshes = roadMeshes(roads, 'summer');
    expect([...meshes.keys()].sort()).toEqual(['road.fort.lane', 'road.fort.path', 'road.fort.trail']);
    for (const m of meshes.values()) {
      for (let i = 0; i < m.positions.length; i += 30) {
        const [x, y, z] = [m.positions[i], m.positions[i + 1], m.positions[i + 2]];
        expect(y - groundHeight(x, z)).toBeGreaterThan(0.01);
        expect(y - groundHeight(x, z)).toBeLessThan(0.1);
      }
    }
  });
  it('lets a road dip under the river at a ford instead of floating on the water', async () => {
    const { roadMeshes } = await import('./roadMesh');
    const { groundHeight } = await import('./scene');
    const m = roadMeshes(layoutMap(houses(3, 'TUX')).roads, 'summer').get('road.fort.trail')!;
    let under = 0;
    for (let i = 0; i < m.positions.length; i += 3) {
      const [x, y, z] = [m.positions[i], m.positions[i + 1], m.positions[i + 2]];
      expect(y - groundHeight(x, z)).toBeLessThan(0.1);
      if (Math.max(Math.abs(x), Math.abs(z)) < 140 && bankDistance(x, z) < -1) under++;
    }
    expect(under).toBeGreaterThan(5);
  });
  it('joins road pieces that continue one another into one line', async () => {
    const { joinChains } = await import('./layout');
    const joined = joinChains([
      { key: 'road.fort.lane', width: 0.8, points: [[0, 0], [5, 0]] },
      { key: 'road.fort.lane', width: 0.8, points: [[5, 0], [8, 4]] },
      { key: 'road.fort.lane', width: 0.8, points: [[20, 0], [25, 0]] },
    ]);
    expect(joined).toHaveLength(2);
    expect(joined[0].points).toEqual([[0, 0], [5, 0], [8, 4]]);
    // Three roads meeting at one spot stay apart (a junction).
    const junction = joinChains([
      { key: 'road.fort.lane', width: 0.8, points: [[0, 0], [5, 0]] },
      { key: 'road.fort.lane', width: 0.8, points: [[5, 0], [8, 4]] },
      { key: 'road.fort.lane', width: 0.8, points: [[5, 0], [8, -4]] },
    ]);
    expect(junction).toHaveLength(3);
  });
});

describe('roads lead to residents (requirement v2.4)', () => {
  it('links every community’s village to the plaza through one tree', () => {
    expect(LINKS.length).toBeGreaterThan(200);
    LINKS.forEach((l, i) => {
      expect(l.parent).toBeLessThan(i);
      if (l.parent >= 0) {
        const parent = LINKS[l.parent];
        expect(l.join).toBeLessThan(parent.points.length);
        // The link starts on its parent's road.
        const a = parent.points[l.join];
        const b = parent.points[Math.min(l.join + 1, parent.points.length - 1)];
        expect(segmentDistance(l.points[0][0], l.points[0][1], ...a, ...b)).toBeLessThan(0.6);
      } else {
        expect(l.points[0]).toEqual(PLAZA);
      }
      expect(communityArea(l.code)?.centre).toEqual(l.points[l.points.length - 1]);
    });
  });
  it('draws a village’s link down to the plaza, and nothing for villages that do not exist', () => {
    expect(linkStretches([])).toEqual([]);
    const stretches = linkStretches(['MAH']);
    expect(stretches.some((s) => s.some((p) => Math.hypot(p[0] - PLAZA[0], p[1] - PLAZA[1]) < 0.5))).toBe(true);
    const end = communityArea('MAH')!.centre;
    expect(stretches.some((s) => s.some((p) => Math.hypot(p[0] - end[0], p[1] - end[1]) < 0.5))).toBe(true);
    const before = layoutMap(houses(5, 'MAH')).roads.filter((r) => r.width === 1.3).length;
    const after = layoutMap(houses(5, 'MAH'), [stage('MAH', 'Mahogany', 'village')]).roads.filter((r) => r.width === 1.3).length;
    expect(before).toBe(0);
    expect(after).toBeGreaterThan(0);
  });
  it('connects a settlement house to the plaza by its drawn roads', () => {
    const { roads } = layoutMap(houses(1, 'TUX'));
    const drawn = roads.filter((r) => r.key !== 'road.fort.path');
    expect(drawn.some((r) => r.points.some((p) => Math.hypot(p[0] - PLAZA[0], p[1] - PLAZA[1]) < 0.6))).toBe(true);
    // Roads are only drawn toward that one house: far fewer than the whole network.
    expect(drawn.length).toBeLessThan(settlement().tree.branches.length / 4);
  });
  it('keeps settlement lanes out of the rivers (roads may ford them)', () => {
    for (const b of settlement().tree.branches) if (b.kind === 'lane') for (const [x, z] of b.points) expect(bankDistance(x, z)).toBeGreaterThan(0.3);
  });
  it('gives every quarter with dry land near the fort a road from the plaza', () => {
    const s = settlement();
    expect(s.anchors.filter(Boolean).length).toBeGreaterThanOrEqual(12);
    expect(s.lots.length).toBeGreaterThan(600);
  });
});
