import { describe, expect, it } from 'vitest';
import {
  bankDistance,
  bankDistanceExact,
  bubbleLine,
  CITY,
  CITY_HALF,
  cityTreeSpots,
  COMMUNITY_PLACES,
  FORT_CLEAR,
  layoutMap,
  layoutSettlement,
  LOT_HALF,
  SETTLEMENT_LOTS,
  villageLots,
  RIVERS,
  unionName,
  VILLAGE_SQUARE,
  villagesFrom,
  seeded,
  terrainHeight,
  treeSpots,
  WATER_Y,
  type SettlementHouse,
  type StageInfo,
} from './scene';

const houses = (n: number, community = 'MAH'): SettlementHouse[] =>
  Array.from({ length: n }, (_, i) => ({ id: `h${i}`, communityCode: community, slotSeed: (i * 2654435761) % 268435456 }));

describe('scene data', () => {
  it('has the Bow and the Elbow', () => expect(new Set(RIVERS.map((r) => r.name))).toEqual(new Set(['Bow River', 'Elbow River'])));
  it('puts the fort on dry land', () => expect(bankDistance(0, 0)).toBeGreaterThan(2));
  it('has the real direction of communities (Mahogany to the south-east)', () => {
    expect(COMMUNITY_PLACES.MAH.bearing).toBeGreaterThan(120);
    expect(COMMUNITY_PLACES.MAH.bearing).toBeLessThan(170);
  });
  it('has water north of the fort (the Bow)', () => {
    let wet = false;
    for (let z = 0; z > -80 && !wet; z -= 1) wet = bankDistance(0, z) < 0;
    expect(wet).toBe(true);
  });
});

