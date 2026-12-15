import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildFortAdultMan3D, poseFortAdultMan } from './fortAdultMan3D';

describe('buildFortAdultMan3D', () => {
  it('normalizes height to 1.10 scene units grounded on y=0 within mobile triangle budget', () => {
    const rig = buildFortAdultMan3D(1.1);
    poseFortAdultMan(rig, 'apose', 0);
    rig.root.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(rig.root);
    const size = box.getSize(new THREE.Vector3());

    expect(box.min.y).toBeGreaterThanOrEqual(-0.02);
    expect(box.min.y).toBeLessThanOrEqual(0.02);
    expect(size.y).toBeGreaterThan(1.04);
    expect(size.y).toBeLessThan(1.16);
    expect(rig.triangles).toBeGreaterThan(800);
    expect(rig.triangles).toBeLessThan(4000);

    rig.dispose();
  });

  it('sets symmetric 35-degree A-pose and articulates arms and legs smoothly during walk', () => {
    const rig = buildFortAdultMan3D();

    poseFortAdultMan(rig, 'apose', 0);
    expect(rig.armL.rotation.z).toBeCloseTo((35 * Math.PI) / 180, 4);
    expect(rig.armR.rotation.z).toBeCloseTo((-35 * Math.PI) / 180, 4);

    poseFortAdultMan(rig, 'walk', 0.35);
    expect(Math.abs(rig.legL.rotation.x)).toBeGreaterThan(0.1);
    expect(rig.legL.rotation.x * rig.legR.rotation.x).toBeLessThan(0);
    expect(rig.armL.rotation.x * rig.legL.rotation.x).toBeLessThan(0);

    rig.dispose();
  });
});
