import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PointGrid, applyBoneTransfer, boneTransfer, fitGarment, makeFitContext, mapBoneName, slimTorso, tuckInner, tuckUnder, type RestCloud, type RestRig } from './garmentFit';

/** Two bones: Hips at the origin, Spine `height` above it (both models stand along +Y). */
function rig(height: number, extra: Record<string, string> = {}): RestRig {
  const world = new Map<string, THREE.Matrix4>([
    ['Hips', new THREE.Matrix4()],
    ['Spine', new THREE.Matrix4().makeTranslation(0, height, 0)],
  ]);
  const parent = new Map<string, string | null>([
    ['Hips', null],
    ['Spine', 'Hips'],
  ]);
  for (const [bone, par] of Object.entries(extra)) {
    world.set(bone, world.get(par)!.clone());
    parent.set(bone, par);
  }
  const children = new Map<string, string[]>([['Hips', ['Spine']]]);
  return { world, parent, children };
}

/** A vertical cylinder of `radius` from y = 0 to `height`, all weight on bone 0, normals outward. */
function cylinder(radius: number, height: number, rings = 12, around = 24): RestCloud {
  const n = rings * around;
  const c: RestCloud = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), idx: new Uint16Array(n * 4), wts: new Float32Array(n * 4) };
  for (let r = 0; r < rings; r++)
    for (let a = 0; a < around; a++) {
      const i = r * around + a;
      const t = (a / around) * Math.PI * 2;
      c.pos.set([Math.cos(t) * radius, (r / (rings - 1)) * height, Math.sin(t) * radius], i * 3);
      c.nrm.set([Math.cos(t), 0, Math.sin(t)], i * 3);
      c.wts[i * 4] = 1;
    }
  return c;
}

const radial = (c: { pos: Float32Array }, i: number) => Math.hypot(c.pos[i * 3], c.pos[i * 3 + 2]);

describe('PointGrid', () => {
  it('finds the true nearest point and respects the search radius and filter', () => {
    const pts = new Float32Array([0, 0, 0, 0.1, 0, 0, 0.5, 0.5, 0.5]);
    const g = new PointGrid(pts, 0.03);
    expect(g.nearest(0.07, 0, 0, 1)).toBe(1);
    expect(g.nearest(0.04, 0, 0, 1)).toBe(0);
    expect(g.nearest(0.9, 0.9, 0.9, 0.1)).toBe(-1);
    expect(g.nearest(0.01, 0, 0, 1, (i) => i !== 0)).toBe(1);
  });
});

describe('bone mapping and transfer', () => {
  it('maps unknown donor bones to their nearest ancestor the target has', () => {
    const donor = rig(1, { Face_Jaw: 'Spine' });
    expect(mapBoneName('Face_Jaw', donor, rig(1))).toBe('Spine');
    expect(mapBoneName('Spine', donor, rig(1))).toBe('Spine');
  });

  it('stretches along the bone to the target length, and only between its ends', () => {
    const t = boneTransfer('Hips', rig(1), rig(1.2));
    const p = applyBoneTransfer(t, new THREE.Vector3(0.1, 0.5, 0), new THREE.Vector3());
    expect(p.y).toBeCloseTo(0.6, 5);
    expect(p.x).toBeCloseTo(0.1, 5);
    // 0.3 past the bone's end stays 0.3 past the (moved) end: 1.2 + 0.3, not 1.3 × 1.2.
    expect(applyBoneTransfer(t, new THREE.Vector3(0, 1.3, 0), new THREE.Vector3()).y).toBeCloseTo(1.5, 5);
    // Below the bone's head nothing stretches.
    expect(applyBoneTransfer(t, new THREE.Vector3(0, -0.1, 0), new THREE.Vector3()).y).toBeCloseTo(-0.1, 5);
  });
});

