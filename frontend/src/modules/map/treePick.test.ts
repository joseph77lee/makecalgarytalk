import { describe, expect, it } from 'vitest';
import manifest from './polyforkModels.json';
import { cityTreeSpots, treeSpots } from './scene';
import { NEAR_TREE_RADIUS, nearTrees, TREE_KINDS, TREE_METRES, treeHeight, treeKind, treeScale, UNITS_PER_METRE } from './treePick';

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

  it('stands every tree at its real height beside people, by one rule near the fort and across the city', () => {
    const person = manifest.models['person.man'].height;
    for (const group of [treeSpots(), cityTreeSpots()]) {
      expect(group.length).toBeGreaterThan(500);
      for (const t of group) {
        const [low, high] = TREE_METRES[TREE_KINDS[treeKind(t)]];
        const metres = treeHeight(t) / UNITS_PER_METRE;
        expect(metres).toBeGreaterThanOrEqual(low - 1e-6);
        expect(metres).toBeLessThanOrEqual(high + 1e-6);
        // Even a young pine is taller than two people; nothing is a giant.
        expect(treeHeight(t) / person).toBeGreaterThan(2.5);
        expect(treeHeight(t) / person).toBeLessThan(10.5);
      }
    }
    // The ends of the range are exactly the shortest and the tallest.
    const pine = { conifer: true, shade: 0 };
    expect(treeHeight({ x: 0, z: 0, ...pine, scale: treeScale(pine, 0) }) / UNITS_PER_METRE).toBeCloseTo(12);
    expect(treeHeight({ x: 0, z: 0, ...pine, scale: treeScale(pine, 1) }) / UNITS_PER_METRE).toBeCloseTo(17);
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
