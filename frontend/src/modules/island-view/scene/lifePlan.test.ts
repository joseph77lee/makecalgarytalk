import { describe, expect, it } from 'vitest';
import { islandSize, lifePlan, migrationSeason, pickSkyBirds, planeEvery, wildnessOf, type SkyBirds } from './lifePlan';

const always = () => 0; // every chance succeeds
const never = () => 0.999;
const BIG = 400;

/** Average animals per visit over many seeded visits. */
function averageAnimals(code: string, landTiles: number, hasWater = true, features: ('hill' | 'school')[] = ['hill']) {
  let s = 12345;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  let n = 0;
  const runs = 4000;
  for (let i = 0; i < runs; i++) {
    const p = lifePlan(code, features, hasWater, landTiles, rand);
    n += p.rabbits + p.deer + p.geeseOnGround + (p.cougar ? 1 : 0);
  }
  return n / runs;
}

describe('island life visitors', () => {
  it('planes (v1.58 §7.3): often under the runway lines, now and then further out, rarely elsewhere', () => {
    expect(planeEvery('HUN')).toBe(25); // Huntington Hills: beside the 11/29 line
    expect(planeEvery('MAL')).toBe(25); // Mayland Heights: under 17R/35L
    expect(planeEvery('EDG')).toBe(90); // Edgemont: further out on the 29 departure line
    expect(planeEvery('MAH')).toBe(300); // Mahogany: far from the lines
    expect(lifePlan('MAH', [], false, BIG, never).planeEvery).toBe(300);
  });

  it('deer only with a park, hill, creek or water; cougars only with a park, hill or creek, near the edge', () => {
    expect(lifePlan('MAH', ['school'], false, BIG, always).deer).toBe(0);
    expect(lifePlan('MAH', ['school'], true, BIG, always).deer).toBe(2);
    expect(lifePlan('MAH', ['hill'], false, BIG, always).deer).toBe(2);
    expect(lifePlan('MAH', ['school'], true, BIG, always).cougar).toBe(false);
    expect(lifePlan('MAH', ['big-park'], false, BIG, always).cougar).toBe(true);
    expect(lifePlan('BLN', ['big-park'], false, BIG, always).cougar).toBe(false); // Beltline: downtown
  });

  it('geese on the ground only by water; nothing visits when every chance fails', () => {
    expect(lifePlan('MAH', [], false, BIG, always).geeseOnGround).toBe(0);
    expect(lifePlan('MAH', [], true, BIG, always).geeseOnGround).toBe(1); // one at most (v1.58: fewer geese)
    expect(lifePlan('MAH', ['hill'], true, BIG, never)).toMatchObject({ balloon: false, rabbits: 0, deer: 0, cougar: false, geeseOnGround: 0, skyBirds: 'none' });
  });

  it('sky birds (v1.58 §7.3): one kind at most, often none; gulls only over big water, geese only in migration', () => {
    const tally = (sky: { bigWater: boolean; migration: boolean }) => {
      let x = 7;
      const rand = () => ((x = (x * 16807) % 2147483647), x / 2147483647);
      const n: Record<SkyBirds, number> = { none: 0, magpies: 0, gulls: 0, geese: 0 };
      for (let i = 0; i < 4000; i++) n[pickSkyBirds(sky, rand)] += 1;
      return n;
    };
    const plain = tally({ bigWater: false, migration: false });
    expect(plain.gulls + plain.geese).toBe(0);
    expect(plain.none).toBeGreaterThan(plain.magpies);
    const lake = tally({ bigWater: true, migration: false });
    expect(lake.gulls).toBeGreaterThan(0);
    expect(lake.geese).toBe(0);
    const spring = tally({ bigWater: false, migration: true });
    expect(spring.geese / 4000).toBeGreaterThan(0.2);
    expect(spring.geese / 4000).toBeLessThan(0.3);
    expect(spring.none).toBeGreaterThan(1000);
  });

  it('migration months: March–May and September–November, from the Calgary day', () => {
    expect(['2027-03-01', '2027-05-31', '2027-09-01', '2026-11-30'].map(migrationSeason)).toEqual([true, true, true, true]);
    expect(['2026-12-02', '2027-02-28', '2027-06-15', '2027-08-31'].map(migrationSeason)).toEqual([false, false, false, false]);
  });

  it('wildness: downtown 0, edge communities high (operator feedback 2026-11-24)', () => {
    expect(wildnessOf('DNC')).toBe(0);
    expect(wildnessOf('BLN')).toBe(0);
    expect(wildnessOf('MAH')).toBeGreaterThan(0.8);
    expect(wildnessOf('XXX')).toBe(0.4);
  });

  it('downtown sees far fewer animals than the city edge', () => {
    const downtown = averageAnimals('BLN', BIG);
    const edge = averageAnimals('MAH', BIG);
    expect(downtown).toBeLessThan(0.25);
    expect(edge).toBeGreaterThan(downtown * 4);
  });

  it('a small island sees fewer animals than a big one, and never a crowd', () => {
    expect(averageAnimals('MAH', 40)).toBeLessThan(averageAnimals('MAH', BIG) * 0.6);
    expect(averageAnimals('MAH', 40)).toBeLessThan(1.2);
    let s = 1;
    const rand = () => ((s = (s * 16807) % 2147483647), s / 2147483647);
    for (let i = 0; i < 500; i++) {
      const p = lifePlan('MAH', ['hill'], true, 40, rand);
      expect(p.rabbits + p.deer + p.geeseOnGround).toBeLessThanOrEqual(3);
    }
  });

  it('islandSize grows from 0 to 1 with the land', () => {
    expect(islandSize(10)).toBe(0);
    expect(islandSize(170)).toBeCloseTo(0.5);
    expect(islandSize(1000)).toBe(1);
  });
});