describe('fitGarment', () => {
  const bones = ['Hips', 'Spine'];

  it('keeps the donor gap on a wider body and never sinks into it', () => {
    const donorBody = cylinder(0.1, 1);
    const targetBody = cylinder(0.13, 1);
    const shirt = cylinder(0.11, 1, 8, 18);
    const ctx = makeFitContext(rig(1), bones, donorBody, rig(1), bones, targetBody);
    const out = fitGarment(ctx, shirt, { gap: 0.004, collision: [targetBody] });
    for (let i = 0; i < out.pos.length / 3; i++) {
      expect(radial(out, i)).toBeGreaterThan(0.13 + 0.0035);
      expect(radial(out, i)).toBeLessThan(0.15);
    }
  });

  it('follows a slimmer body too (no floating shell)', () => {
    const ctx = makeFitContext(rig(1), bones, cylinder(0.13, 1), rig(1), bones, cylinder(0.1, 1));
    const out = fitGarment(ctx, cylinder(0.14, 1, 8, 18), { gap: 0.004, collision: [cylinder(0.1, 1)] });
    for (let i = 0; i < out.pos.length / 3; i++) expect(radial(out, i)).toBeLessThan(0.125);
  });

  it('ignores skin that is missing on the target (no pull towards a far surface)', () => {
    // Target has skin only below y = 0.5; a donor "hat" ring at the top must stay where the bones put it.
    const target = cylinder(0.1, 0.5);
    const ctx = makeFitContext(rig(1), bones, cylinder(0.1, 1), rig(1), bones, target);
    const hat = cylinder(0.11, 0.0001, 1, 12);
    for (let i = 0; i < 12; i++) hat.pos[i * 3 + 1] = 1;
    const out = fitGarment(ctx, hat, { gap: 0.004, collision: [target] });
    for (let i = 0; i < 12; i++) {
      expect(out.pos[i * 3 + 1]).toBeCloseTo(1, 3);
      expect(radial(out, i)).toBeCloseTo(0.11, 3);
    }
  });

  it('is not pushed by the inner faces of a shell layer (hair, garments)', () => {
    const body = cylinder(0.1, 1);
    // A shell: outer faces at 0.12 facing out, inner faces at 0.118 facing in.
    const outerFace = cylinder(0.12, 1);
    const innerFace = cylinder(0.118, 1);
    for (let i = 0; i < innerFace.nrm.length; i++) innerFace.nrm[i] *= -1;
    const shell: RestCloud = {
      pos: new Float32Array([...outerFace.pos, ...innerFace.pos]),
      nrm: new Float32Array([...outerFace.nrm, ...innerFace.nrm]),
      idx: new Uint16Array([...outerFace.idx, ...innerFace.idx]),
      wts: new Float32Array([...outerFace.wts, ...innerFace.wts]),
    };
    const ctx = makeFitContext(rig(1), bones, body, rig(1), bones, body);
    // Nearest to the inner face: a naive push would drive it inwards, into the shell.
    const out = fitGarment(ctx, cylinder(0.1185, 1, 6, 12), { gap: 0.003, collision: [body, shell] });
    for (let i = 0; i < out.pos.length / 3; i++) {
      expect(radial(out, i)).toBeGreaterThan(0.1225);
      expect(radial(out, i)).toBeLessThan(0.13);
    }
  });

  it('moves split seam vertices (same position) identically, so garments cannot crack', () => {
    const shirt = cylinder(0.11, 1, 6, 12);
    // Duplicate vertex 5 as a seam twin.
    const twin: RestCloud = {
      pos: new Float32Array([...shirt.pos, ...shirt.pos.slice(15, 18)]),
      nrm: new Float32Array([...shirt.nrm, 0, 1, 0]),
      idx: new Uint16Array([...shirt.idx, ...shirt.idx.slice(20, 24)]),
      wts: new Float32Array([...shirt.wts, ...shirt.wts.slice(20, 24)]),
    };
    const ctx = makeFitContext(rig(1), bones, cylinder(0.1, 1), rig(1.1), bones, cylinder(0.13, 1.1));
    const out = fitGarment(ctx, twin, { gap: 0.004, collision: [cylinder(0.13, 1.1)] });
    const last = out.pos.length / 3 - 1;
    expect([...out.pos.slice(last * 3)]).toEqual([...out.pos.slice(15, 18)]);
  });

  it('stays outside earlier layers as well as the body', () => {
    const target = cylinder(0.12, 1);
    const ctx = makeFitContext(rig(1), bones, cylinder(0.1, 1), rig(1), bones, target);
    const inner = fitGarment(ctx, cylinder(0.115, 1), { gap: 0.004, collision: [target] });
    const innerCloud: RestCloud = { pos: inner.pos, nrm: cylinder(0.115, 1).nrm, idx: inner.idx, wts: inner.wts };
    // A thin outer layer that on the donor sat *inside* the inner one.
    const outer = fitGarment(ctx, cylinder(0.105, 1), { gap: 0.003, collision: [target, innerCloud] });
    const innerMax = Math.max(...Array.from({ length: inner.pos.length / 3 }, (_, i) => radial(inner, i)));
    for (let i = 0; i < outer.pos.length / 3; i++) expect(radial(outer, i)).toBeGreaterThan(innerMax - 0.002);
  });

  it('gives tight vertices the body weights and loose ones the donor weights', () => {
    const donorRig = rig(1);
    const targetBody = cylinder(0.1, 1);
    // Body weighted fully to Spine (index 1); garment fully to Hips (index 0).
    for (let i = 0; i < targetBody.idx.length; i += 4) targetBody.idx[i] = 1;
    const ctx = makeFitContext(donorRig, bones, cylinder(0.1, 1), rig(1), bones, targetBody);
    const tight = fitGarment(ctx, cylinder(0.105, 1, 4, 8), { gap: 0.004, collision: [targetBody] });
    expect(tight.idx[0]).toBe(1);
    const loose = fitGarment(ctx, cylinder(0.2, 1, 4, 8), { gap: 0.004, collision: [targetBody] });
    expect(loose.idx[0]).toBe(0);
    expect(loose.wts[0]).toBeCloseTo(1, 5);
  });
});