describe('bank distance field', () => {
  it('matches the exact polygon distance within the field resolution', () => {
    for (const [x, z] of [[0, 0], [-40, -20], [12, 45], [30, -10], [-80, 60], [5, -30]] as const) {
      const exact = Math.max(-25, Math.min(25, bankDistanceExact(x, z)));
      expect(Math.abs(bankDistance(x, z) - exact)).toBeLessThan(1.5);
    }
  });
  it('agrees on wet and dry away from the banks', () => {
    let checked = 0;
    for (let x = -140; x <= 140; x += 7)
      for (let z = -140; z <= 140; z += 7) {
        const exact = bankDistanceExact(x, z);
        if (Math.abs(exact) > 2) {
          expect(Math.sign(bankDistance(x, z))).toBe(Math.sign(exact));
          checked++;
        }
      }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('terrainHeight', () => {
  it('is below the water in the river', () => {
    let z = 0;
    while (bankDistance(0, z) >= 0) z -= 1;
    expect(terrainHeight(0, z)).toBeLessThan(WATER_Y);
  });
  it('is flat and dry at the fort', () => expect(terrainHeight(0, 0)).toBeCloseTo(1.15, 1));
});

describe('layoutSettlement', () => {
  it('gives the same layout for the same data', () => {
    expect(layoutSettlement(houses(30))).toEqual(layoutSettlement(houses(30)));
  });
  it('never moves older houses when a new one arrives', () => {
    const before = layoutSettlement(houses(25));
    const after = layoutSettlement(houses(26));
    expect(after.slice(0, 25)).toEqual(before);
  });
  it('keeps houses off the water, out of the fort and apart', () => {
    const placed = layoutSettlement([...houses(40), ...houses(40, 'BNF').map((h) => ({ ...h, id: `b${h.id}` }))]);
    expect(placed).toHaveLength(80);
    for (const p of placed) {
      expect(bankDistance(p.x, p.z)).toBeGreaterThan(2);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeGreaterThan(FORT_CLEAR);
    }
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) expect(Math.hypot(placed[i].x - placed[j].x, placed[i].z - placed[j].z)).toBeGreaterThan(3);
  });
  it('puts a community on its real side (Mahogany south-east of the fort)', () => {
    const [p] = layoutSettlement(houses(1));
    expect(p.x).toBeGreaterThan(0);
    expect(p.z).toBeGreaterThan(0);
  });
});

describe('city view', () => {
  it('has the Bow, the Elbow and the Glenmore Reservoir across the city', () => {
    expect(new Set(CITY.rivers.map((r) => r.name))).toEqual(new Set(['Bow River', 'Elbow River', 'Glenmore Reservoir']));
  });
  it('keeps true scale near the fort and fits every community on the city ground', () => {
    for (const [code, p] of Object.entries(COMMUNITY_PLACES)) {
      const r = Math.hypot(...p.village);
      if (p.km * 100 <= CITY.r0) expect(r).toBeCloseTo(p.km * 100, 0);
      expect(Math.max(Math.abs(p.village[0]), Math.abs(p.village[1])), code).toBeLessThan(CITY_HALF - 20);
    }
  });
  it('keeps real directions (Mahogany south-east, Tuxedo Park north)', () => {
    const [mx, mz] = COMMUNITY_PLACES.MAH.village;
    expect(mx).toBeGreaterThan(0);
    expect(mz).toBeGreaterThan(0);
    expect(COMMUNITY_PLACES.TUX.village[1]).toBeLessThan(0);
  });
  it('reads the city field outside the fort field (the Bow west of downtown is water)', () => {
    const bow = CITY.rivers.find((r) => r.name === 'Bow River')!;
    const far = bow.ring.find(([x, z]) => Math.hypot(x, z) > 250)!;
    expect(far).toBeDefined();
    // Somewhere within 12 units of a far bank vertex is water.
    let wet = false;
    for (let dx = -12; dx <= 12 && !wet; dx += 2) for (let dz = -12; dz <= 12 && !wet; dz += 2) wet = bankDistance(far[0] + dx, far[1] + dz) < 0;
    expect(wet).toBe(true);
  });
});

const stage = (code: string, name: string, s: StageInfo['stage'], unionId: string | null = null): StageInfo => ({ code, name, stage: s, unionId });

describe('villages', () => {
  it('names union villages', () => {
    expect(unionName(['Mahogany', 'Auburn Bay'])).toBe('Mahogany & Auburn Bay');
    expect(unionName(['A', 'B', 'C'])).toBe('A, B & C');
    expect(unionName(['A', 'B', 'C', 'D'])).toBe('A, B & 2 more');
  });
  it('makes villages only from independence on, and one village per union', () => {
    const v = villagesFrom([
      stage('EVN', 'Evanston', 'flag'),
      stage('TUX', 'Tuxedo Park', 'alley'),
      stage('HIL', 'Hillhurst', 'village'),
      stage('MAH', 'Mahogany', 'alley', 'u1'),
      stage('AUB', 'Auburn Bay', 'alley', 'u1'),
    ]);
    expect(v.map((x) => x.id).sort()).toEqual(['HIL', 'u1']);
    expect(v.find((x) => x.id === 'u1')).toMatchObject({ codes: ['AUB', 'MAH'], name: 'Auburn Bay & Mahogany' });
  });
  it('puts villages on dry land at their real side', () => {
    for (const code of ['MAH', 'HIL', 'TUX', 'BRI', 'EVN']) {
      const [v] = villagesFrom([stage(code, code, 'village')]);
      expect(bankDistance(v.x, v.z)).toBeGreaterThan(VILLAGE_SQUARE);
      const real = COMMUNITY_PLACES[code].village;
      expect(Math.sign(v.x)).toBe(Math.sign(real[0]));
    }
  });
});

describe('layoutMap', () => {
  const stages = [stage('MAH', 'Mahogany', 'village'), stage('BNF', 'Banff Trail', 'alley')];
  const all = () => [...houses(12), ...houses(6, 'BNF').map((h) => ({ ...h, id: `b${h.id}` }))];
  it('moves an independent community out to its village, around the square', () => {
    const { houses: placed, villages } = layoutMap(all(), stages);
    const v = villages[0];
    const mah = placed.filter((p) => p.id.startsWith('h'));
    expect(mah).toHaveLength(12);
    for (const p of mah) {
      const d = Math.hypot(p.x - v.x, p.z - v.z);
      expect(d).toBeGreaterThan(VILLAGE_SQUARE);
      expect(d).toBeLessThan(40);
      expect(bankDistance(p.x, p.z)).toBeGreaterThan(2);
    }
    // Banff Trail stays in the settlement around the fort.
    for (const p of placed.filter((q) => q.id.startsWith('b'))) expect(Math.hypot(p.x, p.z)).toBeLessThan(60);
  });
  it('is deterministic and never moves older village houses', () => {
    expect(layoutMap(all(), stages)).toEqual(layoutMap(all(), stages));
    const before = layoutMap(houses(10), stages).houses;
    const after = layoutMap(houses(11), stages).houses;
    expect(after.slice(0, 10)).toEqual(before);
  });
  it('gives an alley community a small hall in its area, clear of its houses', () => {
    const { halls, houses: placed } = layoutMap(all(), stages);
    expect(halls.map((h) => h.code)).toEqual(['BNF']);
    const hall = halls[0];
    for (const p of placed) expect(Math.hypot(p.x - hall.x, p.z - hall.z)).toBeGreaterThan(4);
    expect(bankDistance(hall.x, hall.z)).toBeGreaterThan(3);
  });
  it('gives no small hall to flag communities or union members', () => {
    const { halls } = layoutMap(houses(3), [stage('MAH', 'Mahogany', 'flag'), stage('AUB', 'Auburn Bay', 'alley', 'u1'), stage('CRA', 'Cranston', 'alley', 'u1')]);
    expect(halls).toEqual([]);
  });
});

describe('building lots', () => {
  it('reserves at least 8 dry lots around the fort, clear of each other and the fort', () => {
    expect(SETTLEMENT_LOTS.length).toBeGreaterThanOrEqual(8);
    for (const [x, z] of SETTLEMENT_LOTS) {
      expect(bankDistance(x, z)).toBeGreaterThan(LOT_HALF + 2);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(FORT_CLEAR);
    }
  });
  it('never lets a house sit on a lot', () => {
    const placed = layoutSettlement([...houses(40), ...houses(40, 'BNF').map((h) => ({ ...h, id: `b${h.id}` })), ...houses(30, 'TUX').map((h) => ({ ...h, id: `t${h.id}` }))]);
    for (const p of placed) for (const [x, z] of SETTLEMENT_LOTS) expect(Math.abs(p.x - x) < LOT_HALF + 1 && Math.abs(p.z - z) < LOT_HALF + 1).toBe(false);
  });
  it('keeps village houses outside the village lots', () => {
    const { houses: placed, villages } = layoutMap(houses(20), [stage('MAH', 'Mahogany', 'village')]);
    const lots = villageLots(villages[0]);
    for (const p of placed) for (const [x, z] of lots) expect(Math.hypot(p.x - x, p.z - z)).toBeGreaterThan(LOT_HALF + 1);
  });
});

describe('treeSpots', () => {
  it('is stable and stays off the water and out of the settlement ring', () => {
    const t = treeSpots(200);
    expect(t).toEqual(treeSpots(200));
    for (const s of t) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(24);
      expect(bankDistance(s.x, s.z)).toBeGreaterThan(1.4);
    }
  });
});

describe('cityTreeSpots', () => {
  it('is stable, stays off water and out of the fort square, and favours the river valleys', () => {
    const t = cityTreeSpots(800);
    expect(t).toEqual(cityTreeSpots(800));
    for (const s of t) {
      expect(Math.max(Math.abs(s.x), Math.abs(s.z))).toBeGreaterThan(150);
      expect(bankDistance(s.x, s.z)).toBeGreaterThan(2.5);
    }
    const nearRivers = t.filter((s) => bankDistance(s.x, s.z) < 26).length;
    expect(nearRivers / t.length).toBeGreaterThan(0.3);
  });
});

describe('helpers', () => {
  it('seeded() repeats', () => expect(seeded(5)()).toBe(seeded(5)()));
  it('bubbleLine trims long text', () => {
    expect(bubbleLine('short')).toBe('short');
    expect(bubbleLine('a'.repeat(60))).toHaveLength(42);
    expect(bubbleLine('a  b\n c')).toBe('a b c');
  });
});
