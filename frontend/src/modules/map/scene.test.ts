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
  groundHeight,
  LOT_HALF,
  SETTLEMENT_LOTS,
  RIVERS,
  seeded,
  terrainHeight,
  treeSpots,
  waterLevel,
} from './scene';
import { corridorClearance } from './cityData';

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

describe('bank distance (from the drawn water, terrain.ts)', () => {
  it('is close to the Bow and Elbow outlines (the drawn water also has creeks, lakes and islands)', () => {
    // South of the Bow, away from its islands.
    for (const [x, z] of [[0, 0], [12, 45], [-80, 60]] as const) {
      const exact = Math.max(-25, Math.min(25, bankDistanceExact(x, z)));
      expect(Math.abs(Math.max(-25, Math.min(25, bankDistance(x, z))) - exact)).toBeLessThan(4);
    }
  });
  it('is wet where the Bow or the Elbow is, except on their islands', () => {
    let checked = 0;
    let wet = 0;
    for (let x = -140; x <= 140; x += 7)
      for (let z = -140; z <= 140; z += 7) {
        if (bankDistanceExact(x, z) < -2) {
          checked++;
          if (bankDistance(x, z) < 0) wet++;
        }
      }
    expect(checked).toBeGreaterThan(50);
    // St. George's and St. Patrick's islands (calgary_islands.json) are land the river outlines cover.
    expect(wet / checked).toBeGreaterThan(0.4);
    expect(wet).toBeLessThan(checked);
  });
});

describe('terrainHeight', () => {
  it('is below the water in the river', () => {
    let z = 0;
    while (bankDistance(0, z) >= 0) z -= 1;
    z -= 2;
    expect(terrainHeight(0, z)).toBeLessThan(waterLevel(0, z) - 0.2);
  });
  it('is flat and dry at the fort and the plaza in front of its gate', () => {
    const h = terrainHeight(0, 0);
    for (const [x, z] of [[-4, -4], [4, 4], [0, 13.5], [3, 16], [-3, 11]] as const) expect(terrainHeight(x, z)).toBeCloseTo(h, 2);
    // Fort Calgary stands a few metres above the rivers.
    expect(h).toBeGreaterThan(waterLevel(0, 0) + 0.15);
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



describe('building lots', () => {
  it('reserves at least 10 dry lots around the fort, clear of each other, the fort and every corridor', () => {
    expect(SETTLEMENT_LOTS.length).toBeGreaterThanOrEqual(10);
    for (const [x, z] of SETTLEMENT_LOTS) {
      expect(bankDistance(x, z)).toBeGreaterThan(LOT_HALF + 2);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(FORT_CLEAR);
      expect(corridorClearance(x, z)).toBeGreaterThan(LOT_HALF);
    }
  });
});

describe('groundHeight', () => {
  it('follows the terrain closely (the drawn mesh) in the square and on the city ground', () => {
    for (const [x, z] of [[20, 30], [-60, 40], [100, -90], [300, 200], [-500, 100]] as const) expect(Math.abs(groundHeight(x, z) - terrainHeight(x, z))).toBeLessThan(0.6);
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
