/**
 * Development only (`?showcase=1`): interactive Before / After visual showcase & performance
 * bench for candidate 3D models (Nature, Landmarks, Community Buildings, Houses & Eras, Life &
 * Vehicles). Lets the operator review Polyfork picks, custom landmarks, shaders, lighting, and
 * mobile optimization metrics in one place before promoting anything to the live map.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { MapControls } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { DayPhase } from '../common';
import { BuildingModel } from './buildings';
// Existing main-app Fort Era NPC models kept as-is + 3 targeted improvements under review:
//   - RCMP (`candidate.rcmp_serge`: station-attendant-base tailored red serge + brown campaign hat)
//   - Woman (`candidate.woman_frontier`: mrs-claus-base recoloured 1875 long dress, apron & wool shawl)
//   - Boy (`candidate.boy_wool` & `candidate.boy_overalls`: short boy hair from person.man)
const EXISTING_KEEP = [
  'person.man',
  'person.farmer',
  'person.settler',
  'person.woman',
  'person.elder',
  'person.elder.f',
  'person.child.f',
] as const;

interface RawCandidateAsset {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
}

const candidateCache = new Map<string, Promise<RawCandidateAsset | null>>();
function loadCandidateRaw(url: string): Promise<RawCandidateAsset | null> {
  let p = candidateCache.get(url);
  if (!p) {
    p = gltfLoader
      .loadAsync(url)
      .then((g) => ({ scene: g.scene, clips: g.animations }))
      .catch(() => null);
    candidateCache.set(url, p);
  }
  return p;
}

/** Extracts a skinned head garment (e.g. short hair from `person.man`) into the `Head` bone's local space. */
function extractHeadPart(raw: RawCandidateAsset, partName: string): { geo: THREE.BufferGeometry; box: THREE.Box3 } | null {
  const clone = cloneSkinned(raw.scene) as THREE.Group;
  clone.updateMatrixWorld(true);
  let headBone: THREE.Object3D | null = null;
  let partMesh: THREE.SkinnedMesh | null = null;
  clone.traverse((o) => {
    if (/^head$/i.test(o.name)) headBone = o;
    if ((o as THREE.Mesh).isMesh && o.name === partName) partMesh = o as THREE.SkinnedMesh;
  });
  if (!headBone || !partMesh) return null;
  const hb = headBone as THREE.Object3D;
  const pm = partMesh as THREE.SkinnedMesh;
  if (pm.isSkinnedMesh) pm.skeleton.update();

  const src = pm.geometry;
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const outPos = new Float32Array(pos.count * 3);
  const tmp = new THREE.Vector3();
  const box = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) {
    tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (pm.isSkinnedMesh) pm.applyBoneTransform(i, tmp);
    tmp.applyMatrix4(pm.matrixWorld);
    hb.worldToLocal(tmp);
    outPos[i * 3] = tmp.x;
    outPos[i * 3 + 1] = tmp.y;
    outPos[i * 3 + 2] = tmp.z;
    box.expandByPoint(tmp);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (src.index) geo.setIndex(src.index.clone());
  geo.computeVertexNormals();
  return { geo, box };
}

function buildCandidateActor(
  raw: RawCandidateAsset,
  height: number,
  recolor: Record<string, string>,
  hide: string[],
  attachHead?: { part: { geo: THREE.BufferGeometry; box: THREE.Box3 }; colour: string; mode: 'hair' | 'hat' } | null,
): { root: THREE.Group; mixer: THREE.AnimationMixer | null; triangles: number } {
  const inner = cloneSkinned(raw.scene) as THREE.Group;
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const s = height / Math.max(size.y, 1e-4);
  const centre = box.getCenter(new THREE.Vector3());
  inner.position.set(-centre.x, -box.min.y, -centre.z);

  const root = new THREE.Group();
  const scaled = new THREE.Group();
  scaled.scale.setScalar(s);
  scaled.add(inner);
  root.add(scaled);

  let headBone: THREE.Object3D | null = null;
  let bodyMesh: THREE.SkinnedMesh | null = null;
  let tris = 0;

  inner.traverse((o) => {
    if (/^head$/i.test(o.name)) headBone = o;
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (hide.includes(m.name)) {
      m.visible = false;
      return;
    }
    if (m.name === 'body') bodyMesh = m as THREE.SkinnedMesh;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    m.castShadow = true;
    m.frustumCulled = false;

    const tint = recolor[m.name];
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const next = mats.map((mat) => {
      const c = (mat as THREE.MeshStandardMaterial).clone();
      c.flatShading = true;
      c.roughness = 0.88;
      if (tint) {
        c.vertexColors = false;
        c.color.set(tint);
        c.needsUpdate = true;
      }
      return c;
    });
    m.material = Array.isArray(m.material) ? next : next[0];
  });

  // Fit donor short boy hair (from person.man) cleanly onto the boy's Head bone
  if (attachHead && headBone && bodyMesh) {
    const hb = headBone as THREE.Object3D;
    const bm = bodyMesh as THREE.SkinnedMesh;
    root.updateMatrixWorld(true);
    if (bm.isSkinnedMesh) bm.skeleton.update();
    const pos = bm.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const headBox = new THREE.Box3();
    if (pos) {
      const tmp = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
        if (bm.isSkinnedMesh) bm.applyBoneTransform(i, tmp);
        tmp.applyMatrix4(bm.matrixWorld);
        hb.worldToLocal(tmp);
        if (tmp.y >= 0.0) headBox.expandByPoint(tmp);
      }
    }
    const hairMat = new THREE.MeshStandardMaterial({ color: attachHead.colour, flatShading: true, roughness: 0.92 });
    const hairMesh = new THREE.Mesh(attachHead.part.geo, hairMat);
    hairMesh.castShadow = true;
    if (attachHead.mode === 'hat') {
      // Same 22-bone -base Head space: slight downward nudge seats the wide-brim campaign hat snugly on the brow
      hairMesh.position.set(0, -0.022, 0);
    } else if (attachHead.mode === 'hair' && !headBox.isEmpty()) {
      const bSize = attachHead.part.box.getSize(new THREE.Vector3());
      const bCentre = attachHead.part.box.getCenter(new THREE.Vector3());
      const hSize = headBox.getSize(new THREE.Vector3());
      const hCentre = headBox.getCenter(new THREE.Vector3());
      const sx = (hSize.x * 1.06) / Math.max(bSize.x, 1e-4);
      const sz = (hSize.z * 1.06) / Math.max(bSize.z, 1e-4);
      const sy = (sx + sz) * 0.5;
      hairMesh.scale.set(sx, sy, sz);
      hairMesh.position.set(
        hCentre.x - bCentre.x * sx,
        headBox.max.y + hSize.y * 0.06 - attachHead.part.box.max.y * sy,
        hCentre.z - bCentre.z * sz - hSize.z * 0.04,
      );
    }
    hb.add(hairMesh);
  }

  const mixer = raw.clips.length ? new THREE.AnimationMixer(inner) : null;
  const idle = raw.clips.find((c) => /idle/i.test(c.name)) ?? raw.clips[0];
  if (mixer && idle) mixer.clipAction(idle).play();

  return { root, mixer, triangles: Math.round(tris) };
}
import { houseKey, houseMaterial } from './houseAssets';
import { HouseInstances, type HouseInstance } from './houseInstances';
import { loadLifeModel, makeActor, posePerson, seatAt, type LifeModel } from './lifeModels';
import { FortModel, NoticeBoardModel } from './models';
import { prepareModel } from './modelPrep';
import { drivePose, idlePose } from './personPose';
import { newPersonProps, placeProps } from './personProps';
import { StationModel } from './railway';
import { groundColours, LEAVES, type MapSeason } from './scene';
import showcaseManifest from './showcaseModels.json';
import { BridgeModelV2, FarTreeStandIn, FortModelV2, StationModelV2 } from './upgradedLandmarks';

