import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extent } from './designFit';
import { STARTER_PLACES } from './placesStarter';
import { V } from './voxel';

const KEYS = Object.keys(STARTER_PLACES);
const SLACK = 0.25;

describe('starter places (requirement v1.55 §7.6c)', () => {
  it.each(KEYS)('%s stays inside its footprint, centred, in winter and summer', (key) => {
    const place = STARTER_PLACES[key];
    for (const summer of [false, true]) {
      for (const seed of [1, 7, 23]) {
        const parts = place.build(seed, summer);
        expect(parts.length).toBeGreaterThan(5);
        const e = extent(parts);
        expect(e.w).toBeLessThanOrEqual(place.tiles[0] * V + SLACK);
        expect(e.d).toBeLessThanOrEqual(place.tiles[1] * V + SLACK);
        expect(Math.abs(e.cx)).toBeLessThan(0.6);
        expect(Math.abs(e.cz)).toBeLessThan(0.6);
        for (const b of parts) for (const n of [...b.p, ...b.s]) expect(Number.isFinite(n)).toBe(true);
      }
    }
  });

  it.each(KEYS)('%s fills its lot (a little scene, not a bare patch)', (key) => {
    const place = STARTER_PLACES[key];
    const e = extent(place.build(7));
    expect((e.w * e.d) / (place.tiles[0] * place.tiles[1] * V * V)).toBeGreaterThanOrEqual(0.9);
  });

  it('every starter place is compact (at most 3 × 3 tiles) so all five fit the first land (§7.8)', () => {
    for (const k of KEYS) expect(Math.max(...STARTER_PLACES[k].tiles)).toBeLessThanOrEqual(3);
  });

  it('seasonal places look different in summer; the others do not change', () => {
    for (const [k, p] of Object.entries(STARTER_PLACES)) {
      const same = JSON.stringify(p.build(7, false)) === JSON.stringify(p.build(7, true));
      expect(same, k).toBe(!p.seasonal);
    }
  });

  it('only a few places move on their own (calm islands): splash park water in summer, the feeder birds', () => {
    const moving = (k: string, summer: boolean) => STARTER_PLACES[k].build(7, summer).some((b) => b.layer === 'bob' || b.layer === 'jet' || b.layer === 'flicker');
    expect(KEYS.filter((k) => moving(k, true)).sort()).toEqual(['real.splash-park', 'touch.bird-feeder-tree']);
    expect(moving('real.splash-park', false)).toBe(false);
  });

  it('has a model for every place key the data can choose (supabase/data/community_real_places.json)', () => {
    const data = JSON.parse(readFileSync(resolve(__dirname, '../../../../../../supabase/data/community_real_places.json'), 'utf8'));
    const reused = new Set(['real.tennis-courts', 'real.outdoor-rink', 'real.curling-club', 'fire-pit', 'warming-hut', 'skating-rink']);
    for (const key of Object.keys(data.kinds)) {
      if (reused.has(key)) continue;
      expect(STARTER_PLACES[key], key).toBeDefined();
      expect(STARTER_PLACES[key].tiles).toEqual(data.kinds[key].tiles);
    }
  });
});
