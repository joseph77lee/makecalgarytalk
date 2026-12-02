import { describe, expect, it } from 'vitest';
import { skyPathAt, skyPathPlan, type PathShape } from './skyPath';

describe('bird flight paths (v1.58 §7.3)', () => {
  it('picks straight, curved and circling passes, in every direction', () => {
    const shapes = new Set<PathShape>();
    const quarters = new Set<number>();
    for (let n = 0; n < 60; n++) {
      const p = skyPathPlan(n, 3);
      shapes.add(p.shape);
      quarters.add(Math.floor(p.heading / (Math.PI / 2)));
    }
    expect(shapes).toEqual(new Set(['straight', 'curve', 'circle']));
    expect(quarters.size).toBe(4);
    expect(skyPathPlan(7, 3)).toEqual(skyPathPlan(7, 3));
  });

  it('every pass starts and ends off the island and moves smoothly', () => {
    const span = 40;
    const radius = 12;
    for (let n = 0; n < 40; n++) {
      const p = skyPathPlan(n, 5);
      const [x0, z0] = skyPathAt(p, 0, span, radius);
      const [x1, z1] = skyPathAt(p, 1, span, radius);
      expect(Math.hypot(x0, z0)).toBeGreaterThan(radius);
      expect(Math.hypot(x1, z1)).toBeGreaterThan(radius);
      let prev = skyPathAt(p, 0, span, radius);
      for (let i = 1; i <= 200; i++) {
        const cur = skyPathAt(p, i / 200, span, radius);
        expect(Math.hypot(cur[0] - prev[0], cur[1] - prev[1])).toBeLessThan(3);
        prev = cur;
      }
    }
  });

  it('a circling pass goes round over the island', () => {
    const p = { shape: 'circle' as const, heading: 0, turn: 1 as const, seconds: 22 };
    const mid = skyPathAt(p, 0.5, 40, 12);
    expect(Math.hypot(mid[0], mid[1])).toBeCloseTo(6, 5);
  });
});
