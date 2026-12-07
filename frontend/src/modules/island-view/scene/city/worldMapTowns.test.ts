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
  it('each community shows its own feature: on its island, varied, different from its neighbours (v1.65 §9)', () => {
    const list = Object.entries(towns);
    const kindOf = (k: string) => k.split('@')[0]!;
    for (const [code, t] of list) {
      expect(t.feature, code).not.toBeNull();
      expect(t.lots[t.feature!], `${code} ${t.feature}`).toBeDefined();
      expect(t.smalls.length, code).toBeLessThanOrEqual(3);
      for (const k of t.smalls) expect(k.startsWith('real.') && t.lots[k] !== undefined && k !== t.feature, `${code} ${k}`).toBe(true);
    }
    const count = new Map<string, number>();
    for (const [, t] of list) count.set(kindOf(t.feature!), (count.get(kindOf(t.feature!)) ?? 0) + 1);
    // no kind in more than about a tenth of the communities (a few over where neighbours ran out)
    expect(Math.max(...count.values())).toBeLessThanOrEqual(Math.ceil(list.length * 0.13));
    expect(count.size).toBeGreaterThanOrEqual(25);
    // the tennis courts no longer stand out in 85 communities
    expect(count.get('place.mature-suburb.tennis-courts') ?? 0).toBe(0);
    // neighbours differ (boundaries within ~60 m)
    const bounds = JSON.parse(readFileSync(join(PUBLIC, '../../supabase/data/calgary_boundaries.json'), 'utf8')).communities as Record<string, [number, number][][]>;
    const kx = Math.cos((51.05 * Math.PI) / 180) * 111320;
    const cells = new Map(Object.entries(bounds).map(([c, rings]) => [c, new Set(rings.flat().map(([lon, lat]) => `${Math.round((lon * kx) / 60)},${Math.round((lat * 110540) / 60)}`))]));
    let pairs = 0, same = 0;
    const codes = [...cells.keys()].sort();
    for (let i = 0; i < codes.length; i++)
      for (let j = i + 1; j < codes.length; j++) {
        const a = cells.get(codes[i]!)!, b = cells.get(codes[j]!)!;
        const touch = [...b].some((key) => { const [x, y] = key.split(',').map(Number); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (a.has(`${x! + dx},${y! + dy}`)) return true; return false; });
        if (!touch) continue;
        pairs++;
        if (kindOf(towns[codes[i]!]!.feature!) === kindOf(towns[codes[j]!]!.feature!)) same++;
      }
    expect(pairs).toBeGreaterThan(400);
    expect(same / pairs).toBeLessThan(0.03);
  });
  it('fails loudly on a bad file', () => {
    expect(() => decodeTowns({ v: 2, towns: {} })).toThrow();
    expect(() => decodeTowns({ v: 1, towns: { X: { persona: null, bounds: [0, 0, 1], lots: {}, houses: [], trees: [], feature: null, smalls: [] } } })).toThrow();
    expect(() => decodeTowns({ v: 1, towns: { X: { persona: null, bounds: [0, 0, 1, 1], lots: {}, houses: [], trees: [], feature: 3, smalls: [] } } })).toThrow();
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