type TabId = 'nature' | 'landmarks' | 'buildings' | 'houses' | 'life';

interface ShowcaseSpec {
  polyfork: string;
  width?: number;
  height?: number;
  rotate?: number;
  simplify?: number;
}

const SHOWCASE_SPECS = showcaseManifest.models as Record<string, ShowcaseSpec>;

const LIGHT: Record<DayPhase, { sun: number; sunColour: string; hemi: number; dir: [number, number, number]; glow: number; bg: string }> = {
  day: { sun: 2.7, sunColour: '#fff1dc', hemi: 1.15, dir: [0.45, 1, 0.55], glow: 0, bg: '#cfe6f7' },
  sunset: { sun: 2.0, sunColour: '#ffac64', hemi: 0.85, dir: [-1, 0.35, 0.25], glow: 0.9, bg: '#c8927c' },
  night: { sun: 0.9, sunColour: '#9fb8ff', hemi: 0.72, dir: [0.35, 0.9, -0.4], glow: 1.9, bg: '#13203d' },
};

const TABS: { id: TabId; label: string; cam: [number, number, number]; target: [number, number, number] }[] = [
  { id: 'nature', label: '1. Nature & Ground', cam: [0, 12, 22], target: [0, 1.2, 0] },
  { id: 'landmarks', label: '2. Landmarks', cam: [0, 18, 30], target: [0, 1.5, 0] },
  { id: 'buildings', label: '3. Buildings', cam: [0, 14, 28], target: [0, 1.2, 0] },
  { id: 'houses', label: '4. Houses & Eras', cam: [0, 17, 32], target: [0, 1.0, 0.8] },
  { id: 'life', label: '5. Life & Vehicles', cam: [0, 7, 16], target: [0, 0.9, 0] },
];

interface PreparedShowcase {
  geometry: THREE.BufferGeometry;
  size: { w: number; d: number; h: number };
  triangles: number;
}

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const showcaseCache = new Map<string, Promise<PreparedShowcase | null>>();

function floatAttr(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, itemSize: number): THREE.BufferAttribute {
  const out = new Float32Array(a.count * itemSize);
  for (let i = 0; i < a.count; i++) {
    out[i * itemSize] = a.getX(i);
    if (itemSize > 1) out[i * itemSize + 1] = a.getY(i);
    if (itemSize > 2) out[i * itemSize + 2] = a.getZ(i);
  }
  return new THREE.BufferAttribute(out, itemSize);
}

/** Prepares a Polyfork tree or prop into a single flat-shaded mesh with a foliage mask for GPU season/snow tinting. */
function prepareNatureGeometry(root: THREE.Object3D, spec: ShowcaseSpec): PreparedShowcase {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', floatAttr(g.attributes.position, 3));
    out.applyMatrix4(mesh.matrixWorld);
    const colour = g.attributes.color;
    if (colour) {
      out.setAttribute('color', floatAttr(colour, 3));
    } else {
      const c = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const base = c?.color ?? new THREE.Color('#778866');
      const arr = new Float32Array(out.attributes.position.count * 3);
      for (let i = 0; i < arr.length; i += 3) arr.set([base.r, base.g, base.b], i);
      out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    parts.push(out);
  });
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  if (!merged) throw new Error('showcase: empty geometry');
  if (spec.rotate) merged.rotateY((spec.rotate * Math.PI) / 180);

  merged.computeBoundingBox();
  const box = merged.boundingBox!;
  const span = box.getSize(new THREE.Vector3());
  const s = spec.height ? spec.height / Math.max(span.y, 1e-4) : (spec.width ?? 2) / Math.max(span.x, span.z, 1e-4);
  const centre = box.getCenter(new THREE.Vector3());
  merged.translate(-centre.x, -box.min.y, -centre.z);
  merged.scale(s, s, s);
  merged.computeVertexNormals();

  // Detect foliage faces (greenish or high crown faces) vs bark/wood faces so one GPU shader drives all seasons.
  const pos = merged.attributes.position;
  const col = merged.attributes.color;
  const foliage = new Float32Array(pos.count);
  const size = { w: span.x * s, d: span.z * s, h: span.y * s };
  for (let f = 0; f < pos.count; f += 3) {
    const cy = (pos.getY(f) + pos.getY(f + 1) + pos.getY(f + 2)) / 3;
    const r = col.getX(f);
    const g = col.getY(f);
    const b = col.getZ(f);
    const greenish = g > r * 1.04 && g > b * 1.05;
    const warmCrown = cy > size.h * 0.42 && (g > 0.25 || r > 0.35) && !(r > 0.7 && g > 0.7 && b > 0.7);
    if (greenish || warmCrown) foliage.fill(1, f, f + 3);
  }
  merged.setAttribute('foliage', new THREE.BufferAttribute(foliage, 1));
  return { geometry: merged, size, triangles: Math.round(pos.count / 3) };
}

function loadShowcase(key: string, mode: 'nature' | 'building'): Promise<PreparedShowcase | null> {
  const cacheKey = `${mode}:${key}`;
  let p = showcaseCache.get(cacheKey);
  if (!p) {
    const spec = SHOWCASE_SPECS[key];
    p = spec
      ? gltfLoader
          .loadAsync(`${import.meta.env.BASE_URL}models/showcase/${key}.glb`)
          .then((gltf) => {
            if (mode === 'nature') return prepareNatureGeometry(gltf.scene, spec);
            const prep = prepareModel(gltf.scene, spec.width ?? 3, spec.rotate ?? 0);
            return { geometry: prep.geometry, size: prep.size, triangles: Math.round(prep.geometry.attributes.position.count / 3) };
          })
          .catch(() => null)
      : Promise.resolve(null);
    showcaseCache.set(cacheKey, p);
  }
  return p;
}

