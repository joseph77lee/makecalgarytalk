import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  VOXEL_AGE_SCALE,
  VOXEL_BONES,
  VOXEL_HEAD_TOP,
  VOXEL_MORPHS,
  buildVoxelCitizen,
  poseVoxelCitizen,
  setVoxelExpression,
  voxelBoxes,
  voxelGait,
  type VoxelAction,
} from './voxelCitizen';
import { FORT_JOB_VOXELS, FORT_SUMMER_VOXELS } from './voxelCitizenRoster';

const ROSTER = [...FORT_SUMMER_VOXELS, ...FORT_JOB_VOXELS];
const ACTIONS: VoxelAction[] = ['idle', 'walk', 'run', 'sit', 'wave', 'lookUp'];

describe('buildVoxelCitizen', () => {
  it('builds every roster citizen as one skinned mesh, light enough for many on a phone', () => {
    for (const spec of ROSTER) {
      const c = buildVoxelCitizen(spec);
      expect(c.mesh.isSkinnedMesh, spec.id).toBe(true);
      expect(c.triangles, spec.id).toBeLessThan(900);
      expect(c.mesh.skeleton.bones.map((b) => b.name)).toEqual([...VOXEL_BONES]);
      c.dispose();
    }
  });

  it('stands on the ground; an adult is `height` tall to the top of the head, children and elders smaller', () => {
    for (const spec of ROSTER) {
      const c = buildVoxelCitizen(spec, 1);
      const box = new THREE.Box3().setFromBufferAttribute(c.mesh.geometry.attributes.position as THREE.BufferAttribute);
      expect(box.min.y, spec.id).toBeCloseTo(0, 6);
      expect(c.voxel * VOXEL_HEAD_TOP, spec.id).toBeCloseTo(VOXEL_AGE_SCALE[spec.age], 6);
    }
  });

  it('puts every box on a real bone with full weight', () => {
    const c = buildVoxelCitizen(FORT_JOB_VOXELS[0]);
    const idx = c.mesh.geometry.attributes.skinIndex;
    const wts = c.mesh.geometry.attributes.skinWeight;
    for (let i = 0; i < idx.count; i++) {
      expect(idx.getX(i)).toBeLessThan(VOXEL_BONES.length);
      expect(wts.getX(i)).toBe(1);
    }
  });

  it('has the face features expressions need, and the morphs move only them', () => {
    for (const spec of ROSTER) {
      const tags = new Set(voxelBoxes(spec).map((b) => b.tag).filter(Boolean));
      for (const t of ['eyeL', 'eyeR', 'browL', 'browR', 'mouthL', 'mouthC', 'mouthR']) expect(tags.has(t as never), `${spec.id} ${t}`).toBe(true);
    }
    const c = buildVoxelCitizen(FORT_SUMMER_VOXELS[1]);
    const morphs = c.mesh.geometry.morphAttributes.position ?? [];
    expect(morphs).toHaveLength(VOXEL_MORPHS.length);
    for (const m of morphs) {
      let moved = 0;
      for (let i = 0; i < m.count; i++) {
        if (m.getX(i) === 0 && m.getY(i) === 0) continue;
        moved++;
        // Only on the face (head height and in front).
        expect(c.mesh.geometry.attributes.position.getY(i)).toBeGreaterThan(6.6);
        expect(c.mesh.geometry.attributes.position.getZ(i)).toBeGreaterThan(1.1);
      }
      expect(moved).toBeGreaterThan(0);
    }
    setVoxelExpression(c, 'surprised', 0.25);
    expect(c.mesh.morphTargetInfluences).toEqual([0, 0, 1, 0, 0.25]);
  });

  it('draws the 1875 looks: the NWMP stripe and campaign hat, the skirt to the ankle, a tool in the right hand', () => {
    const nwmp = voxelBoxes(FORT_JOB_VOXELS[0]);
    expect(nwmp.some((b) => b.color === '#d8b23a')).toBe(true);
    expect(nwmp.some((b) => b.color === '#b89c72' && b.max[0] - b.min[0] > 4.5)).toBe(true); // the wide brim
    const woman = voxelBoxes(FORT_SUMMER_VOXELS[1]);
    expect(woman.some((b) => b.color === '#7f9c7c' && b.min[1] < 1)).toBe(true);
    const farmer = voxelBoxes(FORT_JOB_VOXELS[1]);
    const tool = farmer.filter((b) => b.color === '#8d9296');
    expect(tool.length).toBeGreaterThan(0);
    expect(tool.every((b) => b.bone === VOXEL_BONES.indexOf('RightArm'))).toBe(true);
  });
});

describe('poseVoxelCitizen', () => {
  it('poses every action with finite rotations and never accumulates', () => {
    const c = buildVoxelCitizen(FORT_SUMMER_VOXELS[0]);
    for (const action of ACTIONS) {
      poseVoxelCitizen(c, action, 1.3);
      const first = VOXEL_BONES.map((n) => c.bones[n].quaternion.clone());
      for (const other of ACTIONS) poseVoxelCitizen(c, other, 0.4);
      poseVoxelCitizen(c, action, 1.3);
      VOXEL_BONES.forEach((n, i) => {
        const q = c.bones[n].quaternion;
        expect(Number.isFinite(q.x + q.y + q.z + q.w), `${action} ${n}`).toBe(true);
        expect(q.angleTo(first[i]), `${action} ${n}`).toBeLessThan(1e-6);
      });
    }
  });

  it('walks with legs and arms in opposition (v1), and runs faster than it walks', () => {
    const c = buildVoxelCitizen(FORT_SUMMER_VOXELS[0]);
    poseVoxelCitizen(c, 'walk', 0.2);
    expect(Math.sign(c.bones.LeftUpLeg.rotation.x)).toBe(-Math.sign(c.bones.RightUpLeg.rotation.x));
    expect(Math.sign(c.bones.LeftArm.rotation.x)).toBe(-Math.sign(c.bones.LeftUpLeg.rotation.x));
    expect(voxelGait('run').speed).toBeGreaterThan(voxelGait('walk').speed * 1.5);
  });

  it('sits with level thighs and the shins down', () => {
    const c = buildVoxelCitizen(FORT_SUMMER_VOXELS[0]);
    poseVoxelCitizen(c, 'sit', 0);
    c.mesh.updateMatrixWorld(true);
    const hip = c.bones.LeftUpLeg.getWorldPosition(new THREE.Vector3());
    const knee = c.bones.LeftLeg.getWorldPosition(new THREE.Vector3());
    expect(Math.abs(knee.y - hip.y)).toBeLessThan(1e-6);
    expect(knee.z).toBeGreaterThan(hip.z);
  });

  it('waves and shades the eyes with the left hand (the right one holds the tool)', () => {
    const c = buildVoxelCitizen(FORT_JOB_VOXELS[1]);
    for (const action of ['wave', 'lookUp'] as const) {
      poseVoxelCitizen(c, action, 0.5);
      expect(Math.abs(c.bones.LeftArm.rotation.x) + Math.abs(c.bones.LeftArm.rotation.z), action).toBeGreaterThan(2);
      expect(c.bones.RightArm.rotation.x, action).toBe(0);
    }
  });
});
