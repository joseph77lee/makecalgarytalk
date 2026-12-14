/**
 * Every house on the map, drawn per model key as one instanced mesh (a few draw calls however many
 * houses there are), with the resident's colour per instance. Close up: the detailed model; zoomed
 * out past LOD_DISTANCE: a simple block and roof per house (requirement.md §4.2 zoom levels).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { houseMaterial, loadHouse, lowModel } from './houseAssets';
import type { PreparedModel } from './modelPrep';

export interface HouseInstance {
  id: string;
  key: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  /** Roof colour (hex), or null for the model's own. */
  colour: string | null;
  /** Size (1 = full); a fading house shrinks into the ground. */
  scale?: number;
}

/** One house material for the map (one map on screen); its uniforms follow time and season. */
const SHARED = houseMaterial();

/** Camera distance beyond which houses switch to their simple stand-ins. */
export const LOD_DISTANCE = 150;

function KeyInstances({ geometry, items, material }: { geometry: THREE.BufferGeometry; items: HouseInstance[]; material: THREE.Material }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  // Per-instance roof colour (alpha 2 = paint it), built with the geometry.
  const geo = useMemo(() => {
    const g = geometry.clone();
    const arr = new Float32Array(items.length * 4);
    const c = new THREE.Color();
    items.forEach((h, i) => {
      if (!h.colour) return;
      c.set(h.colour);
      arr.set([c.r, c.g, c.b, 2], i * 4);
    });
    g.setAttribute('paintColor', new THREE.InstancedBufferAttribute(arr, 4));
    return g;
  }, [geometry, items]);
  useEffect(() => () => geo.dispose(), [geo]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    items.forEach((h, i) => mesh.setMatrixAt(i, m.compose(v.set(h.x, h.y, h.z), q.setFromAxisAngle(up, h.rotation), h.scale === undefined ? one : s.setScalar(h.scale))));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items, geo]);
  return <instancedMesh ref={ref} args={[geo, material, items.length]} castShadow receiveShadow />;
}

export function HouseInstances({ items, glow, snow }: { items: HouseInstance[]; glow: number; snow: number }) {
  const byKey = useMemo(() => {
    const out = new Map<string, HouseInstance[]>();
    for (const h of items) out.set(h.key, [...(out.get(h.key) ?? []), h]);
    return out;
  }, [items]);
  const [models, setModels] = useState<Record<string, PreparedModel>>({});
  useEffect(() => {
    let alive = true;
    for (const key of byKey.keys()) {
      if (models[key]) continue;
      void loadHouse(key).then((m) => alive && setModels((prev) => (prev[key] ? prev : { ...prev, [key]: m })));
    }
    return () => {
      alive = false;
    };
  }, [byKey, models]);
  const low = useMemo(() => {
    const out: Record<string, THREE.BufferGeometry> = {};
    for (const [k, m] of Object.entries(models)) out[k] = lowModel(m);
    return out;
  }, [models]);
  const material = SHARED.material;

  const near = useRef<THREE.Group>(null);
  const far = useRef<THREE.Group>(null);
  useFrame((state) => {
    SHARED.uniforms.uGlow.value = glow;
    SHARED.uniforms.uSnow.value = snow;
    const t = (state.controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    if (!t || !near.current || !far.current) return;
    const close = state.camera.position.distanceTo(t) < LOD_DISTANCE;
    near.current.visible = close;
    far.current.visible = !close;
  });
  return (
    <>
      <group ref={near}>
        {[...byKey].map(([key, list]) => (models[key] ? <KeyInstances key={key} geometry={models[key].geometry} items={list} material={material} /> : null))}
      </group>
      <group ref={far} visible={false}>
        {[...byKey].map(([key, list]) => (low[key] ? <KeyInstances key={key} geometry={low[key]} items={list} material={material} /> : null))}
      </group>
    </>
  );
}
