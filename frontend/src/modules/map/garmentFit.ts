/**
 * Fits a garment (or hair, or headwear) taken from one Polyfork character onto another character's
 * body. Polyfork people share bone names but not proportions (head heights range from 1.0 m to
 * 1.6 m), so a garment cannot simply be re-bound. The fit runs in three steps, all in rest pose:
 *
 *  1. Bone transfer: every vertex follows its own bones from the donor rest frame to the target
 *     rest frame (translation, the bone's direction and its length; bone roll is ignored because
 *     the two model families do not share axis conventions).
 *  2. Surface transfer: the donor body is moved the same way, and for each donor body vertex we
 *     measure how far the target body surface lies along the surface normal. Each garment vertex
 *     takes the smooth (inverse-distance) average of that offset from the donor body vertices
 *     around it, so the garment keeps the same gap from the new body that it had on the old one.
 *  3. Clearance: anything still closer than `gap` to the body or to the layers already worn is
 *     pushed out along the surface normal, so nothing pokes through.
 *
 * Every step depends only on a vertex's position and skin weights, so split vertices at seams
 * (same position, different colour or normal) move identically and garments never crack open.
 * Vertices that end up hugging the body take the body's skin weights, so tight clothing bends
 * exactly with the skin when the character walks.
 */
import * as THREE from 'three';

/** A rest-pose point cloud: positions, normals and four bone weights per point. */
export interface RestCloud {
  pos: Float32Array;
  nrm: Float32Array;
  /** Bone indices into the owning skeleton's bone list, 4 per point. */
  idx: Uint16Array;
  wts: Float32Array;
}

/** Rest-pose bone frames by bone name, plus the parent of each bone. */
export interface RestRig {
  world: Map<string, THREE.Matrix4>;
  parent: Map<string, string | null>;
  children: Map<string, string[]>;
}

/** Packs a grid cell into one number (cells within ±512 of the origin, plenty for a person). */
const cellKey = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);

/** Uniform hash grid for nearest-point queries on a point cloud. */
export class PointGrid {
  private readonly cells = new Map<number, number[]>();
  readonly pos: Float32Array;
  readonly cell: number;
  constructor(pos: Float32Array, cell: number) {
    this.pos = pos;
    this.cell = cell;
    for (let i = 0; i < pos.length / 3; i++) {
      const k = this.key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    }
  }

  private key(x: number, y: number, z: number): number {
    return cellKey(Math.floor(x / this.cell), Math.floor(y / this.cell), Math.floor(z / this.cell));
  }

  /** Indices of every point within `radius` of (x, y, z), with squared distances. */
  within(x: number, y: number, z: number, radius: number): { i: number; d2: number }[] {
    const out: { i: number; d2: number }[] = [];
    const r = Math.ceil(radius / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const cz = Math.floor(z / this.cell);
    const r2 = radius * radius;
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++)
        for (let c = -r; c <= r; c++) {
          const list = this.cells.get(cellKey(cx + a, cy + b, cz + c));
          if (!list) continue;
          for (const i of list) {
            const dx = this.pos[i * 3] - x;
            const dy = this.pos[i * 3 + 1] - y;
            const dz = this.pos[i * 3 + 2] - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 <= r2) out.push({ i, d2 });
          }
        }
    return out;
  }

  /** Nearest point within `maxRadius` that passes `accept` (or -1), searching outward ring by ring. */
  nearest(x: number, y: number, z: number, maxRadius: number, accept?: (i: number) => boolean): number {
    let radius = Math.min(this.cell, maxRadius);
    for (;;) {
      let best = -1;
      let bestD2 = Infinity;
      for (const { i, d2 } of this.within(x, y, z, radius)) {
        if (d2 < bestD2 && (!accept || accept(i))) {
          best = i;
          bestD2 = d2;
        }
      }
      if (best >= 0) return best;
      if (radius >= maxRadius) return -1;
      radius = Math.min(maxRadius, radius * 2);
    }
  }
}

