/**
 * Voxel citizens in the v1 style (archived at tag `v1-final`, `island-view/assets/voxel/samples.ts`):
 * chunky box people about ten voxels tall with a big square head. Brought into v2 with what v1 did
 * not have: a nose, a mouth and brows with expressions (happy, sad, surprised, angry, blink), knees
 * (so people sit and stride), and the clothes, hats and tools of the 1875 concept sheets.
 *
 * One person is one skinned mesh (one draw call): every box is rigid on one of eight bones. Built
 * in voxel units (the person faces +Z, their left is +X, the feet on y = 0) and scaled so an
 * adult stands `height` scene units tall.
 */
import * as THREE from 'three';

export type VoxelAge = 'adult' | 'elder' | 'child';
export type VoxelAction = 'idle' | 'walk' | 'run' | 'sit' | 'wave' | 'lookUp';
export type VoxelExpression = 'neutral' | 'happy' | 'sad' | 'surprised' | 'angry';
export type VoxelHair = 'short' | 'sidePart' | 'bun' | 'long' | 'braids' | 'curly' | 'balding';
export type VoxelHat = 'campaign' | 'straw' | 'bowler' | 'flatCap' | 'toque' | 'bonnet';
export type VoxelProp = 'spade' | 'hammer' | 'cane' | 'basket';

export interface VoxelOutfit {
  top: string;
  sleeves: 'long' | 'rolled';
  vest?: string;
  coat?: string;
  bottom: { kind: 'trousers' | 'knickers' | 'skirt'; color: string; stripe?: string };
  legs?: string; // stockings under knickers or a skirt
  apron?: string;
  suspenders?: string;
  collar?: string;
  belt?: string;
  shoes: { kind: 'boots' | 'shoes'; color: string };
  hat?: { kind: VoxelHat; color: string; band?: string };
  prop?: VoxelProp;
}

export interface VoxelCitizenSpec {
  id: string;
  label: string;
  age: VoxelAge;
  skin: string;
  hair: string;
  hairStyle: VoxelHair;
  beard?: 'full' | 'moustache';
  glasses?: boolean;
  outfit: VoxelOutfit;
}

export const VOXEL_BONES = ['Hips', 'Spine', 'Head', 'LeftArm', 'RightArm', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'] as const;
export type VoxelBone = (typeof VOXEL_BONES)[number];
const B = Object.fromEntries(VOXEL_BONES.map((n, i) => [n, i])) as Record<VoxelBone, number>;
export const VOXEL_MORPHS = ['happy', 'sad', 'surprised', 'angry', 'blink'] as const;

/** Joint heights and offsets in voxels (v1: hips 3.4, shoulders 6.2, neck 6.6). */
export const VOXEL_JOINTS: Record<VoxelBone, [number, number, number]> = {
  Hips: [0, 3.4, 0],
  Spine: [0, 3.4, 0],
  Head: [0, 6.6, 0],
  LeftArm: [2, 6.2, 0],
  RightArm: [-2, 6.2, 0],
  LeftUpLeg: [0.8, 3.4, 0],
  LeftLeg: [0.8, 1.7, 0],
  RightUpLeg: [-0.8, 3.4, 0],
  RightLeg: [-0.8, 1.7, 0],
};
const PARENT: Record<VoxelBone, VoxelBone | null> = {
  Hips: null,
  Spine: 'Hips',
  Head: 'Spine',
  LeftArm: 'Spine',
  RightArm: 'Spine',
  LeftUpLeg: 'Hips',
  LeftLeg: 'LeftUpLeg',
  RightUpLeg: 'Hips',
  RightLeg: 'RightUpLeg',
};
/** Height of an adult to the top of the head (voxels). */
export const VOXEL_HEAD_TOP = 9.2;
/** Drawn size by age (v1: children 0.7, elders 0.95). */
export const VOXEL_AGE_SCALE: Record<VoxelAge, number> = { adult: 1, elder: 0.95, child: 0.7 };

type Tag = 'eyeL' | 'eyeR' | 'browL' | 'browR' | 'mouthL' | 'mouthC' | 'mouthR';

interface Box {
  min: [number, number, number];
  max: [number, number, number];
  color: string;
  bone: number;
  tag?: Tag;
}

function shade(hex: string, f: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

class Boxes {
  list: Box[] = [];
  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string, bone: VoxelBone, tag?: Tag) {
    this.list.push({ min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], color, bone: B[bone], tag });
  }
  /** The same box on both sides (x and −x), on the left and right bones. */
  pair(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string, left: VoxelBone, right: VoxelBone) {
    this.add(x0, y0, z0, x1, y1, z1, color, left);
    this.add(-x0, y0, z0, -x1, y1, z1, color, right);
  }
}

