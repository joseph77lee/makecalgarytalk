/**
 * The map's trees. Close to where the camera looks (`NEAR_TREE_RADIUS` round the controls' target,
 * at house zoom) each tree is a Polyfork tree of one of five kinds (showcase tab 1), tinted by
 * season and laden with snow in the GPU; everywhere else it is the light code-built tree (a cone,
 * or a trunk and a crown), so thousands of trees stay cheap on a phone. Which trees are near is
 * worked out again when the target moves a few units. A tapped tree shakes (§4a); in winter snow
 * falls off it (life layer).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { LOD_DISTANCE } from './houseInstances';
import { lifeLink } from './lifeLink';
import { loadNature, makeTreeMaterial, type PreparedNature } from './natureAssets';
import { LEAVES, terrainHeight, type MapSeason, type TreeSpot } from './scene';
import { crownRadius, NEAR_TREE_RADIUS, nearTrees, TREE_KINDS, treeHeight, treeKind } from './treePick';

/** How far the target moves before the near set is worked out again. */
const REPICK_STEP = 4;

/** One shader each for every Polyfork tree on the map (broadleaf foliage takes the season; conifers stay green). */
const BROAD_MAT = makeTreeMaterial();
const CONIFER_MAT = makeTreeMaterial();

/** Height of the far conifers' cone before scaling. */
const CONE_HEIGHT = 1.7;

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export function Trees({ season, snow, spots }: { season: MapSeason; snow: number; spots: TreeSpot[] }) {
  const broad = useMemo(() => spots.map((s, i) => (s.conifer ? -1 : i)).filter((i) => i >= 0), [spots]);
  const conifers = useMemo(() => spots.map((s, i) => (s.conifer ? i : -1)).filter((i) => i >= 0), [spots]);
  /** Per spot: its slot in the code-built meshes (broadleaf or conifer). */
  const slotOf = useMemo(() => {
    const out = new Int32Array(spots.length);
    broad.forEach((s, i) => (out[s] = i));
    conifers.forEach((s, i) => (out[s] = i));
    return out;
  }, [spots, broad, conifers]);
  const perKind = useMemo(() => TREE_KINDS.map((_, k) => spots.filter((t) => treeKind(t) === k).length), [spots]);

  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const cones = useRef<THREE.InstancedMesh>(null);
  const kinds = useRef<(THREE.InstancedMesh | null)[]>([]);

  // Polyfork trees and their two materials (broadleaf foliage takes the season; conifers stay green).
  const [models, setModels] = useState<(PreparedNature | null)[]>([]);
  useEffect(() => {
    let alive = true;
    void Promise.all(TREE_KINDS.map((k) => loadNature(k))).then((m) => alive && setModels(m));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const broadMat = BROAD_MAT;
    const coniferMat = CONIFER_MAT;
    const leaf = LEAVES[season][0];
    broadMat.uniforms.uTint.value.set(leaf);
    broadMat.uniforms.uTintMix.value = season === 'autumn' ? 0.85 : season === 'spring' ? 0.78 : season === 'summer' ? 0.72 : 0.35;
    broadMat.uniforms.uWinterCrown.value = season === 'winter' ? 0.72 + snow * 0.24 : 0;
    broadMat.uniforms.uSnow.value = snow * 0.72;
    coniferMat.uniforms.uTint.value.set('#2f5d3a');
    coniferMat.uniforms.uTintMix.value = 0.2;
    coniferMat.uniforms.uWinterCrown.value = 0;
    coniferMat.uniforms.uSnow.value = snow * 0.85;
  }, [season, snow]);

  // The code-built tree's matrices (trunk, crown or cone) for a spot.
  const m = useMemo(() => new THREE.Matrix4(), []);
  const codeMatrix = (t: TreeSpot, part: 'trunk' | 'crown' | 'cone', wobble = 0) => {
    const y = terrainHeight(t.x, t.z);
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    if (part === 'trunk') return m.compose(v.set(t.x, y + 0.75 * t.scale, t.z), q, s.setScalar(t.scale));
    if (part === 'crown') return m.compose(v.set(t.x, y + 2.4 * t.scale, t.z), q.setFromEuler(new THREE.Euler(wobble, t.shade * 6, wobble * 0.7)), s.set(1.05 * t.scale, 1.35 * t.scale, 1.05 * t.scale));
    // As tall and wide as the model it stands in for, so a conifer does not change size as the camera nears.
    const h = treeHeight(t);
    const r = crownRadius(t);
    return m.compose(v.set(t.x, y + h / 2, t.z), q.setFromEuler(new THREE.Euler(wobble, 0, wobble * 0.7)), s.set(r, h / CONE_HEIGHT, r));
  };
  const polyMatrix = (t: TreeSpot, wobble = 0) =>
    m.compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z), t.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(wobble, t.shade * 6, wobble * 0.7)), new THREE.Vector3().setScalar(t.scale));

  /** Which spots are Polyfork trees now, and each one's (kind, slot). */
  const near = useRef<{ set: Set<number>; slot: Map<number, [number, number]>; bySlot: number[][]; at: THREE.Vector2 | null; close: boolean }>({
    set: new Set(),
    slot: new Map(),
    bySlot: TREE_KINDS.map(() => []),
    at: null,
    close: false,
  });

  /** Draws every tree for the current near set. */
  const place = (nearSet: Set<number>) => {
    const ready = models.length === TREE_KINDS.length;
    broad.forEach((s, i) => {
      const hide = ready && nearSet.has(s) && models[treeKind(spots[s])];
      trunks.current?.setMatrixAt(i, hide ? HIDDEN : codeMatrix(spots[s], 'trunk'));
      crowns.current?.setMatrixAt(i, hide ? HIDDEN : codeMatrix(spots[s], 'crown'));
    });
    conifers.forEach((s, i) => {
      const hide = ready && nearSet.has(s) && models[treeKind(spots[s])];
      cones.current?.setMatrixAt(i, hide ? HIDDEN : codeMatrix(spots[s], 'cone'));
    });
    for (const r of [trunks, crowns, cones]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
    const n = near.current;
    n.slot.clear();
    n.bySlot = TREE_KINDS.map(() => []);
    if (ready)
      for (const s of nearSet) {
        const k = treeKind(spots[s]);
        if (!models[k]) continue;
        n.slot.set(s, [k, n.bySlot[k].length]);
        n.bySlot[k].push(s);
      }
    const c = new THREE.Color();
    kinds.current.forEach((mesh, k) => {
      if (!mesh) return;
      n.bySlot[k].forEach((s, j) => {
        mesh.setMatrixAt(j, polyMatrix(spots[s]));
        // A little light and dark between trees of one kind.
        mesh.setColorAt(j, c.setScalar(0.9 + spots[s].shade * 0.18));
      });
      mesh.count = n.bySlot[k].length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
    n.set = nearSet;
  };

  useLayoutEffect(() => {
    place(near.current.set);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots, broad, conifers, models]);

  useLayoutEffect(() => {
    const leaves = LEAVES[season];
    const white = new THREE.Color('#eef3f7');
    const c = new THREE.Color();
    broad.forEach((s, i) => {
      const t = spots[s];
      c.set(leaves[Math.floor(t.shade * leaves.length)]);
      // Winter: snow-laden crowns (requirement v2.6), whiter the more snow lies; a little of the
      // bark colour shows through so they never read as grey blobs or floating snowballs.
      if (season === 'winter') c.lerp(white, 0.72 + 0.2 * Math.min(1, Math.max(0, snow)) - t.shade * 0.06);
      crowns.current?.setColorAt(i, c);
    });
    conifers.forEach((s, i) => {
      c.set(['#2f5d3a', '#3a6b44', '#2a5233'][Math.floor(spots[s].shade * 3)]);
      c.lerp(white, 0.5 * snow);
      cones.current?.setColorAt(i, c);
    });
    for (const r of [crowns, cones]) if (r.current?.instanceColor) r.current.instanceColor.needsUpdate = true;
  }, [spots, broad, conifers, season, snow]);

  // A tapped tree shakes (§4a).
  const shake = useRef<{ spot: number; t: number } | null>(null);
  useFrame((state, dt) => {
    // The near set follows the camera's target (house zoom only; zoomed out every tree is light).
    const target = (state.controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    if (target && models.length === TREE_KINDS.length) {
      const close = state.camera.position.distanceTo(target) < LOD_DISTANCE;
      const n = near.current;
      const moved = !n.at || Math.hypot(n.at.x - target.x, n.at.y - target.z) > REPICK_STEP;
      if (close !== n.close || (close && moved)) {
        n.close = close;
        n.at = new THREE.Vector2(target.x, target.z);
        place(new Set(close ? nearTrees(spots, target.x, target.z, NEAR_TREE_RADIUS) : []));
      }
    }
    const s = shake.current;
    if (!s) return;
    s.t += Math.min(dt, 0.1);
    const t = spots[s.spot];
    if (!t) return;
    const done = s.t > 0.9;
    const wobble = done ? 0 : Math.sin(s.t * 28) * 0.12 * (1 - s.t / 0.9);
    const poly = near.current.slot.get(s.spot);
    if (poly) {
      const mesh = kinds.current[poly[0]];
      mesh?.setMatrixAt(poly[1], polyMatrix(t, wobble));
      if (mesh) mesh.instanceMatrix.needsUpdate = true;
    } else if (t.conifer) {
      cones.current?.setMatrixAt(slotOf[s.spot], codeMatrix(t, 'cone', wobble));
      if (cones.current) cones.current.instanceMatrix.needsUpdate = true;
    } else {
      crowns.current?.setMatrixAt(slotOf[s.spot], codeMatrix(t, 'crown', wobble));
      if (crowns.current) crowns.current.instanceMatrix.needsUpdate = true;
    }
    if (done) shake.current = null;
  });
  const tap = (spot: number | undefined) => {
    if (spot === undefined) return;
    const t = spots[spot];
    if (!t) return;
    shake.current = { spot, t: 0 };
    lifeLink.treeTapped(t.x, terrainHeight(t.x, t.z) + 0.62 * treeHeight(t), t.z, snow > 0.3);
  };
  const tapCode = (conifer: boolean) => (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    e.stopPropagation();
    tap((conifer ? conifers : broad)[e.instanceId]);
  };
  const tapPoly = (k: number) => (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    e.stopPropagation();
    tap(near.current.bySlot[k][e.instanceId]);
  };

  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, broad.length]} castShadow>
        <cylinderGeometry args={[0.11, 0.16, 1.5, 5]} />
        <meshStandardMaterial color="#6e5038" flatShading />
      </instancedMesh>
      {/* In winter broadleaf crowns are snow-covered (requirement v2.6 §19.7). */}
      <instancedMesh ref={crowns} args={[undefined, undefined, broad.length]} castShadow onClick={tapCode(false)}>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={cones} args={[undefined, undefined, conifers.length]} castShadow onClick={tapCode(true)}>
        <coneGeometry args={[1, CONE_HEIGHT, 7]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </instancedMesh>
      {models.map((model, k) =>
        model && perKind[k] > 0 ? (
          <instancedMesh
            key={TREE_KINDS[k]}
            ref={(el) => {
              kinds.current[k] = el;
            }}
            args={[model.geometry, k < 2 ? CONIFER_MAT.material : BROAD_MAT.material, perKind[k]]}
            castShadow
            onClick={tapPoly(k)}
          />
        ) : null,
      )}
    </group>
  );
}