/** Dominant bone index of point `i`. */
export function dominantBone(cloud: RestCloud, i: number): number {
  let best = cloud.idx[i * 4];
  let bestW = -1;
  for (let k = 0; k < 4; k++) {
    if (cloud.wts[i * 4 + k] > bestW) {
      bestW = cloud.wts[i * 4 + k];
      best = cloud.idx[i * 4 + k];
    }
  }
  return best;
}

/**
 * Maps a donor bone name to a target bone name: the same name when the target has it, otherwise the
 * nearest ancestor the target has (e.g. the faceted family's `Face_Jaw` → `Head`).
 */
export function mapBoneName(name: string, donor: RestRig, target: RestRig): string | null {
  let n: string | null = name;
  while (n) {
    if (target.world.has(n)) return n;
    n = donor.parent.get(n) ?? null;
  }
  return null;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Vector from a bone's head to its child's head. */
function boneDirection(rig: RestRig, name: string, childName: string, out: THREE.Vector3): boolean {
  const self = rig.world.get(name);
  const child = rig.world.get(childName);
  if (!self || !child) return false;
  out.setFromMatrixPosition(child).sub(_c.setFromMatrixPosition(self));
  return out.lengthSq() > 1e-10;
}

/** Bones shorter than this are moved but not turned (metres). */
const MIN_ROTATING_BONE = 0.1;

/**
 * Rest-frame transfer for one bone: move the donor bone's head onto the target bone's head, turn
 * the bone's direction onto the target's, and stretch along the bone to the target's length. The
 * stretch applies only between the bone's two ends; beyond its end a point just moves with the end
 * (a hat on a longer neck rises with the head instead of being stretched with the neck).
 */
export interface BoneTransfer {
  dPos: THREE.Vector3;
  tPos: THREE.Vector3;
  rot: THREE.Quaternion;
  /** Donor bone direction (unit) and length, and the length ratio; `len` 0 for leaf bones. */
  axis: THREE.Vector3;
  len: number;
  stretch: number;
}

export function boneTransfer(name: string, donor: RestRig, target: RestRig): BoneTransfer {
  const t: BoneTransfer = {
    dPos: new THREE.Vector3(),
    tPos: new THREE.Vector3(),
    rot: new THREE.Quaternion(),
    axis: new THREE.Vector3(0, 1, 0),
    len: 0,
    stretch: 1,
  };
  const dw = donor.world.get(name);
  const tw = target.world.get(name);
  if (!dw || !tw) return t;
  t.dPos.setFromMatrixPosition(dw);
  t.tPos.setFromMatrixPosition(tw);
  const child = (target.children.get(name) ?? []).find((c) => donor.world.has(c)) ?? null;
  const dDir = new THREE.Vector3();
  const tDir = new THREE.Vector3();
  if (child && boneDirection(donor, name, child, dDir) && boneDirection(target, name, child, tDir)) {
    const dLen = dDir.length();
    const tLen = tDir.length();
    t.axis.copy(dDir).normalize();
    t.len = dLen;
    t.stretch = Math.max(0.6, Math.min(1.6, tLen / dLen));
    // Only long bones (limbs, spine) say reliably which way they point. A short bone such as the
    // neck (5–8 cm) tilts 20° between models and would tip a hat over the eyes; leaves (head,
    // hands, toes) have no direction of their own. Those only move.
    if (dLen >= MIN_ROTATING_BONE && tLen >= MIN_ROTATING_BONE) t.rot.setFromUnitVectors(t.axis, tDir.normalize());
  }
  return t;
}

/** Moves one point with one bone (see `boneTransfer`). */
export function applyBoneTransfer(t: BoneTransfer, p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.copy(p).sub(t.dPos);
  if (t.len > 0) {
    const along = Math.max(0, Math.min(t.len, out.dot(t.axis)));
    out.addScaledVector(t.axis, along * (t.stretch - 1));
  }
  return out.applyQuaternion(t.rot).add(t.tPos);
}

/** Applies the weighted bone transfer of point `i` of `cloud` (whose bones are `transfers`). */
function transferPoint(cloud: RestCloud, i: number, transfers: BoneTransfer[], out: THREE.Vector3): THREE.Vector3 {
  _a.set(cloud.pos[i * 3], cloud.pos[i * 3 + 1], cloud.pos[i * 3 + 2]);
  out.set(0, 0, 0);
  let total = 0;
  for (let k = 0; k < 4; k++) {
    const w = cloud.wts[i * 4 + k];
    const t = transfers[cloud.idx[i * 4 + k]];
    if (w <= 0 || !t) continue;
    out.addScaledVector(applyBoneTransfer(t, _a, _b), w);
    total += w;
  }
  if (total > 0) out.multiplyScalar(1 / total);
  else out.copy(_a);
  return out;
}

/** Skin closer than this is the matching surface; farther than `MISSING_SKIN` it is not (metres). */
const MATCHED_SKIN = 0.035;
const MISSING_SKIN = 0.065;

/** Everything about a donor → target pair that does not depend on the garment. */
export interface FitContext {
  /** Bone transfer per donor bone index. */
  transfers: BoneTransfer[];
  /** Target bone index per donor bone index. */
  boneMap: number[];
  donorBody: RestCloud;
  donorGrid: PointGrid;
  /** Offset (x, y, z) per donor body vertex that lands it on the target body surface. */
  bodyOffset: Float32Array;
  targetBody: RestCloud;
  targetGrid: PointGrid;
}

export function makeFitContext(
  donor: RestRig,
  donorBones: string[],
  donorBody: RestCloud,
  target: RestRig,
  targetBones: string[],
  targetBody: RestCloud,
): FitContext {
  const targetIndex = new Map(targetBones.map((n, i) => [n, i]));
  const mapped = donorBones.map((n) => mapBoneName(n, donor, target));
  const transfers = mapped.map((n) => (n ? boneTransfer(n, donor, target) : boneTransfer('', donor, target)));
  const boneMap = mapped.map((n) => (n ? (targetIndex.get(n) ?? 0) : 0));

  const donorGrid = new PointGrid(donorBody.pos, 0.03);
  const targetGrid = new PointGrid(targetBody.pos, 0.03);
  const n = donorBody.pos.length / 3;
  const bodyOffset = new Float32Array(n * 3);
  const moved = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    transferPoint(donorBody, i, transfers, moved);
    // Prefer target skin on the same bone, so an arm never lands on the chest beside it.
    const bone = boneMap[dominantBone(donorBody, i)];
    let j = targetGrid.nearest(moved.x, moved.y, moved.z, 0.12, (t) => dominantBone(targetBody, t) === bone);
    if (j < 0) j = targetGrid.nearest(moved.x, moved.y, moved.z, 0.12);
    if (j < 0) continue;
    // Polyfork bodies leave out skin that clothes or hair always cover (the man has no scalp).
    // When the nearest target skin is far away it is the wrong surface, so trust the bones there.
    const dist = Math.hypot(targetBody.pos[j * 3] - moved.x, targetBody.pos[j * 3 + 1] - moved.y, targetBody.pos[j * 3 + 2] - moved.z);
    const trust = Math.max(0, Math.min(1, (MISSING_SKIN - dist) / (MISSING_SKIN - MATCHED_SKIN)));
    if (trust <= 0) continue;
    const nx = targetBody.nrm[j * 3];
    const ny = targetBody.nrm[j * 3 + 1];
    const nz = targetBody.nrm[j * 3 + 2];
    const s =
      ((targetBody.pos[j * 3] - moved.x) * nx + (targetBody.pos[j * 3 + 1] - moved.y) * ny + (targetBody.pos[j * 3 + 2] - moved.z) * nz) *
      trust;
    bodyOffset[i * 3] = nx * s;
    bodyOffset[i * 3 + 1] = ny * s;
    bodyOffset[i * 3 + 2] = nz * s;
  }
  return { transfers, boneMap, donorBody, donorGrid, bodyOffset, targetBody, targetGrid };
}