/** Builds every box of one citizen. */
export function voxelBoxes(spec: VoxelCitizenSpec): Box[] {
  const b = new Boxes();
  const o = spec.outfit;
  const skin = spec.skin;
  const elder = spec.age === 'elder';
  const hair = elder ? '#cfcac2' : spec.hair;
  const skirt = o.bottom.kind === 'skirt';
  const legColor = o.legs ?? skin;

  // --- Legs: shoe, shin (knee at 1.7), thigh ---
  const shoeTop = 0.6;
  b.pair(0.2, 0, -0.6, 1.4, shoeTop, 1.2, o.shoes.color, 'LeftLeg', 'RightLeg');
  b.pair(0.2, 0, -0.6, 1.4, 0.15, 1.2, shade(o.shoes.color, 0.55), 'LeftLeg', 'RightLeg');
  const shin = o.bottom.kind === 'trousers' ? o.bottom.color : legColor;
  const thigh = o.bottom.kind === 'skirt' ? legColor : o.bottom.color;
  if (o.shoes.kind === 'boots') b.pair(0.15, shoeTop, -0.65, 1.45, 1.35, 0.65, o.shoes.color, 'LeftLeg', 'RightLeg');
  b.pair(0.2, shoeTop, -0.6, 1.4, 1.7, 0.6, shin, 'LeftLeg', 'RightLeg');
  if (o.bottom.kind === 'knickers') {
    b.pair(0.2, 1.7, -0.6, 1.4, 2.0, 0.6, legColor, 'LeftUpLeg', 'RightUpLeg');
    b.pair(0.15, 2.0, -0.65, 1.45, 3.4, 0.65, thigh, 'LeftUpLeg', 'RightUpLeg');
  } else b.pair(0.2, 1.7, -0.6, 1.4, 3.4, 0.6, thigh, 'LeftUpLeg', 'RightUpLeg');
  if (o.bottom.stripe && o.bottom.kind === 'trousers') {
    b.pair(1.4, 1.75, -0.12, 1.46, 3.4, 0.12, o.bottom.stripe, 'LeftUpLeg', 'RightUpLeg');
    b.pair(1.4, o.shoes.kind === 'boots' ? 1.35 : 0.6, -0.12, 1.46, 1.7, 0.12, o.bottom.stripe, 'LeftLeg', 'RightLeg');
  }

  // --- Torso (3.4–6.6): waistband in the trouser colour, the top above ---
  if (!skirt) b.add(-1.6, 3.4, -0.8, 1.6, 3.9, 0.8, o.bottom.color, 'Spine');
  b.add(-1.6, skirt ? 3.4 : 3.9, -0.8, 1.6, 6.6, 0.8, o.top, 'Spine');
  if (o.collar) b.add(-0.9, 6.3, -0.85, 0.9, 6.75, 0.85, o.collar, 'Spine');
  if (o.belt && !skirt) b.add(-1.65, 3.75, -0.85, 1.65, 4.05, 0.85, o.belt, 'Spine');
  if (o.suspenders)
    for (const x of [-0.95, 0.65]) {
      b.add(x, 3.9, 0.8, x + 0.3, 6.6, 0.88, o.suspenders, 'Spine');
      b.add(x, 3.9, -0.88, x + 0.3, 6.6, -0.8, o.suspenders, 'Spine');
    }
  if (o.vest && !o.coat) {
    // Two front panels with the shirt showing in a V between them, a back, and buttons.
    for (const s of [1, -1]) {
      b.add(s * 0.15, 3.7, 0.8, s * 1.65, 5.6, 0.95, o.vest, 'Spine');
      b.add(s * 0.55, 5.6, 0.8, s * 1.65, 6.5, 0.95, o.vest, 'Spine');
      b.add(s * 1.6, 3.7, -0.85, s * 1.68, 6.5, 0.85, o.vest, 'Spine');
    }
    b.add(-1.65, 3.7, -0.95, 1.65, 6.5, -0.8, o.vest, 'Spine');
    for (const y of [4.0, 4.6, 5.2]) b.add(0.2, y, 0.95, 0.4, y + 0.2, 1.0, shade(o.vest, 0.45), 'Spine');
  }
  if (o.coat) {
    // A long coat (v1): panels to the knees over the top, a darker front seam.
    b.add(-1.75, 2.0, -0.95, 1.75, 6.5, 0.95, o.coat, 'Spine');
    b.add(-0.15, 2.2, 0.95, 0.15, 6.2, 1.05, shade(o.coat, 0.75), 'Spine');
    b.add(-0.6, 5.6, 0.95, 0.6, 6.5, 1.0, o.top, 'Spine');
  }
  if (skirt) {
    // A long skirt to the ankle; it stays with the hips while the legs move beneath it.
    b.add(-1.75, 0.75, -1.05, 1.75, 3.6, 1.05, o.bottom.color, 'Hips');
    b.add(-1.9, 0.75, -1.15, 1.9, 1.4, 1.15, shade(o.bottom.color, 0.9), 'Hips');
  }
  if (o.apron) {
    const z = skirt ? 1.05 : 0.8;
    b.add(-1.25, skirt ? 1.3 : 1.9, z, 1.25, 3.9, z + 0.12, o.apron, skirt ? 'Hips' : 'Spine');
    b.add(-1.65, 3.75, -0.86, 1.65, 3.95, 0.86, o.apron, 'Spine');
  }

  // --- Arms (shoulder at 6.2): sleeve, rolled cuff and forearm, hand ---
  const sleeve = o.coat ?? o.top;
  if (o.sleeves === 'rolled' && !o.coat) {
    b.pair(1.6, 5.0, -0.6, 2.4, 6.4, 0.6, sleeve, 'LeftArm', 'RightArm');
    b.pair(1.55, 4.75, -0.65, 2.45, 5.05, 0.65, shade(sleeve, 0.92), 'LeftArm', 'RightArm');
    b.pair(1.65, 3.8, -0.5, 2.35, 4.75, 0.5, skin, 'LeftArm', 'RightArm');
  } else b.pair(1.6, 3.8, -0.6, 2.4, 6.4, 0.6, sleeve, 'LeftArm', 'RightArm');
  b.pair(1.6, 3.2, -0.5, 2.4, 3.8, 0.5, skin, 'LeftArm', 'RightArm');

  // --- Head (6.6–9.2) and face ---
  b.add(-1.4, 6.6, -1.2, 1.4, 9.2, 1.2, skin, 'Head');
  b.add(-1.3, 7.85, 1.2, 1.3, 8.0, 1.22, shade(skin, 0.94), 'Head'); // brow ridge shadow
  // Eyes: white with a dark pupil (v1 had dark dots).
  for (const [s, eye] of [
    [1, 'eyeL'],
    [-1, 'eyeR'],
  ] as const) {
    b.add(s * 0.3, 7.55, 1.2, s * 0.85, 8.1, 1.26, '#f4efe8', 'Head', eye);
    b.add(s * 0.42, 7.55, 1.22, s * 0.72, 8.05, 1.3, '#2a2d36', 'Head', eye);
  }
  const browColor = elder ? '#b8b2a9' : shade(spec.hair, 0.85);
  b.add(0.25, 8.25, 1.2, 0.95, 8.45, 1.3, browColor, 'Head', 'browL');
  b.add(-0.95, 8.25, 1.2, -0.25, 8.45, 1.3, browColor, 'Head', 'browR');
  b.add(-0.2, 7.2, 1.2, 0.2, 7.7, 1.45, shade(skin, 0.9), 'Head'); // nose
  const lip = spec.age !== 'adult' || !spec.beard ? '#a8564e' : shade(skin, 0.6);
  b.add(-0.3, 6.92, 1.2, 0.3, 7.08, 1.26, lip, 'Head', 'mouthC');
  b.add(0.25, 6.92, 1.2, 0.55, 7.08, 1.25, lip, 'Head', 'mouthL');
  b.add(-0.55, 6.92, 1.2, -0.25, 7.08, 1.25, lip, 'Head', 'mouthR');
  // Ears.
  b.pair(1.4, 7.4, -0.2, 1.55, 8.1, 0.3, shade(skin, 0.92), 'Head', 'Head');

  // --- Hair (v1 styles, plus a side part and braids) ---
  const hatOn = !!o.hat && o.hat.kind !== 'bonnet';
  const top = () => b.add(-1.6, 9.2, -1.4, 1.6, 10, 1.4, hair, 'Head');
  const back = (low = 7.8) => b.add(-1.6, low, -1.4, 1.6, 9.2, -0.8, hair, 'Head');
  const sides = (low = 7.8) => b.pair(1.3, low, -1.4, 1.6, 9.2, 0.4, hair, 'Head', 'Head');
  switch (spec.hairStyle) {
    case 'short':
      if (!hatOn) top();
      back();
      sides(8.2);
      break;
    case 'sidePart':
      if (!hatOn) {
        top();
        b.add(-0.4, 8.9, 1.2, 1.6, 9.3, 1.45, hair, 'Head');
      }
      back();
      sides(8.2);
      break;
    case 'bun':
      if (!hatOn) top();
      back(8);
      sides(8);
      b.add(-0.7, 8.2, -2.0, 0.7, 9.6, -1.4, shade(hair, 0.92), 'Head');
      break;
    case 'long':
      if (!hatOn) top();
      back(6.0);
      b.pair(1.3, 6.4, -1.4, 1.6, 9.2, 0.6, hair, 'Head', 'Head');
      break;
    case 'braids':
      if (!hatOn) top();
      back(8);
      sides(8);
      for (const s of [1, -1]) {
        b.add(s * 1.25, 5.4, -0.8, s * 1.75, 8.0, -0.3, hair, 'Head');
        b.add(s * 1.2, 5.2, -0.85, s * 1.8, 5.45, -0.25, '#b0363f', 'Head');
      }
      break;
    case 'curly':
      b.add(-1.65, 8.4, -1.6, 1.65, 10.8, 1.3, hair, 'Head');
      b.add(-1.2, 10.8, -1.2, 1.2, 11.3, 0.9, hair, 'Head');
      break;
    case 'balding':
      back(7.6);
      b.pair(1.3, 7.6, -1.4, 1.55, 8.6, 0.2, hair, 'Head', 'Head');
      break;
  }
  if (spec.beard === 'full') {
    b.add(-1.45, 6.4, 0.5, 1.45, 7.4, 1.35, hair, 'Head');
    b.add(-0.35, 6.9, 1.3, 0.35, 7.1, 1.4, lip, 'Head', 'mouthC');
  }
  if (spec.beard) b.add(-0.7, 7.12, 1.2, 0.7, 7.35, 1.4, hair, 'Head'); // moustache
  if (spec.glasses) {
    // Light lenses in thin dark frames, so the eyes still show through.
    for (const s of [1, -1]) {
      b.add(s * 0.2, 7.45, 1.3, s * 1.0, 8.15, 1.33, '#d9e6ec', 'Head');
      b.add(s * 0.2, 8.1, 1.3, s * 1.0, 8.2, 1.36, '#2a2d36', 'Head');
      b.add(s * 0.2, 7.4, 1.3, s * 1.0, 7.48, 1.36, '#2a2d36', 'Head');
    }
    b.add(-0.2, 7.85, 1.3, 0.2, 7.95, 1.36, '#2a2d36', 'Head');
  }

  // --- Hats ---
  if (o.hat) {
    const c = o.hat.color;
    const band = o.hat.band ?? shade(c, 0.55);
    switch (o.hat.kind) {
      case 'campaign': // the NWMP's wide-brimmed hat with a pinched crown
        b.add(-2.5, 9.2, -2.3, 2.5, 9.4, 2.3, c, 'Head');
        b.add(-1.5, 9.4, -1.4, 1.5, 9.75, 1.4, band, 'Head');
        b.add(-1.45, 9.75, -1.35, 1.45, 10.5, 1.35, c, 'Head');
        b.add(-0.7, 10.5, -0.7, 0.7, 11.0, 0.7, c, 'Head');
        break;
      case 'straw':
        b.add(-2.7, 9.2, -2.5, 2.7, 9.35, 2.5, c, 'Head');
        b.add(-1.55, 9.35, -1.45, 1.55, 9.65, 1.45, band, 'Head');
        b.add(-1.5, 9.65, -1.4, 1.5, 10.3, 1.4, c, 'Head');
        break;
      case 'bowler':
        b.add(-1.95, 9.2, -1.8, 1.95, 9.35, 1.8, c, 'Head');
        b.add(-1.5, 9.35, -1.4, 1.5, 9.6, 1.4, band, 'Head');
        b.add(-1.5, 9.6, -1.4, 1.5, 10.4, 1.4, c, 'Head');
        b.add(-1.1, 10.4, -1.0, 1.1, 10.75, 1.0, c, 'Head');
        break;
      case 'flatCap': // v1 cap
        b.add(-1.6, 9.3, -1.45, 1.6, 10.1, 1.45, c, 'Head');
        b.add(-1.2, 9.3, 1.4, 1.2, 9.55, 2.3, shade(c, 0.85), 'Head');
        break;
      case 'toque': // v1 beanie
        b.add(-1.65, 9.0, -1.5, 1.65, 10.6, 1.45, c, 'Head');
        b.add(-1.7, 9.0, -1.55, 1.7, 9.45, 1.5, band, 'Head');
        b.add(-0.4, 10.6, -0.4, 0.4, 11.2, 0.4, band, 'Head');
        break;
      case 'bonnet': // frames the face, ties under the chin
        b.add(-1.7, 9.2, -1.6, 1.7, 10.2, 1.3, c, 'Head');
        b.pair(1.4, 7.0, -1.6, 1.7, 9.2, 1.2, c, 'Head', 'Head');
        b.add(-1.6, 7.6, -1.65, 1.6, 9.2, -1.3, c, 'Head');
        b.pair(1.0, 6.4, 0.6, 1.2, 7.0, 0.8, band, 'Head', 'Head');
        break;
    }
  }

  // --- A tool in the right hand ---
  if (o.prop) {
    const hx = -2;
    switch (o.prop) {
      case 'spade':
        b.add(hx - 0.12, 0.9, 0.55, hx + 0.12, 4.1, 0.8, '#7a5a3a', 'RightArm');
        b.add(hx - 0.55, 0.1, 0.62, hx + 0.55, 1.0, 0.74, '#8d9296', 'RightArm');
        break;
      case 'hammer':
        b.add(hx - 0.12, 2.0, 0.45, hx + 0.12, 3.5, 0.7, '#6b4a2e', 'RightArm');
        b.add(hx - 0.25, 1.75, 0.1, hx + 0.25, 2.2, 1.1, '#4a4d52', 'RightArm');
        break;
      case 'cane':
        b.add(hx - 0.12, 0, 0.6, hx + 0.12, 3.5, 0.85, '#5a3d26', 'RightArm');
        break;
      case 'basket':
        b.add(hx - 0.8, 2.0, 0.3, hx + 0.8, 2.9, 1.6, '#a98250', 'RightArm');
        b.add(hx - 0.1, 2.9, 0.85, hx + 0.1, 3.5, 1.05, '#8a6a40', 'RightArm');
        break;
    }
  }
  return b.list;
}

