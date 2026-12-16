/** Which Polyfork tree each map tree gets, and which trees are near the camera (trees.tsx). */
import type { TreeSpot } from './scene';

/** The five Polyfork trees: two conifers, three broadleaf. */
export const TREE_KINDS = ['tree.tall_pine', 'tree.young_pine', 'tree.maple', 'tree.oak', 'tree.birch'] as const;

/** Which Polyfork tree a spot gets (fixed by its shade, so the same tree on every load). */
export function treeKind(t: TreeSpot): number {
  return t.conifer ? (t.shade < 0.5 ? 0 : 1) : 2 + Math.min(2, Math.floor(t.shade * 3));
}

/** Radius round the camera's target inside which trees are Polyfork models (scene units). */
export const NEAR_TREE_RADIUS = 46;
/** Indices of the trees within `r` of (x, z). */
export function nearTrees(spots: TreeSpot[], x: number, z: number, r: number): number[] {
  const out: number[] = [];
  const r2 = r * r;
  spots.forEach((t, i) => {
    const dx = t.x - x;
    const dz = t.z - z;
    if (dx * dx + dz * dz <= r2) out.push(i);
  });
  return out;
}