export interface FitOptions {
  /** Minimum distance from the body and from earlier layers, in metres. */
  gap: number;
  /** Rest-pose points (body + layers already worn) this garment must stay outside of. */
  collision: RestCloud[];
  /** Distance under which a vertex takes the body's skin weights (tight clothing). */
  hugDistance?: number;
}

export interface FittedGarment {
  pos: Float32Array;
  idx: Uint16Array;
  wts: Float32Array;
}

/** Fits a donor garment (rest-pose cloud in donor space, donor bone indices) onto the target. */
export function fitGarment(ctx: FitContext, garment: RestCloud, options: FitOptions): FittedGarment {
  const n = garment.pos.length / 3;
  const out: FittedGarment = {
    pos: new Float32Array(n * 3),
    idx: new Uint16Array(n * 4),
    wts: new Float32Array(n * 4),
  };
  const moved = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const grids = options.collision.map((c) => new PointGrid(c.pos, 0.03));
  const hug = options.hugDistance ?? 0.03;

  // Outward direction per vertex, averaged over every vertex at the same position (seam twins and
  // the inner/outer faces of a hem share one answer, so they move together). Null where the faces
  // cancel out (a thin edge): such vertices clear every surface.
  const welded = new Map<string, THREE.Vector3>();
  const posKey = (i: number) =>
    `${Math.round(garment.pos[i * 3] * 5000)},${Math.round(garment.pos[i * 3 + 1] * 5000)},${Math.round(garment.pos[i * 3 + 2] * 5000)}`;
  for (let i = 0; i < n; i++) {
    const k = posKey(i);
    const v = welded.get(k) ?? new THREE.Vector3();
    welded.set(k, v.add(_b.set(garment.nrm[i * 3], garment.nrm[i * 3 + 1], garment.nrm[i * 3 + 2])));
  }
  const facingOf = (i: number): THREE.Vector3 | null => {
    const v = welded.get(posKey(i))!;
    if (v.length() < 0.3) return null;
    const t = ctx.transfers[dominantBone(garment, i)];
    return _c.copy(v).normalize().applyQuaternion(t ? t.rot : new THREE.Quaternion());
  };

  for (let i = 0; i < n; i++) {
    const gx = garment.pos[i * 3];
    const gy = garment.pos[i * 3 + 1];
    const gz = garment.pos[i * 3 + 2];
    transferPoint(garment, i, ctx.transfers, moved);

    // Smooth surface offset from the donor body around this vertex.
    offset.set(0, 0, 0);
    let near = ctx.donorGrid.within(gx, gy, gz, 0.06);
    if (near.length === 0) {
      const j = ctx.donorGrid.nearest(gx, gy, gz, 0.15);
      near = j >= 0 ? [{ i: j, d2: 0 }] : [];
    }
    if (near.length > 16) near = near.sort((p, q) => p.d2 - q.d2).slice(0, 16);
    let wsum = 0;
    for (const { i: j, d2 } of near) {
      const w = 1 / (d2 + 1e-5);
      offset.x += ctx.bodyOffset[j * 3] * w;
      offset.y += ctx.bodyOffset[j * 3 + 1] * w;
      offset.z += ctx.bodyOffset[j * 3 + 2] * w;
      wsum += w;
    }
    if (wsum > 0) moved.addScaledVector(offset, 1 / wsum);

    // Clearance against the body and earlier layers. Only surfaces facing the same way count:
    // hair and garments are shells, and their inner faces would push the wrong way.
    const facing = facingOf(i);
    const sameSide = (cloud: RestCloud) => (j: number) =>
      !facing ||
      cloud.nrm[j * 3] * facing.x + cloud.nrm[j * 3 + 1] * facing.y + cloud.nrm[j * 3 + 2] * facing.z > 0.2;
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < grids.length; c++) {
        const cloud = options.collision[c];
        const j = grids[c].nearest(moved.x, moved.y, moved.z, 0.06, sameSide(cloud));
        if (j < 0) continue;
        const nx = cloud.nrm[j * 3];
        const ny = cloud.nrm[j * 3 + 1];
        const nz = cloud.nrm[j * 3 + 2];
        const s =
          (moved.x - cloud.pos[j * 3]) * nx + (moved.y - cloud.pos[j * 3 + 1]) * ny + (moved.z - cloud.pos[j * 3 + 2]) * nz;
        if (s < options.gap) moved.set(moved.x + nx * (options.gap - s), moved.y + ny * (options.gap - s), moved.z + nz * (options.gap - s));
      }
    }
    out.pos[i * 3] = moved.x;
    out.pos[i * 3 + 1] = moved.y;
    out.pos[i * 3 + 2] = moved.z;

    // Skin weights: the donor's (renamed to target bones), blended into the body's where it hugs.
    const weights = new Map<number, number>();
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const w = garment.wts[i * 4 + k];
      if (w <= 0) continue;
      total += w;
    }
    const j = ctx.targetGrid.nearest(moved.x, moved.y, moved.z, hug * 2);
    let blend = 0;
    if (j >= 0) {
      const d = Math.hypot(
        moved.x - ctx.targetBody.pos[j * 3],
        moved.y - ctx.targetBody.pos[j * 3 + 1],
        moved.z - ctx.targetBody.pos[j * 3 + 2],
      );
      blend = Math.max(0, Math.min(1, (hug * 2 - d) / hug));
    }
    for (let k = 0; k < 4; k++) {
      const w = garment.wts[i * 4 + k];
      if (w <= 0) continue;
      const b = ctx.boneMap[garment.idx[i * 4 + k]];
      weights.set(b, (weights.get(b) ?? 0) + ((1 - blend) * w) / (total || 1));
    }
    if (j >= 0 && blend > 0) {
      for (let k = 0; k < 4; k++) {
        const w = ctx.targetBody.wts[j * 4 + k];
        if (w <= 0) continue;
        const b = ctx.targetBody.idx[j * 4 + k];
        weights.set(b, (weights.get(b) ?? 0) + blend * w);
      }
    }
    const top = [...weights].sort((p, q) => q[1] - p[1]).slice(0, 4);
    const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      out.idx[i * 4 + k] = top[k]?.[0] ?? 0;
      out.wts[i * 4 + k] = top[k] ? top[k][1] / sum : 0;
    }
  }
  return out;
}

