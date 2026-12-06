import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePlan } from '../../plan/islandPlan';
import { bandRing, inBandedRing } from './bandedRing';
import { decodeTowns } from './towns';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '../../../../../public');

describe('World Map towns file (M32)', () => {
  const towns = decodeTowns(JSON.parse(readFileSync(join(PUBLIC, 'worldmap/towns.json'), 'utf8')));
  it('matches every island plan (run frontend/scripts/world_map_towns.py after plans change)', () => {
    const files = readdirSync(join(PUBLIC, 'islands')).filter((f) => f.endsWith('.json'));
    expect(Object.keys(towns).sort()).toEqual(files.map((f) => f.replace('.json', '')).sort());
    for (const f of files) {
      const plan = decodePlan(JSON.parse(readFileSync(join(PUBLIC, 'islands', f), 'utf8')));
      const t = towns[plan.code]!;
      const xs = plan.tiles.map((p) => p.x), zs = plan.tiles.map((p) => p.z);
      expect(t.bounds).toEqual([Math.min(...xs), Math.min(...zs), Math.max(...xs) + 1, Math.max(...zs) + 1]);
      expect(t.lots).toEqual(plan.lots);
      expect(t.houses).toEqual(plan.houses);
      expect(t.trees).toEqual(plan.trees);
      expect(t.persona).toBe(plan.persona);
    }
  });
  it('fails loudly on a bad file', () => {
    expect(() => decodeTowns({ v: 2, towns: {} })).toThrow();
    expect(() => decodeTowns({ v: 1, towns: { X: { persona: null, bounds: [0, 0, 1], lots: {}, houses: [], trees: [] } } })).toThrow();
    expect(() => decodeTowns({ v: 1, towns: { X: { persona: null, bounds: [0, 0, 1, 1], lots: { a: [1, 2, 3] }, houses: [], trees: [] } } })).toThrow();
  });
});

describe('banded point-in-polygon test (M32)', () => {
  const plain = (r: number[], x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  it('gives the same answer as testing every edge, for a wiggly ring with holes in its bays', () => {
    const ring: number[] = [];
    for (let i = 0; i < 400; i++) {
      const a = (i / 400) * Math.PI * 2;
      const r = 100 + 40 * Math.sin(a * 7) + 15 * Math.cos(a * 23);
      ring.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    for (const bands of [1, 8, 64]) {
      const g = bandRing(ring, bands);
      for (let x = -160; x <= 160; x += 7.3) for (let y = -160; y <= 160; y += 6.1) expect(inBandedRing(g, x, y)).toBe(plain(ring, x, y));
    }
  });
});
