import { describe, expect, it } from 'vitest';
import { marketLayout, MAX_STALLS } from './marketLayout';
import { MARKET_HALF, MARKET_LOT } from './scene';

describe('market layout', () => {
  it('keeps the hall and every stall inside the lot, apart from each other', () => {
    for (let n = 0; n <= MAX_STALLS + 3; n++) {
      const { hall, stalls } = marketLayout(n);
      expect(stalls.length).toBe(Math.min(n, MAX_STALLS));
      for (const p of [hall, ...stalls]) {
        expect(Math.abs(p.x - MARKET_LOT[0])).toBeLessThan(MARKET_HALF);
        expect(Math.abs(p.z - MARKET_LOT[1])).toBeLessThan(MARKET_HALF);
      }
      for (let i = 0; i < stalls.length; i++)
        for (let j = i + 1; j < stalls.length; j++) expect(Math.hypot(stalls[i].x - stalls[j].x, stalls[i].z - stalls[j].z)).toBeGreaterThan(1.1);
      // Stalls stand in front of the hall (toward the plaza), not inside it.
      for (const s of stalls) expect(Math.hypot(s.x - hall.x, s.z - hall.z)).toBeGreaterThan(2.2);
    }
  });
  it('faces the plaza', () => {
    const { hall } = marketLayout(1);
    const toPlaza = Math.atan2(0 - MARKET_LOT[0], 13.5 - MARKET_LOT[1]);
    expect(hall.rotation).toBeCloseTo(toPlaza, 5);
  });
});