const CONE = (10 * Math.PI) / 180;
const COVER = (25 * Math.PI) / 180;

/**
 * Tucks hair under headwear. Seen from `center` (a point inside the skull), every direction the
 * hat covers has a hat radius: the nearest of the hat's outer vertices in a cone that opens from
 * the hat vertex closest in direction (the lining faces point inwards and are ignored). Hair
 * farther out than that, by up to `reach`, is pulled in to `gap` under the hat. Directions more
 * than `COVER` from any hat vertex (the nape below a cap) keep their hair. Works in place.
 */
export function tuckUnder(hair: { pos: Float32Array }, hats: RestCloud[], center: THREE.Vector3, gap: number, reach = 0.06): void {
  const n = hair.pos.length / 3;
  for (const hat of hats) {
    // Outer hat points as unit directions + radii from the centre.
    const dirs: number[] = [];
    const radii: number[] = [];
    for (let k = 0; k < hat.pos.length / 3; k++) {
      const x = hat.pos[k * 3] - center.x;
      const y = hat.pos[k * 3 + 1] - center.y;
      const z = hat.pos[k * 3 + 2] - center.z;
      const r = Math.hypot(x, y, z);
      if (r < 1e-6) continue;
      if (hat.nrm[k * 3] * x + hat.nrm[k * 3 + 1] * y + hat.nrm[k * 3 + 2] * z <= 0) continue;
      dirs.push(x / r, y / r, z / r);
      radii.push(r);
    }
    for (let i = 0; i < n; i++) {
      const x = hair.pos[i * 3] - center.x;
      const y = hair.pos[i * 3 + 1] - center.y;
      const z = hair.pos[i * 3 + 2] - center.z;
      const r = Math.hypot(x, y, z);
      if (r < 1e-6) continue;
      // Low-poly hats can have their nearest vertex 20° away (a toque's crown), so the cone opens
      // from the nearest hat direction; beyond `COVER` degrees the hat does not cover this hair.
      let best = -1;
      const cos = new Float32Array(radii.length);
      for (let k = 0; k < radii.length; k++) {
        cos[k] = (dirs[k * 3] * x + dirs[k * 3 + 1] * y + dirs[k * 3 + 2] * z) / r;
        if (cos[k] > best) best = cos[k];
      }
      const bestAngle = Math.acos(Math.min(1, best));
      if (bestAngle > COVER) continue;
      const limit = Math.cos(bestAngle + CONE);
      let hatR = Infinity;
      for (let k = 0; k < radii.length; k++) if (cos[k] >= limit) hatR = Math.min(hatR, radii[k]);
      if (r <= hatR - gap || r - hatR > reach) continue;
      const f = (hatR - gap) / r;
      hair.pos[i * 3] = center.x + x * f;
      hair.pos[i * 3 + 1] = center.y + y * f;
      hair.pos[i * 3 + 2] = center.z + z * f;
    }
  }
}