/** Face morphs: per-vertex deltas for the tagged face boxes. */
function faceMorphs(boxes: Box[], perBox: number): Float32Array[] {
  const n = boxes.length * perBox;
  const out = VOXEL_MORPHS.map(() => new Float32Array(n * 3));
  const [happy, sad, surprised, angry, blink] = out;
  boxes.forEach((bx, i) => {
    if (!bx.tag) return;
    const cx = (bx.min[0] + bx.max[0]) / 2;
    const cy = (bx.min[1] + bx.max[1]) / 2;
    for (let k = 0; k < perBox; k++) {
      const v = i * perBox + k;
      // Vertices of a box are listed by corner: recover the corner from the build order.
      const corner = BOX_CORNERS[BOX_TRIS[k]];
      const x = corner[0] ? bx.max[0] : bx.min[0];
      const y = corner[1] ? bx.max[1] : bx.min[1];
      const up = y > cy;
      const set = (arr: Float32Array, dx: number, dy: number) => {
        arr[v * 3] += dx;
        arr[v * 3 + 1] += dy;
      };
      const inner = Math.abs(x) < Math.abs(cx);
      switch (bx.tag) {
        case 'eyeL':
        case 'eyeR':
          set(blink, 0, (cy - y) * 0.9);
          set(happy, 0, up ? -(y - cy) * 0.55 : 0);
          set(surprised, 0, (y - cy) * 0.35);
          break;
        case 'browL':
        case 'browR':
          set(surprised, 0, 0.3);
          set(sad, 0, inner ? 0.28 : -0.05);
          set(angry, 0, inner ? -0.28 : 0.08);
          set(happy, 0, 0.1);
          break;
        case 'mouthL':
        case 'mouthR': {
          const out2 = Math.abs(x) > Math.abs(cx);
          set(happy, 0, out2 ? 0.3 : 0.12);
          set(sad, 0, out2 ? -0.28 : -0.1);
          set(angry, 0, out2 ? -0.12 : 0);
          set(surprised, Math.sign(cx) * -0.12, 0);
          break;
        }
        case 'mouthC':
          set(surprised, x > cx ? -0.05 : 0.05, up ? 0.08 : -0.4);
          set(happy, 0, up ? 0 : -0.06);
          break;
      }
    }
  });
  return out;
}