/** Shared GPU shader for all Polyfork trees & foliage: season tint + winter snow-laden crowns, zero per-frame JS. */
function makeTreeMaterial() {
  const uniforms = {
    uTint: { value: new THREE.Color('#5a9844') },
    uTintMix: { value: 0 },
    uSnow: { value: 0 },
    uWinterCrown: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = uniforms.uTint;
    shader.uniforms.uTintMix = uniforms.uTintMix;
    shader.uniforms.uSnow = uniforms.uSnow;
    shader.uniforms.uWinterCrown = uniforms.uWinterCrown;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float foliage;\nvarying float vFoliage;\nvarying float vUp;')
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n#ifdef USE_INSTANCING\nvUp = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;\n#else\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;\n#endif\nvFoliage = foliage;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTint;\nuniform float uTintMix;\nuniform float uSnow;\nuniform float uWinterCrown;\nvarying float vFoliage;\nvarying float vUp;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nif (vFoliage > 0.5) {\n  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n  vec3 seasonal = uTint * (0.65 + lum * 0.9);\n  diffuseColor.rgb = mix(diffuseColor.rgb, seasonal, uTintMix);\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), uWinterCrown * (0.62 + 0.3 * max(0.0, vUp)));\n}\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), uSnow * smoothstep(0.22, 0.68, vUp));',
      );
  };
  return { material, uniforms };
}

const SHARED_BUILDING_MAT = houseMaterial();
const SHARED_BROADLEAF_MAT = makeTreeMaterial();
const SHARED_CONIFER_MAT = makeTreeMaterial();
const SHARED_PROP_MAT = makeTreeMaterial();

/** Renders a single showcase Polyfork model with building or tree material and reports its triangle count. */
function ShowcaseMesh({
  assetKey,
  mode,
  position,
  rotation = 0,
  material,
  onStats,
}: {
  assetKey: string;
  mode: 'nature' | 'building';
  position: [number, number, number];
  rotation?: number;
  material: THREE.Material;
  onStats?: (key: string, tris: number) => void;
}) {
  const [item, setItem] = useState<PreparedShowcase | null>(null);
  useEffect(() => {
    let alive = true;
    void loadShowcase(assetKey, mode).then((m) => {
      if (!alive || !m) return;
      setItem(m);
      onStats?.(assetKey, m.triangles);
    });
    return () => {
      alive = false;
    };
  }, [assetKey, mode, onStats]);
  if (!item) return null;
  return <mesh geometry={item.geometry} material={material} position={position} rotation={[0, rotation, 0]} castShadow receiveShadow />;
}

