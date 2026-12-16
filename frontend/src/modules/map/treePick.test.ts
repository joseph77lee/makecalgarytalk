import { describe, expect, it } from 'vitest';
import manifest from './polyforkModels.json';
import { cityTreeSpots, treeSpots } from './scene';
import { NEAR_TREE_RADIUS, nearTrees, TREE_KINDS, treeKind } from './treePick';

const MODELS = manifest.models as Record<string, unknown>;

describe('map trees', () => {
  const spots = [...treeSpots(), ...cityTreeSpots()];

  it('gives conifers a pine and broadleaf trees a broadleaf model, every kind in use, always the same', () => {
    for (const k of TREE_KINDS) expect(MODELS[k], k).toBeTruthy();
    const used = new Set<number>();
    for (const t of spots) {
      const k = treeKind(t);
      used.add(k);
      expect(t.conifer ? k < 2 : k >= 2 && k <= 4).toBe(true);
      expect(treeKind(t)).toBe(k);
    }
    expect([...used].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('picks only the trees near the camera, few enough for a phone', () => {
    const near = nearTrees(spots, 0, 0, NEAR_TREE_RADIUS);
    for (const i of near) expect(Math.hypot(spots[i].x, spots[i].z)).toBeLessThanOrEqual(NEAR_TREE_RADIUS);
    const outside = spots.filter((_, i) => !near.includes(i));
    for (const t of outside) expect(Math.hypot(t.x, t.z)).toBeGreaterThan(NEAR_TREE_RADIUS);
    // Polyfork trees are about 160–250 triangles: the near set stays well inside the phone budget.
    // (Checked across the map, not only the fort, so the busiest spot is covered.)
    let most = 0;
    for (let x = -200; x <= 200; x += 20) for (let z = -200; z <= 200; z += 20) most = Math.max(most, nearTrees(spots, x, z, NEAR_TREE_RADIUS).length);
    expect(most * 250).toBeLessThan(120_000);
  });
});