// A box's 8 corners as (x, y, z) picks of min (0) / max (1), and its 12 triangles (outward).
const BOX_CORNERS: [number, number, number][] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];
const BOX_QUADS = [
  [4, 5, 6, 7], // +z
  [1, 0, 3, 2], // -z
  [5, 1, 2, 6], // +x
  [0, 4, 7, 3], // -x
  [7, 6, 2, 3], // +y
  [0, 1, 5, 4], // -y
];
const BOX_TRIS = BOX_QUADS.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);

export interface VoxelCitizen {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: Record<VoxelBone, THREE.Bone>;
  spec: VoxelCitizenSpec;
  /** Scene units per voxel. */
  voxel: number;
  triangles: number;
  dispose: () => void;
}

/** Builds one voxel citizen; an adult is `height` scene units to the top of the head. */
export function buildVoxelCitizen(spec: VoxelCitizenSpec, height = 1.0): VoxelCitizen {
  const boxes = voxelBoxes(spec);
  const perBox = BOX_TRIS.length;
  const n = boxes.length * perBox;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const idx = new Uint16Array(n * 4);
  const wts = new Float32Array(n * 4);
  const c = new THREE.Color();
  boxes.forEach((bx, i) => {
    c.set(bx.color);
    for (let k = 0; k < perBox; k++) {
      const v = i * perBox + k;
      const corner = BOX_CORNERS[BOX_TRIS[k]];
      pos[v * 3] = corner[0] ? bx.max[0] : bx.min[0];
      pos[v * 3 + 1] = corner[1] ? bx.max[1] : bx.min[1];
      pos[v * 3 + 2] = corner[2] ? bx.max[2] : bx.min[2];
      col.set([c.r, c.g, c.b], v * 3);
      idx[v * 4] = bx.bone;
      wts[v * 4] = 1;
    }
  });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geom.setAttribute('skinWeight', new THREE.BufferAttribute(wts, 4));
  geom.morphAttributes.position = faceMorphs(boxes, perBox).map((a) => new THREE.BufferAttribute(a, 3));
  geom.morphTargetsRelative = true;
  geom.computeVertexNormals();

  const bones = {} as Record<VoxelBone, THREE.Bone>;
  for (const name of VOXEL_BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    bones[name] = bone;
  }
  for (const name of VOXEL_BONES) {
    const p = PARENT[name];
    const j = new THREE.Vector3(...VOXEL_JOINTS[name]);
    if (p) {
      bones[p].add(bones[name]);
      bones[name].position.copy(j.sub(new THREE.Vector3(...VOXEL_JOINTS[p])));
    } else bones[name].position.copy(j);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  const mesh = new THREE.SkinnedMesh(geom, mat);
  mesh.name = `voxel-citizen-${spec.id}`;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones.Hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(VOXEL_BONES.map((nm) => bones[nm])));
  mesh.morphTargetInfluences = VOXEL_MORPHS.map(() => 0);

  const voxel = (height / VOXEL_HEAD_TOP) * VOXEL_AGE_SCALE[spec.age];
  const root = new THREE.Group();
  const scaled = new THREE.Group();
  scaled.scale.setScalar(voxel);
  scaled.add(mesh);
  root.add(scaled);
  return {
    root,
    mesh,
    bones,
    spec,
    voxel,
    triangles: n / 3,
    dispose: () => {
      geom.dispose();
      mat.dispose();
    },
  };
}