describe('tuckUnder', () => {
  /** A dome of `radius` (upper half sphere) around the origin, normals outward. */
  function dome(radius: number, steps = 10): RestCloud {
    const pts: number[] = [];
    const nrm: number[] = [];
    for (let a = 0; a <= steps; a++)
      for (let b = 0; b < steps * 2; b++) {
        const theta = (a / steps) * (Math.PI / 2);
        const phi = (b / (steps * 2)) * Math.PI * 2;
        const d = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
        pts.push(d[0] * radius, d[1] * radius, d[2] * radius);
        nrm.push(...d);
      }
    const n = pts.length / 3;
    return { pos: new Float32Array(pts), nrm: new Float32Array(nrm), idx: new Uint16Array(n * 4), wts: new Float32Array(n * 4).fill(0.25) };
  }

  it('pulls hair that sticks out of a hat in under it, and ignores the hat lining', () => {
    const hat = dome(0.1);
    // A lining just inside, facing in: must not push hair outwards.
    const lining = dome(0.095);
    for (let i = 0; i < lining.nrm.length; i++) lining.nrm[i] *= -1;
    const both: RestCloud = {
      pos: new Float32Array([...hat.pos, ...lining.pos]),
      nrm: new Float32Array([...hat.nrm, ...lining.nrm]),
      idx: new Uint16Array([...hat.idx, ...lining.idx]),
      wts: new Float32Array([...hat.wts, ...lining.wts]),
    };
    const hair = { pos: new Float32Array([0, 0.11, 0, 0.0, 0.094, 0, 0.3, 0.3, 0.3]) };
    tuckUnder(hair, [both], new THREE.Vector3(), 0.003);
    expect(hair.pos[1]).toBeLessThan(0.1 - 0.0025); // poking out → tucked under
    expect(hair.pos[4]).toBeCloseTo(0.094, 5); // already under → stays
    expect(hair.pos[6]).toBeCloseTo(0.3, 5); // out of the hat's reach → untouched
  });
});

describe('tuckUnder on a low-poly hat', () => {
  it('still covers the crown when the hat has no vertex straight above (toque crown 18° away)', () => {
    const pts: number[] = [];
    const nrm: number[] = [];
    for (let a = 1; a <= 5; a++)
      for (let b = 0; b < 12; b++) {
        const theta = (a / 5) * (Math.PI / 2);
        const phi = (b / 12) * Math.PI * 2;
        const d = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
        pts.push(d[0] * 0.1, d[1] * 0.1, d[2] * 0.1);
        nrm.push(...d);
      }
    const n = pts.length / 3;
    const hat: RestCloud = { pos: new Float32Array(pts), nrm: new Float32Array(nrm), idx: new Uint16Array(n * 4), wts: new Float32Array(n * 4) };
    const hair = { pos: new Float32Array([0, 0.105, 0]) };
    tuckUnder(hair, [hat], new THREE.Vector3(), 0.005);
    expect(hair.pos[1]).toBeLessThanOrEqual(0.0951);
  });
});

