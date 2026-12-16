import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CITIZEN_BONES,
  CITIZEN_MORPHS,
  bodyDims,
  buildSimpleCitizen,
  gaitOf,
  poseSimpleCitizen,
  restJoints,
  setCitizenExpression,
  type CitizenAction,
  type CitizenBody,
} from './simpleCitizen';
import { FORT_JOB_CITIZENS, FORT_SUMMER_CITIZENS } from './simpleCitizenRoster';

const ROSTER = [...FORT_SUMMER_CITIZENS, ...FORT_JOB_CITIZENS];
const BODIES: CitizenBody[] = ['man', 'woman', 'elder_man', 'elder_woman', 'boy', 'girl'];
const ACTIONS: CitizenAction[] = ['idle', 'walk', 'run', 'sit', 'wave', 'lookUp'];

describe('bodyDims', () => {
  it('adds up to the body height, in real proportions (adults ~7.5 heads, children ~6)', () => {
    for (const body of BODIES) {
      const d = bodyDims(body);
      const sum = d.ankle + d.shin + d.thigh + d.torso + d.neck + d.head;
      expect(Math.abs(sum - d.height) / d.height, body).toBeLessThan(0.05);
      const heads = d.height / d.head;
      if (body === 'boy' || body === 'girl') expect(heads, body).toBeLessThan(6.5);
      else expect(heads, body).toBeGreaterThan(7);
    }
  });

  it('places the joints in order from the feet up', () => {
    const J = restJoints(bodyDims('man'));
    expect(J.LeftFoot.y).toBeLessThan(J.LeftLeg.y);
    expect(J.LeftLeg.y).toBeLessThan(J.LeftUpLeg.y);
    expect(J.Hips.y).toBeLessThan(J.Spine1.y);
    expect(J.Neck.y).toBeLessThan(J.Head.y);
    expect(J.LeftArm.x).toBeGreaterThan(0); // the person's left is +X
  });
});

describe('buildSimpleCitizen', () => {
  it('builds every roster citizen as one skinned mesh within a phone budget', () => {
    for (const spec of ROSTER) {
      const c = buildSimpleCitizen(spec);
      expect(c.mesh.isSkinnedMesh, spec.id).toBe(true);
      expect(c.triangles, spec.id).toBeLessThan(1500);
      expect(c.mesh.skeleton.bones.map((b) => b.name)).toEqual([...CITIZEN_BONES]);
      c.dispose();
    }
  });

  it('weights every vertex to real bones, summing to one', () => {
    for (const spec of ROSTER) {
      const g = buildSimpleCitizen(spec).mesh.geometry;
      const idx = g.attributes.skinIndex;
      const wts = g.attributes.skinWeight;
      for (let i = 0; i < idx.count; i++) {
        for (let k = 0; k < 4; k++) expect(idx.getComponent(i, k)).toBeLessThan(CITIZEN_BONES.length);
        const sum = wts.getX(i) + wts.getY(i) + wts.getZ(i) + wts.getW(i);
        expect(sum).toBeCloseTo(1, 5);
      }
    }
  });

  it('stands on the ground at about its body height (scaled so an adult man is 1.1 units)', () => {
    for (const spec of ROSTER) {
      const c = buildSimpleCitizen(spec);
      const box = new THREE.Box3().setFromBufferAttribute(c.mesh.geometry.attributes.position as THREE.BufferAttribute);
      expect(box.min.y, spec.id).toBeCloseTo(0, 2);
      // Hats and hair add a little on top.
      expect(box.max.y / c.dims.height, spec.id).toBeGreaterThan(0.98);
      expect(box.max.y / c.dims.height, spec.id).toBeLessThan(1.12);
      expect(c.scale * 1.75).toBeCloseTo(1.1, 6);
    }
  });

  it('has a face that can change expression (morphs move only face vertices)', () => {
    const c = buildSimpleCitizen(FORT_SUMMER_CITIZENS[0]);
    const morphs = c.mesh.geometry.morphAttributes.position ?? [];
    expect(morphs).toHaveLength(CITIZEN_MORPHS.length);
    const headY = restJoints(c.dims).Head.y;
    for (const m of morphs) {
      let moved = 0;
      for (let i = 0; i < m.count; i++) {
        if (m.getX(i) === 0 && m.getY(i) === 0 && m.getZ(i) === 0) continue;
        moved++;
        expect(c.mesh.geometry.attributes.position.getY(i)).toBeGreaterThan(headY);
      }
      expect(moved).toBeGreaterThan(0);
    }
    setCitizenExpression(c, 'happy', 0.5);
    expect(c.mesh.morphTargetInfluences).toEqual([1, 0, 0, 0, 0.5]);
    setCitizenExpression(c, 'neutral', 2);
    expect(c.mesh.morphTargetInfluences).toEqual([0, 0, 0, 0, 1]);
  });
});

