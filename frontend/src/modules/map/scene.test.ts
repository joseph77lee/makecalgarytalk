import { describe, expect, it } from 'vitest';
import {
  bankDistance,
  bankDistanceExact,
  bubbleLine,
  COMMUNITY_PLACES,
  FORT_CLEAR,
  layoutSettlement,
  RIVERS,
  seeded,
  terrainHeight,
  treeSpots,
  WATER_Y,
  type SettlementHouse,
} from './scene';

const houses = (n: number, community = 'MAH'): SettlementHouse[] =>
  Array.from({ length: n }, (_, i) => ({ id: `h${i}`, communityCode: community, slotSeed: (i * 2654435761) % 268435456 }));

describe('scene data', () => {
  it('has the Bow and the Elbow', () => expect(RIVERS.map((r) => r.name).sort()).toEqual(['Bow River', 'Elbow River']));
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

describe('treeSpots', () => {
  it('is stable and stays off the water and out of the settlement ring', () => {
    const t = treeSpots(200);
    expect(t).toEqual(treeSpots(200));
    for (const s of t) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(34);
      expect(bankDistance(s.x, s.z)).toBeGreaterThan(1.4);
    }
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
