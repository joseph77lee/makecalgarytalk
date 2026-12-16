/**
 * Ground dressing from the showcase (tab 1): a rock, grass tuft or wildflower at the foot of about a
 * third of the trees, and firewood or a barrel beside about three houses in four. Positions are fixed
 * by the tree's index or the house's id, so they look the same on every load and device.
 */
import type { TreeSpot } from './scene';

export const DRESSING_KINDS = ['rock.large', 'rock.medium', 'rock.small', 'plant.grass', 'plant.wildflower', 'prop.firewood', 'prop.barrel'] as const;
export type DressingKind = (typeof DRESSING_KINDS)[number];

export interface Dressing {
  kind: DressingKind;
  x: number;
  z: number;
  rotation: number;
  scale: number;
}

/** A stable number in [0, 1) from an integer seed and a salt. */
function hash(n: number, salt: number): number {
  const s = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function hashString(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Share of trees with something at their foot. */
export const TREE_DRESSING_SHARE = 0.35;

/** A rock, grass tuft or wildflower at the foot of some trees (never in the trunk: 0.9–1.7 out). */
export function treeDressing(spots: TreeSpot[]): Dressing[] {
  const kinds: DressingKind[] = ['rock.large', 'rock.medium', 'rock.small', 'plant.grass', 'plant.grass', 'plant.wildflower'];
  const out: Dressing[] = [];
  spots.forEach((t, i) => {
    if (hash(i, 1) >= TREE_DRESSING_SHARE) return;
    const a = hash(i, 2) * Math.PI * 2;
    const d = (0.9 + hash(i, 3) * 0.8) * t.scale;
    out.push({ kind: kinds[Math.floor(hash(i, 4) * kinds.length)], x: t.x + Math.sin(a) * d, z: t.z + Math.cos(a) * d, rotation: hash(i, 5) * Math.PI * 2, scale: 0.8 + hash(i, 6) * 0.5 });
  });
  return out;
}

/** A house as the dressing needs it: where it stands, which way it faces, how wide it is. */
export interface DressedHouse {
  id: string;
  x: number;
  z: number;
  rotation: number;
  width: number;
}

/** Firewood (half the houses) or a barrel (a quarter) beside a house, on one side of its front. */
export function houseDressing(houses: DressedHouse[]): Dressing[] {
  const out: Dressing[] = [];
  for (const h of houses) {
    const n = hashString(h.id);
    const r = (n % 1000) / 1000;
    const kind: DressingKind | null = r < 0.5 ? 'prop.firewood' : r < 0.75 ? 'prop.barrel' : null;
    if (!kind) continue;
    const side = (n >> 10) & 1 ? 1 : -1;
    // In the house's own space: beside the wall, a little toward the front (+z).
    const lx = side * (h.width / 2 + 0.4);
    const lz = 0.35;
    const c = Math.cos(h.rotation);
    const s = Math.sin(h.rotation);
    out.push({ kind, x: h.x + lx * c + lz * s, z: h.z - lx * s + lz * c, rotation: h.rotation, scale: 1 });
  }
  return out;
}