describe('tuckInner', () => {
  it('pulls an inner layer in under an outer one, moving split twins together and at most maxMove', () => {
    const outer = cylinder(0.12, 1);
    const inner = cylinder(0.121, 1, 4, 8); // pokes out by 1 mm
    const far = cylinder(0.2, 1, 2, 4); // outside the reach: untouched
    const both = {
      pos: new Float32Array([...inner.pos, ...inner.pos.slice(0, 3), ...far.pos]),
      nrm: new Float32Array([...inner.nrm, ...inner.nrm.slice(0, 3), ...far.nrm]),
    };
    tuckInner(both, outer, 0.003);
    const n = inner.pos.length / 3;
    for (let i = 0; i < n; i++) expect(radial(both, i)).toBeLessThan(0.1175);
    expect([...both.pos.slice(n * 3, n * 3 + 3)]).toEqual([...both.pos.slice(0, 3)]);
    expect(radial(both, n + 1)).toBeCloseTo(0.2, 5);
  });
});

describe('slimTorso', () => {
  // A torso ring every 5 cm from the waist (0) to above the shoulders (0.5), 0.2 wide and 0.15 deep.
  function torso() {
    const pts: number[] = [];
    for (let y = 0; y <= 0.5001; y += 0.05)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        pts.push(Math.sin(a) * 0.2, y, Math.cos(a) * 0.15);
      }
    return new Float32Array(pts);
  }
  const heights = { waistY: 0, chestY: 0.3, shoulderY: 0.4 };
  const opts = { depth: 0.6, width: 0.8, rise: 0.5 };
  const extent = (pos: Float32Array, y: number, axis: 0 | 2) => {
    let m = 0;
    for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i + 1] - y) < 1e-4) m = Math.max(m, Math.abs(pos[i + axis]));
    return m;
  };

  it('takes in the chest fully and fades out towards the waist', () => {
    const pos = torso();
    const n = pos.length / 3;
    slimTorso(pos, new Float32Array(n).fill(1), new Float32Array(n), heights, opts);
    expect(extent(pos, 0.3, 2)).toBeCloseTo(0.15 * 0.6, 3);
    expect(extent(pos, 0.3, 0)).toBeCloseTo(0.2 * 0.8, 3);
    expect(extent(pos, 0, 2)).toBeCloseTo(0.15, 5);
    const mid = extent(pos, 0.15, 2);
    expect(mid).toBeGreaterThan(0.15 * 0.6);
    expect(mid).toBeLessThan(0.15);
  });

  it('leaves points not weighted to the torso (sleeves, skirt) where they are', () => {
    const pos = torso();
    const before = pos.slice();
    const n = pos.length / 3;
    expect(slimTorso(pos, new Float32Array(n), new Float32Array(n), heights, opts)).toBe(0);
    expect(pos).toEqual(before);
  });

  it('presses the collar down towards the shoulder line on the front only, not at the back', () => {
    const pos = torso();
    const before = pos.slice();
    const n = pos.length / 3;
    slimTorso(pos, new Float32Array(n).fill(1), new Float32Array(n).fill(1), heights, opts);
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(before[i + 1] - 0.5) > 1e-6) continue;
      if (before[i + 2] > 0.01) expect(pos[i + 1]).toBeCloseTo(0.4 + 0.1 * 0.5, 4); // front: pressed
      if (before[i + 2] < -0.149) expect(pos[i + 1]).toBeCloseTo(0.5, 6); // back: as it was
    }
  });

  it('does not pull the back of the collar in (it sank into the neck), but keeps the front taken in', () => {
    const pos = torso();
    const before = pos.slice();
    const n = pos.length / 3;
    slimTorso(pos, new Float32Array(n).fill(1), new Float32Array(n), heights, opts);
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(before[i + 1] - 0.5) > 1e-6) continue;
      if (before[i + 2] < -0.149) expect(pos[i + 2]).toBeCloseTo(before[i + 2], 6);
      if (before[i + 2] > 0.149) expect(pos[i + 2]).toBeLessThan(before[i + 2] * 0.9);
    }
  });
});