/** Walking and running pace in voxels per second (the feet keep up with it), and step cycles per second. */
export function voxelGait(action: 'walk' | 'run'): { speed: number; rate: number; swing: number } {
  const swing = action === 'walk' ? 0.55 : 0.95;
  const rate = action === 'walk' ? 1.1 : 1.7;
  // One cycle is two steps; a step is about twice the leg (3.4 voxels) times the sine of the swing.
  const step = 2 * 3.4 * Math.sin(swing) * 0.85;
  return { speed: 2 * step * rate, rate, swing };
}

/** Poses a citizen for `action` at time `t` (seconds), always from the rest pose. */
export function poseVoxelCitizen(c: VoxelCitizen, action: VoxelAction, t: number): void {
  const b = c.bones;
  for (const name of VOXEL_BONES) b[name].rotation.set(0, 0, 0);
  b.Hips.position.set(...VOXEL_JOINTS.Hips);
  const stoop = c.spec.age === 'elder' ? 0.14 : 0;
  b.Spine.rotation.x = stoop;
  b.Head.rotation.x = -stoop * 0.6;
  b.LeftArm.rotation.z = 0.06;
  b.RightArm.rotation.z = -0.06;
  switch (action) {
    case 'idle': {
      const br = Math.sin(t * 1.7) * 0.025;
      b.Spine.rotation.x += br;
      b.Head.rotation.y = Math.sin(t * 0.4) * 0.15;
      b.LeftArm.rotation.z += br;
      b.RightArm.rotation.z -= br;
      return;
    }
    case 'walk':
    case 'run': {
      const run = action === 'run';
      const { rate, swing } = voxelGait(action);
      const p = t * rate * Math.PI * 2;
      const s = Math.sin(p);
      // Legs swing opposite each other, each arm with the opposite leg (v1); the knee bends as
      // the leg comes forward.
      b.LeftUpLeg.rotation.x = -s * swing;
      b.RightUpLeg.rotation.x = s * swing;
      b.LeftLeg.rotation.x = Math.max(0, Math.cos(p)) * (run ? 1.2 : 0.55);
      b.RightLeg.rotation.x = Math.max(0, -Math.cos(p)) * (run ? 1.2 : 0.55);
      const arm = run ? 0.95 : 0.5;
      b.LeftArm.rotation.x = s * arm;
      b.RightArm.rotation.x = -s * arm;
      b.Hips.position.y = VOXEL_JOINTS.Hips[1] - Math.abs(Math.cos(p)) * (run ? 0.3 : 0.12);
      b.Spine.rotation.x = stoop + (run ? 0.2 : 0.03);
      b.Spine.rotation.y = -s * (run ? 0.12 : 0.06);
      return;
    }
    case 'sit': {
      // On a seat at knee height: thighs forward, shins down.
      b.Hips.position.set(0, 1.9, -0.5);
      b.LeftUpLeg.rotation.x = -Math.PI / 2;
      b.RightUpLeg.rotation.x = -Math.PI / 2;
      b.LeftLeg.rotation.x = Math.PI / 2;
      b.RightLeg.rotation.x = Math.PI / 2;
      b.LeftArm.rotation.x = -0.35;
      b.RightArm.rotation.x = -0.35;
      b.Head.rotation.y = Math.sin(t * 0.45) * 0.2;
      return;
    }
    case 'wave': {
      // The left hand (tools are carried in the right) raised and waving (v1 cheer, one arm).
      b.LeftArm.rotation.z = 2.6 + Math.sin(t * 9) * 0.25;
      b.Head.rotation.z = -0.06;
      return;
    }
    case 'lookUp': {
      // Head back, the left hand up at the brow.
      b.Head.rotation.x = -0.5 + Math.sin(t * 0.5) * 0.05;
      b.Head.rotation.y = Math.sin(t * 0.3) * 0.15;
      b.LeftArm.rotation.set(-2.5, 0, -0.45);
      return;
    }
  }
}

/** One expression at full weight (the others off) plus a blink (0–1). */
export function setVoxelExpression(c: VoxelCitizen, expression: VoxelExpression, blink = 0): void {
  const inf = c.mesh.morphTargetInfluences;
  if (!inf) return;
  VOXEL_MORPHS.forEach((name, i) => {
    inf[i] = name === 'blink' ? Math.min(1, Math.max(0, blink)) : name === expression ? 1 : 0;
  });
}