describe('poseSimpleCitizen', () => {
  it('poses every action with finite rotations and never accumulates (same time, same pose)', () => {
    const c = buildSimpleCitizen(FORT_SUMMER_CITIZENS[0]);
    for (const action of ACTIONS) {
      poseSimpleCitizen(c, action, 1.3);
      const first = CITIZEN_BONES.map((n) => c.bones[n].quaternion.clone());
      for (const other of ACTIONS) poseSimpleCitizen(c, other, 0.7);
      poseSimpleCitizen(c, action, 1.3);
      CITIZEN_BONES.forEach((n, i) => {
        const q = c.bones[n].quaternion;
        expect(Number.isFinite(q.x + q.y + q.z + q.w), `${action} ${n}`).toBe(true);
        expect(q.angleTo(first[i]), `${action} ${n}`).toBeLessThan(1e-6);
      });
    }
  });

  it('sits with the hips at seat height and the thighs level', () => {
    const c = buildSimpleCitizen(FORT_SUMMER_CITIZENS[0]);
    poseSimpleCitizen(c, 'sit', 0);
    const seat = c.dims.ankle + c.dims.shin;
    expect(c.bones.Hips.position.y).toBeGreaterThan(seat);
    expect(c.bones.Hips.position.y).toBeLessThan(seat + c.dims.thighR * 1.5);
    c.mesh.updateMatrixWorld(true);
    const hip = c.bones.LeftUpLeg.getWorldPosition(new THREE.Vector3());
    const knee = c.bones.LeftLeg.getWorldPosition(new THREE.Vector3());
    expect(Math.abs(knee.y - hip.y)).toBeLessThan(0.01);
    expect(knee.z).toBeGreaterThan(hip.z);
  });

  it('swings the legs in opposition when walking, and runs faster than it walks', () => {
    const c = buildSimpleCitizen(FORT_SUMMER_CITIZENS[0]);
    poseSimpleCitizen(c, 'walk', 0.2);
    expect(Math.sign(c.bones.LeftUpLeg.rotation.x)).toBe(-Math.sign(c.bones.RightUpLeg.rotation.x));
    expect(Math.sign(c.bones.LeftArm.rotation.x)).toBe(-Math.sign(c.bones.LeftUpLeg.rotation.x));
    const walk = gaitOf(c.dims, 'walk');
    const run = gaitOf(c.dims, 'run');
    // An unhurried town walk; the pace is set by the stride so the feet do not slide.
    expect(walk.speed).toBeGreaterThan(0.7);
    expect(walk.speed).toBeLessThan(1.8);
    expect(run.speed).toBeGreaterThan(walk.speed * 1.5);
  });

  it('waves and shades the eyes with the left hand, which carries no tool', () => {
    const c = buildSimpleCitizen(FORT_JOB_CITIZENS[1]); // the farmer, spade in the right hand
    for (const action of ['wave', 'lookUp'] as const) {
      poseSimpleCitizen(c, action, 0.5);
      c.mesh.updateMatrixWorld(true);
      const hand = c.bones.LeftHand.getWorldPosition(new THREE.Vector3());
      const shoulder = c.bones.LeftArm.getWorldPosition(new THREE.Vector3());
      expect(hand.y, action).toBeGreaterThan(shoulder.y);
      expect(c.bones.RightArm.rotation.x, action).toBeCloseTo(0, 6);
    }
  });
});
