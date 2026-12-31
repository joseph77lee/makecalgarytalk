/**
 * The ground dressing (dressing.ts) drawn near where the camera looks, like the near trees: one
 * instanced mesh per model, filled with the pieces within NEAR_TREE_RADIUS of the controls' target
 * at house zoom, and empty when zoomed out. Tinted by season and snowed on in the GPU.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DRESSING_KINDS, type Dressing } from './dressing';
import { LOD_DISTANCE } from './houseInstances';
import { loadNature, makeTreeMaterial, type PreparedNature } from './natureAssets';
import { LEAVES, terrainHeight, type MapSeason } from './scene';
import { NEAR_TREE_RADIUS } from './treePick';

const PROP_MAT = makeTreeMaterial();
const REPICK_STEP = 4;

export function GroundDressing({ items, season, snow }: { items: Dressing[]; season: MapSeason; snow: number }) {
  const [models, setModels] = useState<(PreparedNature | null)[]>([]);
  useEffect(() => {
    let alive = true;
    void Promise.all(DRESSING_KINDS.map((k) => loadNature(k))).then((m) => alive && setModels(m));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    PROP_MAT.uniforms.uTint.value.set(LEAVES[season][0]);
    PROP_MAT.uniforms.uTintMix.value = season === 'autumn' ? 0.5 : 0.15;
    PROP_MAT.uniforms.uWinterCrown.value = 0;
    PROP_MAT.uniforms.uSnow.value = snow * 0.72;
  }, [season, snow]);

  const byKind = useMemo(() => DRESSING_KINDS.map((k) => items.filter((d) => d.kind === k)), [items]);
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const at = useRef<{ x: number; z: number; close: boolean } | null>(null);

  const fill = (x: number, z: number, close: boolean) => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const r2 = NEAR_TREE_RADIUS * NEAR_TREE_RADIUS;
    meshes.current.forEach((mesh, k) => {
      if (!mesh) return;
      let n = 0;
      // No wildflowers in winter.
      if (close && !(season === 'winter' && DRESSING_KINDS[k] === 'plant.wildflower'))
        for (const d of byKind[k]) {
          if ((d.x - x) ** 2 + (d.z - z) ** 2 > r2) continue;
          mesh.setMatrixAt(n++, m.compose(v.set(d.x, terrainHeight(d.x, d.z) - 0.02, d.z), q.setFromAxisAngle(up, d.rotation), s.setScalar(d.scale)));
        }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  };

  // New items or models: fill again at the last place.
  useLayoutEffect(() => {
    if (at.current) fill(at.current.x, at.current.z, at.current.close);
    // Nothing drawn until the first frame knows where the camera looks.
    else for (const mesh of meshes.current) if (mesh) mesh.count = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byKind, models, season]);

  useFrame((state) => {
    const t = (state.controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    if (!t) return;
    const close = state.camera.position.distanceTo(t) < LOD_DISTANCE;
    const a = at.current;
    if (a && a.close === close && (!close || Math.hypot(a.x - t.x, a.z - t.z) < REPICK_STEP)) return;
    at.current = { x: t.x, z: t.z, close };
    fill(t.x, t.z, close);
  });

  return (
    <group>
      {models.map((model, k) =>
        model && byKind[k].length > 0 ? (
          <instancedMesh
            key={DRESSING_KINDS[k]}
            ref={(el) => {
              meshes.current[k] = el;
            }}
            args={[model.geometry, PROP_MAT.material, byKind[k].length]}
          />
        ) : null,
      )}
    </group>
  );
}
