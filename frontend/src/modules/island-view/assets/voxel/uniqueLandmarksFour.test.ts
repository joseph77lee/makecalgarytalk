import { describe, expect, it } from 'vitest';
import { extent } from './designFit';
import { CITY_SYMBOL_DRAFTS } from './uniqueLandmarksFour';
import { V } from './voxel';

const SLACK = 0.25;

describe('city symbol buildings, first batch (M33 drafts)', () => {
  it.each(CITY_SYMBOL_DRAFTS.map((m) => [m.code, m] as const))('%s fits its footprint, fills most of it, is roughly centred', (_code, m) => {
    for (const seed of [1, 7, 23]) {
      const e = extent(m.build(seed));
      expect(e.w).toBeLessThanOrEqual(m.tiles[0] * V + SLACK);
      expect(e.d).toBeLessThanOrEqual(m.tiles[1] * V + SLACK);
      expect((e.w * e.d) / (m.tiles[0] * m.tiles[1] * V * V)).toBeGreaterThanOrEqual(0.7);
      // the registry centres models; drafts are built around the origin already
      expect(Math.abs(e.cx)).toBeLessThan(V);
      expect(Math.abs(e.cz)).toBeLessThan(V);
    }
  });

  it.each(CITY_SYMBOL_DRAFTS.map((m) => [m.code, m] as const))('%s lights up at night and is deterministic', (_code, m) => {
    const parts = m.build(3);
    expect(parts.some((b) => b.layer === 'glow')).toBe(true);
    expect(m.build(3)).toEqual(parts);
  });

  it('gives each community one draft and stays light enough for a phone', () => {
    expect(new Set(CITY_SYMBOL_DRAFTS.map((m) => m.code)).size).toBe(CITY_SYMBOL_DRAFTS.length);
    for (const m of CITY_SYMBOL_DRAFTS) expect(m.build(7).length, m.code).toBeLessThan(1500);
  });
});