/**
 * Pulls an inner layer in under a new outer layer wherever it would show through (stockings under a
 * skirt, a shirt under a coat). Only outer faces facing the same way count, a vertex moves at most
 * `maxMove`, and the outward direction is shared by every vertex at one position so seams stay
 * closed. Works in place on `inner.pos`.
 */
export function tuckInner(
  inner: { pos: Float32Array; nrm: Float32Array },
  outer: RestCloud,
  gap: number,
  reach = 0.06,
  maxMove = 0.04,
): number {
  const n = inner.pos.length / 3;
  const key = (i: number) =>
    `${Math.round(inner.pos[i * 3] * 5000)},${Math.round(inner.pos[i * 3 + 1] * 5000)},${Math.round(inner.pos[i * 3 + 2] * 5000)}`;
  const welded = new Map<string, THREE.Vector3>();
  for (let i = 0; i < n; i++) {
    const k = key(i);
    welded.set(k, (welded.get(k) ?? new THREE.Vector3()).add(_b.set(inner.nrm[i * 3], inner.nrm[i * 3 + 1], inner.nrm[i * 3 + 2])));
  }
  const keys = Array.from({ length: n }, (_, i) => key(i));
  const grid = new PointGrid(outer.pos, 0.03);
  let moved = 0;
  for (let i = 0; i < n; i++) {
    const f = welded.get(keys[i])!;
    if (f.length() < 0.3) continue;
    const fx = f.x / f.length();
    const fy = f.y / f.length();
    const fz = f.z / f.length();
    const x = inner.pos[i * 3];
    const y = inner.pos[i * 3 + 1];
    const z = inner.pos[i * 3 + 2];
    const j = grid.nearest(x, y, z, reach, (k) => outer.nrm[k * 3] * fx + outer.nrm[k * 3 + 1] * fy + outer.nrm[k * 3 + 2] * fz > 0.2);
    if (j < 0) continue;
    const nx = outer.nrm[j * 3];
    const ny = outer.nrm[j * 3 + 1];
    const nz = outer.nrm[j * 3 + 2];
    const s = (x - outer.pos[j * 3]) * nx + (y - outer.pos[j * 3 + 1]) * ny + (z - outer.pos[j * 3 + 2]) * nz;
    if (s <= -gap) continue;
    const m = Math.min(s + gap, maxMove);
    inner.pos[i * 3] = x - nx * m;
    inner.pos[i * 3 + 1] = y - ny * m;
    inner.pos[i * 3 + 2] = z - nz * m;
    moved++;
  }
  return moved;
}