/** Tab 1: Nature & Ground — Current code trees vs Polyfork simplified trees, ground props, Far LOD & smoother terrain. */
function NatureTab({
  season,
  snow,
  farLod,
  onStats,
}: {
  season: MapSeason;
  snow: number;
  farLod: boolean;
  onStats: (k: string, tris: number) => void;
}) {
  useEffect(() => {
    const leafHex = LEAVES[season][0];
    SHARED_BROADLEAF_MAT.uniforms.uTint.value.set(leafHex);
    SHARED_BROADLEAF_MAT.uniforms.uTintMix.value = season === 'autumn' ? 0.85 : season === 'spring' ? 0.78 : season === 'summer' ? 0.72 : 0.35;
    SHARED_BROADLEAF_MAT.uniforms.uWinterCrown.value = season === 'winter' ? 0.72 + snow * 0.24 : 0;
    SHARED_BROADLEAF_MAT.uniforms.uSnow.value = snow * 0.72;

    SHARED_CONIFER_MAT.uniforms.uTint.value.set('#2f5d3a');
    SHARED_CONIFER_MAT.uniforms.uTintMix.value = 0.2;
    SHARED_CONIFER_MAT.uniforms.uWinterCrown.value = 0;
    SHARED_CONIFER_MAT.uniforms.uSnow.value = snow * 0.85;

    SHARED_PROP_MAT.uniforms.uTint.value.set(leafHex);
    SHARED_PROP_MAT.uniforms.uTintMix.value = season === 'autumn' ? 0.5 : 0.15;
    SHARED_PROP_MAT.uniforms.uWinterCrown.value = 0;
    SHARED_PROP_MAT.uniforms.uSnow.value = snow * 0.72;
  }, [season, snow]);

  const leafCol = useMemo(() => {
    const c = new THREE.Color(LEAVES[season][0]);
    if (season === 'winter') c.lerp(new THREE.Color('#eef3f7'), 0.75 + snow * 0.2);
    return c.getStyle();
  }, [season, snow]);
  const coniferCol = useMemo(() => new THREE.Color('#2f5d3a').lerp(new THREE.Color('#eef3f7'), snow * 0.5).getStyle(), [snow]);

  // Compare old high-jitter checkerboard ground (left) vs subtle noise ground (right).
  const [oldGround, newGround] = useMemo(() => {
    const makePatch = (jitterAmp: number) => {
      const g = new THREE.PlaneGeometry(14, 7, 14, 7).toNonIndexed();
      g.rotateX(-Math.PI / 2);
      const base = groundColours(season, snow)[0];
      const count = g.attributes.position.count;
      const cols = new Float32Array(count * 3);
      const c = new THREE.Color();
      for (let f = 0; f < count; f += 3) {
        const h = Math.abs(Math.sin(f * 12.9898) * 43758.5453) % 1;
        c.copy(base).multiplyScalar(1 + (h - 0.5) * jitterAmp);
        for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (f + k) * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      g.computeVertexNormals();
      return g;
    };
    return [makePatch(0.14), makePatch(0.035)];
  }, [season, snow]);

  const treeRow: { key: string; x: number; conifer: boolean }[] = [
    { key: 'tree.tall_pine', x: -8.5, conifer: true },
    { key: 'tree.young_pine', x: -4.5, conifer: true },
    { key: 'tree.maple', x: -0.5, conifer: false },
    { key: 'tree.oak', x: 3.8, conifer: false },
    { key: 'tree.birch', x: 8.0, conifer: false },
  ];

  return (
    <group>
      {/* Back row (z = -6): BEFORE — current code-built icosahedron & single-cone trees + checkerboard turf */}
      <mesh geometry={oldGround} position={[0, 0.02, -6]} receiveShadow>
        <meshStandardMaterial vertexColors flatShading roughness={1} />
      </mesh>
      {[-6.5, -2.5, 1.5, 5.5].map((x, i) =>
        i < 2 ? (
          <mesh key={x} position={[x, 1.7, -6]} castShadow>
            <coneGeometry args={[1.1, 3.4, 7]} />
            <meshStandardMaterial color={coniferCol} flatShading roughness={0.9} />
          </mesh>
        ) : (
          <group key={x} position={[x, 0, -6]}>
            <mesh position={[0, 0.75, 0]} castShadow>
              <cylinderGeometry args={[0.11, 0.16, 1.5, 5]} />
              <meshStandardMaterial color="#6e5038" flatShading />
            </mesh>
            <mesh position={[0, 2.4, 0]} scale={[1.05, 1.35, 1.05]} castShadow>
              <icosahedronGeometry args={[1, 0]} />
              <meshStandardMaterial color={leafCol} flatShading roughness={0.9} />
            </mesh>
          </group>
        ),
      )}

      {/* Front row (z = +2): AFTER — Polyfork trees (Near) or 36-tri multi-tier Stand-ins (Far LOD) + subtle turf */}
      <mesh geometry={newGround} position={[0, 0.02, 2.5]} receiveShadow>
        <meshStandardMaterial vertexColors flatShading roughness={1} />
      </mesh>
      {treeRow.map((t) =>
        farLod ? (
          <group key={t.key} position={[t.x, 0, 2]}>
            <FarTreeStandIn conifer={t.conifer} color={t.conifer ? '#2f5d3a' : LEAVES[season][0]} snow={snow} scale={1.15} />
          </group>
        ) : (
          <ShowcaseMesh
            key={t.key}
            assetKey={t.key}
            mode="nature"
            position={[t.x, 0, 2]}
            material={t.conifer ? SHARED_CONIFER_MAT.material : SHARED_BROADLEAF_MAT.material}
            onStats={onStats}
          />
        ),
      )}

      {/* Foreground ground-dressing props (z = +5.6) */}
      <ShowcaseMesh assetKey="rock.large" mode="nature" position={[-6.5, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="rock.medium" mode="nature" position={[-3.8, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="rock.small" mode="nature" position={[-1.8, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="plant.grass" mode="nature" position={[0.6, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="plant.wildflower" mode="nature" position={[2.6, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="prop.firewood" mode="nature" position={[5.0, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="prop.barrel" mode="nature" position={[7.0, 0, 5.6]} material={SHARED_PROP_MAT.material} onStats={onStats} />
    </group>
  );
}

/** Tab 2: Landmarks — Fort Calgary V1 vs V2, Station V1 vs Custom V2 vs Polyfork, Notice Board, Bridge. */
function LandmarksTab({ snow, glow, onStats }: { snow: number; glow: number; onStats: (k: string, tris: number) => void }) {
  return (
    <group>
      {/* Back row: BEFORE (current FortModel, StationModel, NoticeBoardModel, flat plank bridge) */}
      <group position={[-8.5, -1.15, -7.5]}>
        <FortModel snow={snow} glow={glow} />
      </group>
      <group position={[3.2, 0, -7.5]}>
        <StationModel glow={glow} />
      </group>
      <group position={[9.2, 0, -7.5]}>
        <NoticeBoardModel />
      </group>
      {/* Current flat plank road bridge */}
      <mesh position={[13.5, 0.14, -7.5]} castShadow receiveShadow>
        <boxGeometry args={[1.6, 0.14, 5.2]} />
        <meshStandardMaterial color="#7d5e3b" flatShading roughness={0.9} />
      </mesh>

      {/* Front row: AFTER (FortModelV2, Station Option A custom V2, Station Option B Polyfork, Polyfork Notice Board, Bridge V2) */}
      <group position={[-8.5, 0, 4.5]}>
        <FortModelV2 snow={snow} glow={glow} />
      </group>
      <group position={[1.2, 0, 4.5]}>
        <StationModelV2 snow={snow} glow={glow} />
      </group>
      <ShowcaseMesh
        assetKey="landmark.station"
        mode="building"
        position={[8.8, 0, 4.5]}
        rotation={Math.PI / 2}
        material={SHARED_BUILDING_MAT.material}
        onStats={onStats}
      />
      <ShowcaseMesh
        assetKey="prop.notice_board"
        mode="building"
        position={[13.6, 0, 4.5]}
        material={SHARED_BUILDING_MAT.material}
        onStats={onStats}
      />
      <group position={[17.2, 0, 4.5]}>
        <BridgeModelV2 snow={snow} />
      </group>
      {/* Accent props in front (lantern uses height scaling via nature mode) */}
      <ShowcaseMesh assetKey="prop.campfire" mode="building" position={[-2.2, 0, 10.2]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="prop.lantern_post" mode="nature" position={[-0.2, 0, 10.2]} material={SHARED_PROP_MAT.material} onStats={onStats} />
    </group>
  );
}

/** Tab 3: Community Buildings — Current plain boxes vs Polyfork community buildings sharing houseMaterial. */
function BuildingsTab({ snow, glow, onStats }: { snow: number; glow: number; onStats: (k: string, tris: number) => void }) {
  const pairs: { oldKey: string; newKey: string; x: number }[] = [
    { oldKey: 'well', newKey: 'building.well', x: -14.5 },
    { oldKey: 'blacksmith', newKey: 'building.blacksmith', x: -10.5 },
    { oldKey: 'stable', newKey: 'building.stable', x: -6.0 },
    { oldKey: 'stable', newKey: 'building.livery_stable', x: -1.2 },
    { oldKey: 'schoolhouse', newKey: 'building.schoolhouse', x: 3.6 },
    { oldKey: 'ferry_landing', newKey: 'building.ferry_landing', x: 8.0 },
    { oldKey: 'lookout', newKey: 'building.lookout', x: 11.8 },
    { oldKey: 'bakery', newKey: 'building.bakery', x: 15.2 },
  ];
  return (
    <group>
      {pairs.map((p, i) => (
        <group key={`${p.newKey}-${i}`}>
          {/* Back row: BEFORE code-built box */}
          <group position={[p.x, 0, -5.5]}>
            <BuildingModel buildingKey={p.oldKey} glow={glow} snow={snow} />
          </group>
          {/* Front row: AFTER Polyfork model with shared snow + glow shader */}
          <ShowcaseMesh
            assetKey={p.newKey}
            mode="building"
            position={[p.x, 0, 3.2]}
            material={SHARED_BUILDING_MAT.material}
            onStats={onStats}
          />
        </group>
      ))}
    </group>
  );
}

/**
 * Tab 4: Houses & Eras — Lv1 → Lv8 ordered progression (requirement.md §9).
 * Back row (behind red line) = Current single-model Lv1–Lv8.
 * Middle row (z = 1.6) = Recommended Variant A (Lv1–Lv8, with Fort vs Railway era style on Lv3).
 * Front row (z = 6.6) = Deterministic 50% Variant B aligned directly under Lv4 & Lv5 (exact same lot width).
 */
function HousesTab({
  snow,
  glow,
  paint,
  era,
  onStats,
}: {
  snow: number;
  glow: number;
  paint: boolean;
  era: 'fort' | 'railway';
  onStats: (k: string, tris: number) => void;
}) {
  const colX = (lv: number) => (lv - 4.5) * 4.5;

  const currentItems = useMemo<HouseInstance[]>(
    () =>
      Array.from({ length: 8 }, (_, i) => ({
        id: `cur-${era}-${i + 1}`,
        key: houseKey('fort', i + 1),
        x: colX(i + 1),
        y: 0,
        z: -5.4,
        rotation: 0,
        colour: paint && i >= 2 ? '#b5322a' : null,
      })),
    [paint, era],
  );

  const recommendedA = useMemo<HouseInstance[]>(
    () =>
      [1, 2, 3, 5].map((lv) => ({
        id: `recA-${era}-${lv}`,
        key: houseKey(era, lv),
        x: colX(lv),
        y: 0,
        z: 1.6,
        rotation: 0,
        colour: paint && lv >= 3 ? '#3c6e91' : null,
      })),
    [paint, era],
  );

  const lv7Alt = useMemo<HouseInstance[]>(
    () => [
      {
        id: `recB-lv7-${era}`,
        key: houseKey(era, 7),
        x: colX(7),
        y: 0,
        z: 6.6,
        rotation: 0,
        colour: paint ? '#3c6e91' : null,
      },
    ],
    [paint, era],
  );

  return (
    <group>
      {/* Back row: CURRENT Fort Era Lv1 -> Lv8 (single model per level) */}
      <HouseInstances items={currentItems} glow={glow} snow={snow} />

      {/* Middle row (z = 1.6): Strictly ascending aspirational Lv1 -> Lv8 primary progression */}
      <HouseInstances items={recommendedA} glow={glow} snow={snow} />
      <ShowcaseMesh assetKey="house.candidate.crossing_cottage" mode="building" position={[colX(4), 0, 1.6]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="house.candidate.twostory" mode="building" position={[colX(6), 0, 1.6]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="house.candidate.chalet" mode="building" position={[colX(7), 0, 1.6]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="house.candidate.victorian_house" mode="building" position={[colX(8), 0, 1.6]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />

      {/* Front row (z = 6.6): Deterministic 50% Variant B aligned under Lv5-Lv7 (Lv1-Lv4 & Lv8 are single iconic milestones) */}
      {[5, 6, 7].map((lv) => (
        <mesh key={lv} position={[colX(lv), 0.012, 4.1]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[3.6, 8.6]} />
          <meshBasicMaterial color="#d8b97a" transparent opacity={0.3} />
        </mesh>
      ))}
      <ShowcaseMesh assetKey="house.candidate.gabled" mode="building" position={[colX(5), 0, 6.6]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />
      <ShowcaseMesh assetKey="house.candidate.tavern" mode="building" position={[colX(6), 0, 6.6]} material={SHARED_BUILDING_MAT.material} onStats={onStats} />
      <HouseInstances items={lv7Alt} glow={glow} snow={snow} />
    </group>
  );
}

/** Animated NPC & Vehicle comparison row for Tab 5. */
function LifeTab({
  snow,
  winterHat,
  onStats,
}: {
  snow: number;
  winterHat: boolean;
  onStats: (k: string, tris: number) => void;
}) {
  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  const [candRaw, setCandRaw] = useState<Record<string, RawCandidateAsset | null>>({});
  const worldRef = useRef<THREE.Group>(null);

  useEffect(() => {
    let alive = true;
    const keys = [...EXISTING_KEEP, 'animal.bird', 'train.loco', 'train.tender', 'animal.drafthorse', 'cart.fort'];
    for (const k of keys) void loadLifeModel(k).then((m) => alive && setModels((p) => ({ ...p, [k]: m })));
    const base = import.meta.env.BASE_URL;
    const cands: [string, string][] = [
      ['candidate.rcmp_serge', `${base}models/showcase/candidate.rcmp_serge.glb`],
      ['candidate.woman_frontier', `${base}models/showcase/candidate.woman_frontier.glb`],
      ['candidate.boy_wool', `${base}models/showcase/candidate.boy_wool.glb`],
      ['candidate.boy_overalls', `${base}models/showcase/candidate.boy_overalls.glb`],
      ['donor.man', `${base}models/person.man.glb`],
      ['donor.settler', `${base}models/person.settler.glb`],
    ];
    for (const [k, url] of cands) {
      void loadCandidateRaw(url).then((r) => alive && setCandRaw((p) => ({ ...p, [k]: r })));
    }
    return () => {
      alive = false;
    };
  }, []);

  // Build actors once models arrive
  const actors = useMemo(() => {
    const man = models['person.man'];
    const bird = models['animal.bird'];
    const loco = models['train.loco'];
    const tender = models['train.tender'];
    const horse = models['animal.drafthorse'];
    const wagon = models['cart.fort'];

    type Slot =
      | { kind: 'existing'; key: string; actor: ReturnType<typeof makeActor>; props: ReturnType<typeof newPersonProps>; triangles: number }
      | { kind: 'cand'; key: string; root: THREE.Group; mixer: THREE.AnimationMixer | null; triangles: number };

    const makeExisting = (key: string): Slot | null => {
      const m = models[key];
      if (!m) return null;
      let tris = 0;
      m.scene.traverse((o) => {
        const g = (o as THREE.Mesh).geometry;
        if ((o as THREE.Mesh).isMesh && g) tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      });
      return { kind: 'existing', key, actor: makeActor(m), props: newPersonProps(), triangles: Math.round(tris) };
    };

    const shortHair = candRaw['donor.man'] ? extractHeadPart(candRaw['donor.man']!, 'garment-hair') : null;
    const campaignHat = candRaw['donor.settler'] ? extractHeadPart(candRaw['donor.settler']!, 'garment-hat') : null;

    // Clean 10-role lineup (+ 2nd boy option):
    // Man · Farmer · Cowboy · NEW RCMP (red serge jacket + campaign hat) · Older Woman · NEW Frontier Woman · Elder Man · Elder Woman · NEW Boy A (wool long-sleeve + short hair) · NEW Boy B (overalls + short hair) · Girl
    const slots: (Slot | null)[] = [
      makeExisting('person.man'),
      makeExisting('person.farmer'),
      makeExisting('person.settler'),
      candRaw['candidate.rcmp_serge']
        ? {
            kind: 'cand',
            key: 'candidate.rcmp_serge',
            ...buildCandidateActor(
              candRaw['candidate.rcmp_serge']!,
              1.12,
              {
                'garment-jacket': '#a3271f',
                'garment-shirt': '#1d2233',
                'garment-tie': '#1d2233',
                'garment-trousers': '#1d2233',
                'garment-gloves': '#4a2f1d',
                'garment-shoes': '#241a14',
                'garment-socks': '#1d2233',
              },
              ['garment-cap', 'attach-righthand-mesh'],
              campaignHat ? { part: campaignHat, colour: '#8a6a44', mode: 'hat' } : null,
            ),
          }
        : null,
      makeExisting('person.woman'),
      candRaw['candidate.woman_frontier']
        ? {
            kind: 'cand',
            key: 'candidate.woman_frontier',
            ...buildCandidateActor(
              candRaw['candidate.woman_frontier']!,
              1.06,
              {
                'garment-dress': winterHat ? '#423542' : '#4d607c',
                'garment-apron': '#ebe3d3',
                'garment-shawl': winterHat ? '#3b2e26' : '#6c5442',
                'garment-collar': '#f0e9db',
                'garment-hair': '#4a3222',
                'garment-shoes': '#33241b',
              },
              ['garment-glasses', 'attach-lefthand-mesh'],
            ),
          }
        : null,
      makeExisting('person.elder'),
      makeExisting('person.elder.f'),
      candRaw['candidate.boy_wool']
        ? {
            kind: 'cand',
            key: 'candidate.boy_wool',
            ...buildCandidateActor(
              candRaw['candidate.boy_wool']!,
              0.75,
              {
                'garment-hoodie': winterHat ? '#5a3a2a' : '#8a6a3a',
                'garment-leggings': '#3d3a36',
                'garment-shoes': '#4a3020',
                'garment-backpack': '#5a3a22',
              },
              ['garment-hair', 'garment-hair-ties'],
              shortHair ? { part: shortHair, colour: '#4a3020', mode: 'hair' } : null,
            ),
          }
        : null,
      candRaw['candidate.boy_overalls']
        ? {
            kind: 'cand',
            key: 'candidate.boy_overalls',
            ...buildCandidateActor(
              candRaw['candidate.boy_overalls']!,
              0.75,
              {
                'garment-overalls': winterHat ? '#3a332e' : '#424e5e',
                'garment-shirt': winterHat ? '#6b3b34' : '#e2d7c0',
                'garment-sneakers': '#4a3020',
                'garment-socks': '#3a3530',
              },
              ['garment-hair', 'garment-bobbles', 'attach-righthand-mesh'],
              shortHair ? { part: shortHair, colour: '#4a3020', mode: 'hair' } : null,
            ),
          }
        : null,
      makeExisting('person.child.f'),
    ];
    const lineup = slots.filter((s): s is Slot => !!s);

    const birdBefore = bird ? makeActor(bird) : null;
    const birdAfter = bird ? makeActor(bird) : null;
    if (birdAfter) birdAfter.root.scale.setScalar(0.64); // 0.30 -> 0.19

    const locoBefore = loco ? makeActor(loco) : null;
    const locoAfter = loco ? makeActor(loco) : null;
    const tenderAfter = tender ? makeActor(tender) : null;
    // Tint candidate locomotive to dark 1883 CPR iron/charcoal (preserving rim & brass readability)
    for (const a of [locoAfter, tenderAfter]) {
      a?.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const next = mats.map((mat) => {
          const c = (mat as THREE.MeshStandardMaterial).clone();
          c.color.multiply(new THREE.Color('#80848e'));
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? next : next[0];
      });
    }

    const horseBefore = horse ? makeActor(horse) : null;
    const wagonBefore = wagon ? makeActor(wagon) : null;
    const driverBefore = man ? makeActor(man) : null;

    const horseAfter = horse ? makeActor(horse) : null;
    const wagonAfter = wagon ? makeActor(wagon) : null;
    const driverAfter = man ? makeActor(man) : null;

    return { lineup, birdBefore, birdAfter, locoBefore, locoAfter, tenderAfter, horseBefore, wagonBefore, driverBefore, horseAfter, wagonAfter, driverAfter };
  }, [models, candRaw, winterHat]);

  useEffect(() => {
    const n = actors.lineup.length;
    actors.lineup.forEach((p, i) => {
      const root = p.kind === 'existing' ? p.actor.root : p.root;
      root.position.set(-6.3 + (i - (n - 1) / 2) * 0.86, 0, 2.2);
      onStats(p.key, p.triangles);
    });
  }, [actors.lineup, onStats]);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const w = worldRef.current;

    actors.lineup.forEach((n, i) => {
      if (n.kind === 'cand') {
        n.mixer?.update(dt);
        return;
      }
      const isOfficer = n.key === 'person.officer';
      n.actor.play('Idle');
      n.actor.update(dt);
      posePerson(n.actor, idlePose(t, i));
      const useBeanie = winterHat && !isOfficer;
      n.actor.dress(winterHat && !isOfficer ? '#5a3a2a' : null, useBeanie && !!n.actor.model.person?.hasHat, 0);
      if (w) placeProps(n.actor, { heading: 0, scale: 1, tool: null, umbrella: false, lantern: false, beanie: useBeanie, hair: false, cap: false }, n.props, w);
    });

    // Crows
    if (actors.birdBefore) {
      actors.birdBefore.root.position.set(-1.5, 1.4, -2.5);
      actors.birdBefore.play('Fly');
      actors.birdBefore.update(dt);
    }
    if (actors.birdAfter) {
      actors.birdAfter.root.position.set(-1.5, 1.4, 2.2);
      actors.birdAfter.play('Fly');
      actors.birdAfter.update(dt);
    }

    // Locomotives
    if (actors.locoBefore) {
      actors.locoBefore.root.position.set(2.5, 0, -2.5);
      actors.locoBefore.root.rotation.set(0, Math.PI / 2, 0);
    }
    if (actors.locoAfter) {
      actors.locoAfter.root.position.set(3.2, 0, 2.2);
      actors.locoAfter.root.rotation.set(0, Math.PI / 2, 0);
    }
    if (actors.tenderAfter) {
      actors.tenderAfter.root.position.set(0.35, 0, 2.2);
      actors.tenderAfter.root.rotation.set(0, Math.PI / 2, 0);
    }

    // Horse + Wagon hitch alignment: Before (-1.55) vs After (-1.98 + reins)
    if (actors.horseBefore && actors.wagonBefore) {
      actors.horseBefore.root.position.set(8.2, 0, -2.5);
      actors.horseBefore.root.rotation.set(0, Math.PI / 2, 0);
      actors.horseBefore.play('Idle');
      actors.horseBefore.update(dt);
      actors.wagonBefore.root.position.set(8.2 - 1.55, 0, -2.5);
      actors.wagonBefore.root.rotation.set(0, Math.PI / 2, 0);
      if (actors.driverBefore) seatAt(actors.wagonBefore, actors.driverBefore, drivePose(t, 0.2), dt);
    }
    if (actors.horseAfter && actors.wagonAfter) {
      actors.horseAfter.root.position.set(8.5, 0, 2.2);
      actors.horseAfter.root.rotation.set(0, Math.PI / 2, 0);
      actors.horseAfter.play('Idle');
      actors.horseAfter.update(dt);
      actors.wagonAfter.root.position.set(8.5 - 1.98, 0, 2.2);
      actors.wagonAfter.root.rotation.set(0, Math.PI / 2, 0);
      if (actors.driverAfter) seatAt(actors.wagonAfter, actors.driverAfter, drivePose(t, 0.2), dt);
    }
  });

  // Subtle snow tint on ground reference marker
  const markerCol = snow > 0.5 ? '#c6d1dc' : '#809b57';

  return (
    <group>
      <group ref={worldRef} />
      {actors.lineup.map((p) => (
        <primitive key={`${p.key}-${winterHat}`} object={p.kind === 'existing' ? p.actor.root : p.root} />
      ))}
      {actors.birdBefore && <primitive object={actors.birdBefore.root} />}
      {actors.birdAfter && <primitive object={actors.birdAfter.root} />}
      {actors.locoBefore && <primitive object={actors.locoBefore.root} />}
      {actors.locoAfter && <primitive object={actors.locoAfter.root} />}
      {actors.tenderAfter && <primitive object={actors.tenderAfter.root} />}
      {actors.horseBefore && <primitive object={actors.horseBefore.root} />}
      {actors.wagonBefore && <primitive object={actors.wagonBefore.root} />}
      {actors.driverBefore && <primitive object={actors.driverBefore.root} />}
      {actors.horseAfter && <primitive object={actors.horseAfter.root} />}
      {actors.wagonAfter && <primitive object={actors.wagonAfter.root} />}
      {actors.driverAfter && <primitive object={actors.driverAfter.root} />}
      {/* Simple 3D leather reins connecting the After wagon driver's hands to the draft horse collar */}
      {[-0.14, 0.14].map((zOff) => (
        <mesh key={zOff} position={[7.72, 0.72, 2.2 + zOff]} rotation={[0, 0, 0.06]}>
          <boxGeometry args={[1.45, 0.022, 0.022]} />
          <meshStandardMaterial color="#3d2718" flatShading />
        </mesh>
      ))}
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[22, 0.14]} />
        <meshBasicMaterial color={markerCol} />
      </mesh>
    </group>
  );
}

interface PerfSnapshot {
  fps: number;
  calls: number;
  triangles: number;
  geometries: number;
}

/** Measures real FPS, draw calls, triangles & geometries inside Canvas without triggering per-frame React renders. */
function PerfMonitor({ onSample }: { onSample: (p: PerfSnapshot) => void }) {
  const { gl } = useThree();
  const acc = useRef({ frames: 0, elapsed: 0 });
  useFrame((_, dt) => {
    acc.current.frames += 1;
    acc.current.elapsed += dt;
    if (acc.current.elapsed >= 0.5) {
      const fps = Math.round(acc.current.frames / acc.current.elapsed);
      onSample({
        fps,
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        geometries: gl.info.memory.geometries,
      });
      acc.current.frames = 0;
      acc.current.elapsed = 0;
    }
  });
  return null;
}

/** Syncs shared houseMaterial uniforms + resets camera cleanly when switching tabs. */
function SceneRig({
  tab,
  faceCloseUp,
  glow,
  snow,
}: {
  tab: TabId;
  faceCloseUp: boolean;
  glow: number;
  snow: number;
}) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const spec = TABS.find((t) => t.id === tab);
    if (!spec) return;
    if (tab === 'life' && faceCloseUp) {
      camera.position.set(-6.3, 1.62, 11.4);
      const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
      if (c?.target) {
        c.target.set(-6.3, 0.72, 2.2);
        c.update?.();
      }
      return;
    }
    camera.position.set(...spec.cam);
    const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
    if (c?.target) {
      c.target.set(...spec.target);
      c.update?.();
    }
  }, [tab, faceCloseUp, camera, controls]);
  useFrame(() => {
    SHARED_BUILDING_MAT.uniforms.uGlow.value = glow;
    SHARED_BUILDING_MAT.uniforms.uSnow.value = snow;
  });
  return null;
}

export function VisualShowcase() {
  const [tab, setTab] = useState<TabId>('nature');
  const [season, setSeason] = useState<MapSeason>('summer');
  const [phase, setPhase] = useState<DayPhase>('day');
  const [snow, setSnow] = useState(0);
  const [paint, setPaint] = useState(false);
  const [houseEra, setHouseEra] = useState<'fort' | 'railway'>('fort');
  const [farLod, setFarLod] = useState(false);
  const [winterHat, setWinterHat] = useState(true);
  const [faceCloseUp, setFaceCloseUp] = useState(false);
  const [perf, setPerf] = useState<PerfSnapshot>({ fps: 0, calls: 0, triangles: 0, geometries: 0 });
  const [modelTris, setModelTris] = useState<Record<string, number>>({});

  const light = LIGHT[phase];
  const groundHex = useMemo(() => groundColours(season, snow)[0].getStyle(), [season, snow]);

  useEffect(() => {
    document.body.style.background = light.bg;
  }, [light.bg]);

  const recordStats = useMemo(
    () => (k: string, tris: number) =>
      setModelTris((prev) => (prev[k] === tris ? prev : { ...prev, [k]: tris })),
    [],
  );

  const avgTreeTris = useMemo(() => {
    const vals = ['tree.tall_pine', 'tree.young_pine', 'tree.maple', 'tree.oak', 'tree.birch']
      .map((k) => modelTris[k])
      .filter((v): v is number => typeof v === 'number');
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 200;
  }, [modelTris]);

  // Projected full-map tree budget (700 settlement + 2,400 city trees)
  const naiveMapTreeTris = Math.round((3100 * avgTreeTris) / 1000);
  const optimizedMapTreeTris = Math.round((700 * avgTreeTris + 2400 * 36) / 1000);

  return (
    <div className="fixed inset-0 select-none">
      <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 12, 22], fov: 42 }}>
        <color attach="background" args={[light.bg]} />
        <hemisphereLight args={['#bfe0ff', '#6d5a42', light.hemi]} />
        <directionalLight
          position={[light.dir[0] * 45, light.dir[1] * 45, light.dir[2] * 45]}
          color={light.sunColour}
          intensity={light.sun}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-26}
          shadow-camera-right={26}
          shadow-camera-top={26}
          shadow-camera-bottom={-26}
        />

        {/* Studio ground plane */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[120, 80]} />
          <meshStandardMaterial color={groundHex} flatShading roughness={1} />
        </mesh>

        {/* Subtle Back=Before / Front=After divider line */}
        <mesh position={[0, 0.015, -1.2]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[42, 0.16]} />
          <meshBasicMaterial color="#c23b2c" transparent opacity={0.45} />
        </mesh>

        {tab === 'nature' && <NatureTab season={season} snow={snow} farLod={farLod} onStats={recordStats} />}
        {tab === 'landmarks' && <LandmarksTab snow={snow} glow={light.glow} onStats={recordStats} />}
        {tab === 'buildings' && <BuildingsTab snow={snow} glow={light.glow} onStats={recordStats} />}
        {tab === 'houses' && <HousesTab snow={snow} glow={light.glow} paint={paint} era={houseEra} onStats={recordStats} />}
        {tab === 'life' && <LifeTab snow={snow} winterHat={winterHat} onStats={recordStats} />}

        <SceneRig tab={tab} faceCloseUp={faceCloseUp} glow={light.glow} snow={snow} />
        <PerfMonitor onSample={setPerf} />
        <MapControls makeDefault enableRotate />
      </Canvas>

      {/* Top-left controls panel */}
      <div className="panel fixed left-3 top-3 z-10 flex max-w-[420px] flex-col gap-2 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold">Visual Showcase (Before / After)</span>
          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent">DEV ONLY</span>
        </div>
        <p className="text-[11px] text-muted">
          Back row (behind red line) = <b>Current</b> · Front row = <b>Improved candidate</b> · Drag to pan, right-drag / 2-finger to orbit.
        </p>

        {/* Category tabs */}
        <div className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2 py-1 text-[11.5px] font-semibold ${
                tab === t.id ? 'bg-accent text-on-accent' : 'bg-chip text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Season & Time dials */}
        <div className="flex flex-wrap items-center gap-1">
          {(['spring', 'summer', 'autumn', 'winter'] as MapSeason[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSeason(s);
                setSnow(s === 'winter' ? 0.9 : 0);
              }}
              className={`rounded-md px-2 py-0.5 capitalize ${season === s ? 'bg-ink text-white' : 'bg-chip'}`}
            >
              {s}
            </button>
          ))}
          <span className="mx-1 text-muted">|</span>
          {(['day', 'sunset', 'night'] as DayPhase[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPhase(p)}
              className={`rounded-md px-2 py-0.5 capitalize ${phase === p ? 'bg-ink text-white' : 'bg-chip'}`}
            >
              {p}
            </button>
          ))}
        </div>

        {/* Snow slider + contextual toggles */}
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5">
            <span className="font-semibold">Snow</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={snow}
              onChange={(e) => setSnow(Number(e.target.value))}
              className="w-24 accent-accent"
            />
            <span className="w-7 tabular-nums">{Math.round(snow * 100)}%</span>
          </label>
          {tab === 'nature' && (
            <button
              type="button"
              onClick={() => setFarLod((v) => !v)}
              className={`rounded-md px-2 py-0.5 font-semibold ${farLod ? 'bg-accent text-on-accent' : 'bg-chip'}`}
            >
              Tree LOD: {farLod ? 'Far (~36 tris)' : `Near (~${avgTreeTris} tris)`}
            </button>
          )}
          {tab === 'houses' && (
            <>
              <button
                type="button"
                onClick={() => setHouseEra((e) => (e === 'fort' ? 'railway' : 'fort'))}
                className={`rounded-md px-2 py-0.5 font-semibold ${houseEra === 'railway' ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                Era: {houseEra === 'fort' ? 'Fort (1875)' : 'Railway (1883)'}
              </button>
              <button
                type="button"
                onClick={() => setPaint((v) => !v)}
                className={`rounded-md px-2 py-0.5 font-semibold ${paint ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                Roof paint: {paint ? 'ON' : 'OFF'}
              </button>
            </>
          )}
          {tab === 'life' && (
            <>
              <button
                type="button"
                onClick={() => setWinterHat((v) => !v)}
                className={`rounded-md px-2 py-0.5 font-semibold ${winterHat ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                Winter Toque: {winterHat ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => setFaceCloseUp((v) => !v)}
                className={`rounded-md px-2 py-0.5 font-semibold ${faceCloseUp ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                Face Close-up: {faceCloseUp ? 'ON' : 'OFF'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Top-right live performance & optimization budget HUD */}
      <div className="panel fixed right-3 top-3 z-10 w-[260px] space-y-1.5 p-3 text-[11.5px]">
        <div className="flex items-center justify-between font-bold">
          <span>Optimization HUD</span>
          <span className="tabular-nums text-accent">{perf.fps} FPS</span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-chip p-1.5 text-center tabular-nums">
          <div>
            <div className="text-[10px] text-muted">Draw calls</div>
            <div className="font-bold">{perf.calls}</div>
          </div>
          <div>
            <div className="text-[10px] text-muted">Triangles</div>
            <div className="font-bold">{perf.triangles.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-[10px] text-muted">Geos</div>
            <div className="font-bold">{perf.geometries}</div>
          </div>
        </div>
        <div className="space-y-0.5 border-t border-line pt-1.5 text-[11px]">
          <div className="font-semibold">Full-Map Tree Budget (3,100 trees)</div>
          <div className="flex justify-between text-muted">
            <span>Naive Polyfork (no LOD):</span>
            <span className="tabular-nums">~{naiveMapTreeTris}k tris</span>
          </div>
          <div className="flex justify-between font-semibold text-ink">
            <span>2-Tier LOD + Instancing:</span>
            <span className="tabular-nums">~{optimizedMapTreeTris}k tris (5–6 calls)</span>
          </div>
        </div>
        {Object.keys(modelTris).length > 0 && (
          <div className="max-h-36 space-y-0.5 overflow-y-auto border-t border-line pt-1.5 text-[10.5px]">
            <div className="font-semibold text-muted">Loaded Showcase Meshes (tris)</div>
            {Object.entries(modelTris)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, tris]) => (
                <div key={k} className="flex justify-between gap-2 tabular-nums">
                  <span className="truncate">{k}</span>
                  <span className="font-semibold">{tris.toLocaleString()}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
