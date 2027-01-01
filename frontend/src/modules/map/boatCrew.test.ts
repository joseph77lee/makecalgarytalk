import { describe, expect, it } from 'vitest';
import { CREW_KEYS, strokeGrip } from './boatCrew';

describe('boat crews', () => {
  it('puts two people in a canoe and one on the raft', () => {
    expect(CREW_KEYS.canoe).toHaveLength(2);
    expect(CREW_KEYS.raft).toHaveLength(1);
  });
  it('keeps the lower hand over the side they work on, below the upper hand, all through the stroke', () => {
    for (const kind of ['canoe', 'raft'] as const)
      for (const side of [1, -1] as const)
        for (let a = 0; a < 6.3; a += 0.2) {
          const g = strokeGrip(kind, a, side);
          expect(g.low[0] * side).toBeGreaterThan(g.top[0] * side);
          expect(g.low[1]).toBeLessThan(g.top[1]);
        }
  });
  it('pulls the blade back low in the water and brings it forward lifted', () => {
    const pull = strokeGrip('canoe', Math.PI / 2, 1);
    const recover = strokeGrip('canoe', -Math.PI / 2, 1);
    expect(pull.low[1]).toBeLessThan(recover.low[1]);
    expect(strokeGrip('canoe', 0, 1).low[2]).toBeGreaterThan(strokeGrip('canoe', Math.PI, 1).low[2]);
  });
});