export interface CloseFrontOptions {
  /** Where the V-neck ends, as a share of the garment's height from its hem (0–1). */
  vBottom: number;
  /** How far the V is open at the garment's top, as a share of the original opening (default 1). */
  vTop?: number;
  /** Bands the garment is cut into for its local width and depth. */
  bands?: number;
}

/**
 * Closes an open-fronted garment (a gilet worn open) so its two front panels meet on the centre
 * line, leaving a V-neck above `vBottom`. Works in rest space with the body facing +Z: each front
 * point is moved round the torso's ellipse (its own height band's half-width and front depth), so
 * the panels stretch towards the middle while the sides and the back stay where they are.
 * Returns how many points moved.
 */
export function closeFront(pos: Float32Array, opts: CloseFrontOptions): number {
  const n = pos.length / 3;
  if (n === 0) return 0;
  const bands = opts.bands ?? 16;
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, pos[i * 3]);
    maxX = Math.max(maxX, pos[i * 3]);
    minY = Math.min(minY, pos[i * 3 + 1]);
    maxY = Math.max(maxY, pos[i * 3 + 1]);
    minZ = Math.min(minZ, pos[i * 3 + 2]);
    maxZ = Math.max(maxZ, pos[i * 3 + 2]);
  }
  const height = Math.max(maxY - minY, 1e-6);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  // Half-width and front depth per band, read between band centres so neighbours move alike.
  const halfW = new Float32Array(bands);
  const depth = new Float32Array(bands);
  const band = (y: number) => Math.min(bands - 1, Math.max(0, Math.floor(((y - minY) / height) * bands)));
  for (let i = 0; i < n; i++) {
    const b = band(pos[i * 3 + 1]);
    halfW[b] = Math.max(halfW[b], Math.abs(pos[i * 3] - cx));
    depth[b] = Math.max(depth[b], pos[i * 3 + 2] - cz);
  }
  for (let b = 0; b < bands; b++) {
    // Empty bands borrow from the nearest filled one.
    if (halfW[b] > 0 && depth[b] > 0) continue;
    for (let d = 1; d < bands; d++) {
      const k = [b - d, b + d].find((j) => j >= 0 && j < bands && halfW[j] > 0 && depth[j] > 0);
      if (k === undefined) continue;
      halfW[b] = halfW[k];
      depth[b] = depth[k];
      break;
    }
  }
  const sample = (arr: Float32Array, y: number) => {
    const t = ((y - minY) / height) * bands - 0.5;
    const b0 = Math.min(bands - 1, Math.max(0, Math.floor(t)));
    const b1 = Math.min(bands - 1, b0 + 1);
    const f = Math.min(1, Math.max(0, t - b0));
    return arr[b0] * (1 - f) + arr[b1] * f;
  };
  const angleOf = (i: number) => {
    const y = pos[i * 3 + 1];
    return Math.atan2((pos[i * 3] - cx) / Math.max(sample(halfW, y), 1e-6), (pos[i * 3 + 2] - cz) / Math.max(sample(depth, y), 1e-6));
  };
  // The opening per band: the smallest angle a front point has there (panels often flare at the hem).
  const side = Math.PI / 2;
  const openBand = new Float32Array(bands).fill(side);
  for (let i = 0; i < n; i++) {
    if (pos[i * 3 + 2] <= cz) continue;
    const b = band(pos[i * 3 + 1]);
    openBand[b] = Math.min(openBand[b], Math.abs(angleOf(i)));
  }
  const filled = [...openBand].map((o) => o > 1e-3 && o < side - 1e-3);
  if (!filled.some(Boolean)) return 0;
  for (let b = 0; b < bands; b++) {
    if (filled[b]) continue;
    for (let d = 1; d < bands; d++) {
      const k = [b - d, b + d].find((j) => j >= 0 && j < bands && filled[j]);
      if (k === undefined) continue;
      openBand[b] = openBand[k];
      break;
    }
  }
  let moved = 0;
  for (let i = 0; i < n; i++) {
    const z = pos[i * 3 + 2];
    if (z <= cz) continue;
    const y = pos[i * 3 + 1];
    const theta = angleOf(i);
    const a = Math.abs(theta);
    if (a >= side) continue;
    const h = (y - minY) / height;
    // Each point keeps its place relative to its own band's opening. (Reading it between bands, or
    // widening it to the neighbours' opening, tore holes into the chest of the farm worker's gilet.)
    const open = openBand[band(y)];
    if (open < 1e-3) continue;
    // Closed below the V; the V opens linearly to the full opening at the top.
    const target = h <= opts.vBottom ? 0 : (open * (opts.vTop ?? 1) * (h - opts.vBottom)) / Math.max(1 - opts.vBottom, 1e-6);
    const na = a <= open ? target * (a / open) : target + ((a - open) * (side - target)) / (side - open);
    if (Math.abs(na - a) < 1e-6) continue;
    const w = sample(halfW, y);
    const d = sample(depth, y);
    const u = (pos[i * 3] - cx) / w;
    const v = (z - cz) / d;
    const r = Math.hypot(u, v);
    const s = Math.sign(theta) || 1;
    pos[i * 3] = cx + Math.sin(na * s) * r * w;
    pos[i * 3 + 2] = cz + Math.cos(na * s) * r * d;
    moved++;
  }
  return moved;
}
