import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePlan } from '../../plan/islandPlan';
import { bandRing, inBandedRing } from './bandedRing';
import { DETAIL_MARGIN, DETAIL_ZOOM, MAX_DETAIL_TOWNS, MAX_ZOOM, detailedChunks } from './townLod';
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

describe('full models only at the closest zoom, for the towns on screen and a margin around (M32)', () => {
  // 20 × 20 towns of 4 × 4 units with 1 unit between them
  const towns = Array.from({ length: 400 }, (_, i) => {
    const [x, z] = [(i % 20) * 5, Math.floor(i / 20) * 5];
    return { key: `${i % 20},${Math.floor(i / 20)}`, bounds: [x, z, x + 4, z + 4] as [number, number, number, number] };
  });
  const screen = { w: 390, h: 844 };
  it('none below the closest zoom', () => {
    expect(detailedChunks(towns, { zoom: 13, x: 50, z: 50 }, screen).size).toBe(0);
    expect(detailedChunks(towns, { zoom: DETAIL_ZOOM - 0.1, x: 50, z: 50 }, screen).size).toBe(0);
  });
  it('at the closest zoom: every town on screen or within the margin, nothing far away, within the cap', () => {
    const view = { zoom: MAX_ZOOM, x: 50, z: 50 };
    const keys = detailedChunks(towns, view, screen);
    const halfW = 390 / (2 * MAX_ZOOM), halfD = (1.63 * 844) / (2 * MAX_ZOOM);
    for (const t of towns) {
      const [x0, z0, x1, z1] = t.bounds;
      const onScreen = x0 <= view.x + halfW && x1 >= view.x - halfW && z0 <= view.z + halfD && z1 >= view.z - halfD;
      const far = x0 > view.x + halfW + DETAIL_MARGIN || x1 < view.x - halfW - DETAIL_MARGIN || z0 > view.z + halfD + DETAIL_MARGIN || z1 < view.z - halfD - DETAIL_MARGIN;
      if (onScreen) expect(keys.has(t.key)).toBe(true);
      if (far) expect(keys.has(t.key)).toBe(false);
    }
    // the margin never pushes the count past the cap unless the screen alone holds more towns
    const shown = towns.filter((t) => t.bounds[0] <= view.x + halfW && t.bounds[2] >= view.x - halfW && t.bounds[1] <= view.z + halfD && t.bounds[3] >= view.z - halfD).length;
    expect(keys.size).toBeLessThanOrEqual(Math.max(MAX_DETAIL_TOWNS, shown));
  });
});
