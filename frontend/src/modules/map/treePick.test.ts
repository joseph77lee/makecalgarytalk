import { describe, expect, it } from 'vitest';
import manifest from './polyforkModels.json';
import { cityTreeSpots, treeSpots } from './scene';
import { CABIN_HEIGHT, NEAR_TREE_RADIUS, nearTrees, TREE_CABINS, TREE_KINDS, treeHeight, treeKind, treeScale } from './treePick';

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

  it('sizes every tree by the houses, by one rule near the fort and across the city', () => {
    const person = manifest.models['person.man'].height;
    for (const group of [treeSpots(), cityTreeSpots()]) {
      expect(group.length).toBeGreaterThan(500);
      for (const t of group) {
        const [low, high] = TREE_CABINS[TREE_KINDS[treeKind(t)]];
        const cabins = treeHeight(t) / CABIN_HEIGHT;
        expect(cabins).toBeGreaterThanOrEqual(low - 1e-6);
        expect(cabins).toBeLessThanOrEqual(high + 1e-6);
        // Taller than a cabin and than any person, but never a giant over the houses.
        expect(cabins).toBeGreaterThan(1);
        expect(cabins).toBeLessThan(3);
        expect(treeHeight(t) / person).toBeGreaterThan(1.8);
      }
    }
    // The ends of the range are exactly the shortest and the tallest.
    const pine = { conifer: true, shade: 0 };
    expect(treeHeight({ x: 0, z: 0, ...pine, scale: treeScale(pine, 0) }) / CABIN_HEIGHT).toBeCloseTo(2.2);
    expect(treeHeight({ x: 0, z: 0, ...pine, scale: treeScale(pine, 1) }) / CABIN_HEIGHT).toBeCloseTo(2.8);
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
