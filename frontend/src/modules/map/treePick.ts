/** Which Polyfork tree each map tree gets, how tall it is, and which trees are near the camera (trees.tsx). */
import manifest from './polyforkModels.json';
import type { TreeSpot } from './scene';

/** The five Polyfork trees: two conifers, three broadleaf. */
export const TREE_KINDS = ['tree.tall_pine', 'tree.young_pine', 'tree.maple', 'tree.oak', 'tree.birch'] as const;

/** Which Polyfork tree a spot gets (fixed by its shade, so the same tree on every load). */
export function treeKind(t: Pick<TreeSpot, 'conifer' | 'shade'>): number {
  return t.conifer ? (t.shade < 0.5 ? 0 : 1) : 2 + Math.min(2, Math.floor(t.shade * 3));
}

/** A log cabin's height (house Lv2, scene units): what most trees stand next to. */
export const CABIN_HEIGHT = 1.9;

/**
 * How tall each kind stands, in cabin heights, shortest to tallest. Houses are drawn smaller than
 * life beside people, so trees are sized by the houses: real heights in metres made them giants.
 */
export const TREE_CABINS: Record<(typeof TREE_KINDS)[number], [number, number]> = {
  'tree.tall_pine': [2.2, 2.8],
  'tree.young_pine': [1.1, 1.6],
  'tree.maple': [1.6, 2.1],
  'tree.oak': [1.6, 2.1],
  'tree.birch': [1.7, 2.2],
};

/** Each kind's model height at scale 1 (scene units). */
export const TREE_MODEL_HEIGHT = TREE_KINDS.map((k) => manifest.models[k].height);
/** Crown radius at scale 1 (measured from the models, half their widest side). */
const CROWN_RADIUS = [0.9, 0.97, 0.98, 1.33, 0.91];

/** A tree's scale from its kind and a random number 0..1 (the one size rule for the whole map). */
export function treeScale(t: Pick<TreeSpot, 'conifer' | 'shade'>, r: number): number {
  const k = treeKind(t);
  const [low, high] = TREE_CABINS[TREE_KINDS[k]];
  return ((low + (high - low) * r) * CABIN_HEIGHT) / TREE_MODEL_HEIGHT[k];
}

/** A tree's height and crown radius in scene units. */
export const treeHeight = (t: TreeSpot): number => TREE_MODEL_HEIGHT[treeKind(t)] * t.scale;
export const crownRadius = (t: TreeSpot): number => CROWN_RADIUS[treeKind(t)] * t.scale;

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
