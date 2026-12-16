import { describe, expect, it } from 'vitest';
import { ovalLength, ovalPose } from './showcaseWalk';

const track = { cx: 0, cz: 0, straight: 2, radius: 0.5 };

describe('ovalPose', () => {
  it('walks the front lane towards +X, facing the way it goes', () => {
    expect(ovalPose(track, 0)).toEqual({ x: -1, z: 0.5, heading: Math.PI / 2 });
    expect(ovalPose(track, 1).x).toBeCloseTo(0, 6);
  });

  it('comes back along the back lane towards -X after the turn', () => {
    const p = ovalPose(track, 2 + Math.PI * 0.5 + 1);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(-0.5, 6);
    expect(p.heading).toBeCloseTo(-Math.PI / 2, 6);
  });

  it('is continuous all the way round (no jumps, steps match the distance walked)', () => {
    const len = ovalLength(track);
    let prev = ovalPose(track, 0);
    for (let s = 0.01; s <= len + 0.5; s += 0.01) {
      const p = ovalPose(track, s);
      const step = Math.hypot(p.x - prev.x, p.z - prev.z);
      expect(step).toBeLessThan(0.0101);
      expect(step).toBeGreaterThan(0.0099 * 0.9);
      prev = p;
    }
  });

  it('heads along the direction of travel on the turns too', () => {
    const s = 2 + 0.3;
    const a = ovalPose(track, s);
    const b = ovalPose(track, s + 0.001);
    expect(Math.atan2(b.x - a.x, b.z - a.z)).toBeCloseTo(a.heading - (a.heading > Math.PI ? 2 * Math.PI : 0), 2);
  });

  it('wraps for distances past one loop and below zero', () => {
    const len = ovalLength(track);
    expect(ovalPose(track, 0.7 + len).x).toBeCloseTo(ovalPose(track, 0.7).x, 6);
    expect(ovalPose(track, -0.2).z).toBeCloseTo(ovalPose(track, len - 0.2).z, 6);
  });
});
