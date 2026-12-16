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
import {
  CHARACTER_ERAS,
  ETHNICITY_PRESETS,
  EXPRESSIONS,
  HAIR_COLORS,
  HAIRSTYLES,
  applyBodyPalette,
  applyFacialExpression,
  buildModularCharacter,
  type CharacterEra,
  type CharacterRole,
  type CharacterSeason,
  type EthnicityId,
  type FacialExpression,
  type HairColorId,
  type ManHairId,
  type ModularCharacter,
  type WomanHairId,
} from './characterRig';
import type { DayPhase } from '../common';
import { BuildingModel } from './buildings';
import { houseKey, houseMaterial } from './houseAssets';
import { HouseInstances, type HouseInstance } from './houseInstances';
import { gaitSpeedOf, loadLifeModel, makeActor, seatAt, type LifeModel } from './lifeModels';
import { FortModel, NoticeBoardModel } from './models';
import { prepareModel } from './modelPrep';
import { ovalPose, type OvalTrack } from './showcaseWalk';
import { VoxelCitizensTab } from './VoxelCitizensTab';
import { ScaleCheckTab } from './ScaleCheckTab';
import { SCALE_CHECK_VIEWS, type ScaleCheckView } from './scaleCheckShowcase';
import { VOXEL_CITIZEN_ACTIONS, VOXEL_CITIZEN_EXPRESSIONS, VOXEL_CITIZEN_VIEWS, type VoxelCitizenView } from './voxelCitizenShowcase';
import type { VoxelAction, VoxelExpression } from './voxelCitizen';
import { drivePose } from './personPose';
import { StationModel } from './railway';
import { groundColours, LEAVES, type MapSeason } from './scene';
import showcaseManifest from './showcaseModels.json';
import { BridgeModelV2, FarTreeStandIn, FortModelV2, StationModelV2 } from './upgradedLandmarks';

type TabId = 'nature' | 'landmarks' | 'buildings' | 'houses' | 'life' | 'cast16' | 'voxel' | 'scale';
type CastFocusView = 'all' | 'row1' | 'row2';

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
  { id: 'life', label: '5. Life & Vehicles', cam: [-5.18, 0.96, 5.15], target: [-5.18, 0.56, 2.2] },
  { id: 'cast16', label: '6. Polyfork Cast (16)', cam: [0, 2.55, 9.3], target: [0, 0.55, 0.35] },
  { id: 'voxel', label: '7. Voxel Citizens', cam: [0, 1.6, 6.8], target: [0, 0.55, 0] },
  { id: 'scale', label: '8. Scale & Animals', cam: [4.6, 4.2, 13.5], target: [4.6, 0.4, 0] },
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

interface CharacterControlState {
  ethnicity: EthnicityId;
  manHair: ManHairId;
  womanHair: WomanHairId;
  hairColor: HairColorId;
  beard: boolean;
  expression: FacialExpression;
  autoBlink: boolean;
  era: CharacterEra;
  role: CharacterRole;
}

interface ActiveModularActor {
  char: ModularCharacter;
  mixer: THREE.AnimationMixer | null;
  activeClip: string | null;
  /** Ground speed of its Walk without foot slide (m/s). */
  walkSpeed: number;
  /** Where it stands when not walking. */
  home: THREE.Vector3;
}

/** The walking track round the character stage (Walk mode): the pair follow each other round it. */
const STAGE_TRACK: OvalTrack = { cx: -4.6, cz: 2.0, straight: 1.8, radius: 0.45 };
/** How far the woman walks behind the man (metres along the track). */
const WALK_SPACING = 1.1;

/** The pair's shared walking pace: the average of their clips' own ground speeds. */
function walkPace(...actors: (ActiveModularActor | null)[]): number {
  const speeds = actors.map((a) => a?.walkSpeed ?? 0).filter((v) => v > 0);
  return speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
}

function walkSpeedOf(c: ModularCharacter): number {
  const walk = c.clips.find((k) => /walk/i.test(k.name));
  return walk ? gaitSpeedOf(c.root, walk) : 0;
}

function mapSeasonToCharacterSeason(s: MapSeason): CharacterSeason {
  return s === 'autumn' ? 'fall' : s;
}

function countSceneTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(tris);
}

/** Animated Modular Base Characters (Polyfork Man & Woman) & Vehicles for Tab 5. */
function LifeTab({
  season,
  snow,
  walkMode,
  charState,
  onStats,
}: {
  season: MapSeason;
  snow: number;
  walkMode: boolean;
  charState: CharacterControlState;
  onStats: (k: string, tris: number) => void;
}) {
  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  const [manActor, setManActor] = useState<ActiveModularActor | null>(null);
  const [womanActor, setWomanActor] = useState<ActiveModularActor | null>(null);

  const charSeason = mapSeasonToCharacterSeason(season);

  // Walk mode and the time walked, read by the frame loop.
  const walkRef = useRef(walkMode);
  const trackRef = useRef(0);
  useEffect(() => {
    walkRef.current = walkMode;
    if (walkMode) trackRef.current = 0;
  }, [walkMode]);

  // Keep live expression / blink state in refs so useFrame never triggers React renders
  const exprRef = useRef({ expression: charState.expression, autoBlink: charState.autoBlink });
  useEffect(() => {
    exprRef.current = { expression: charState.expression, autoBlink: charState.autoBlink };
  }, [charState.expression, charState.autoBlink]);

  useEffect(() => {
    let alive = true;
    const keys = ['person.man', 'animal.bird', 'train.loco', 'train.tender', 'animal.drafthorse', 'cart.fort'];
    for (const k of keys) void loadLifeModel(k).then((m) => alive && setModels((p) => ({ ...p, [k]: m })));
    return () => {
      alive = false;
    };
  }, []);

  // Build / rebuild Man when structural config (hair, hairColor, beard, era, season, role) changes
  useEffect(() => {
    let alive = true;
    let built: ModularCharacter | null = null;
    void buildModularCharacter({
      gender: 'man',
      ethnicity: charState.ethnicity,
      hairstyle: charState.manHair,
      hairColor: charState.hairColor,
      beard: charState.beard,
      expression: charState.expression,
      era: charState.era,
      season: charSeason,
      role: charState.role,
    }).then((c) => {
      if (!alive) {
        c.dispose();
        return;
      }
      built = c;
      c.root.position.set(-5.5, 0, 2.2);
      const mixer = c.clips.length ? new THREE.AnimationMixer(c.root) : null;
      onStats('base.man', countSceneTriangles(c.root));
      setManActor({ char: c, mixer, activeClip: null, walkSpeed: walkSpeedOf(c), home: c.root.position.clone() });
    });
    return () => {
      alive = false;
      built?.dispose();
    };
    // Expression updates in place; skin tone rebuilds (garments can carry skin, e.g. bare legs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [charState.manHair, charState.hairColor, charState.beard, charState.era, charSeason, charState.role, charState.ethnicity, onStats]);

  // Build / rebuild Woman when structural config changes
  useEffect(() => {
    let alive = true;
    let built: ModularCharacter | null = null;
    void buildModularCharacter({
      gender: 'woman',
      ethnicity: charState.ethnicity,
      hairstyle: charState.womanHair,
      hairColor: charState.hairColor,
      beard: false,
      expression: charState.expression,
      era: charState.era,
      season: charSeason,
      role: charState.role,
    }).then((c) => {
      if (!alive) {
        c.dispose();
        return;
      }
      built = c;
      c.root.position.set(-4.72, 0, 2.2);
      const mixer = c.clips.length ? new THREE.AnimationMixer(c.root) : null;
      onStats('base.woman', countSceneTriangles(c.root));
      setWomanActor({ char: c, mixer, activeClip: null, walkSpeed: walkSpeedOf(c), home: c.root.position.clone() });
    });
    return () => {
      alive = false;
      built?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [charState.womanHair, charState.hairColor, charState.era, charSeason, charState.role, charState.ethnicity, onStats]);

  // Instant in-place Ethnicity skin/lip recoloring (0 rebuilds; also keeps clean-shaven jaw in sync)
  useEffect(() => {
    if (manActor) {
      applyBodyPalette(manActor.char.body, manActor.char.faceMeta, charState.ethnicity, charState.hairColor);
      if (manActor.char.jawBeard && !charState.beard) {
        const colAttr = manActor.char.jawBeard.geometry.attributes.color as THREE.BufferAttribute | undefined;
        if (colAttr) {
          const skin = new THREE.Color(ETHNICITY_PRESETS[charState.ethnicity].skin);
          const out = new Float32Array(colAttr.count * 3);
          for (let i = 0; i < colAttr.count; i++) {
            out[i * 3] = skin.r;
            out[i * 3 + 1] = skin.g;
            out[i * 3 + 2] = skin.b;
          }
          manActor.char.jawBeard.geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
        }
      }
    }
    if (womanActor) applyBodyPalette(womanActor.char.body, womanActor.char.faceMeta, charState.ethnicity, charState.hairColor);
  }, [manActor, womanActor, charState.ethnicity, charState.hairColor, charState.beard]);

  // Instant in-place GPU Morph Target expression switching
  useEffect(() => {
    if (manActor) applyFacialExpression(manActor.char.body, charState.expression, 0);
    if (womanActor) applyFacialExpression(womanActor.char.body, charState.expression, 0);
  }, [manActor, womanActor, charState.expression]);

  // Switch between authentic Polyfork Idle & Walk animation clips cleanly
  useEffect(() => {
    const want = walkMode ? /walk/i : /idle/i;
    for (const rig of [manActor, womanActor]) {
      if (!rig?.mixer) continue;
      const clip = rig.char.clips.find((c) => want.test(c.name)) ?? rig.char.clips[0];
      if (!clip) continue;
      if (rig.activeClip !== clip.name) {
        rig.mixer.stopAllAction();
        rig.mixer.clipAction(clip).reset().play();
        rig.activeClip = clip.name;
      }
      // Both walk at one shared pace; each plays its Walk at the rate that keeps its feet planted
      // (set again whenever either of them is rebuilt, since the pace depends on both).
      rig.mixer.clipAction(clip).timeScale = walkMode && rig.walkSpeed > 0 ? walkPace(manActor, womanActor) / rig.walkSpeed : 1;
    }
  }, [manActor, womanActor, walkMode]);

  // Build vehicle / animal actors (kept cleanly to the right of the character stage)
  const actors = useMemo(() => {
    const man = models['person.man'];
    const bird = models['animal.bird'];
    const loco = models['train.loco'];
    const tender = models['train.tender'];
    const horse = models['animal.drafthorse'];
    const wagon = models['cart.fort'];

    const birdBefore = bird ? makeActor(bird) : null;
    const birdAfter = bird ? makeActor(bird) : null;
    if (birdAfter) birdAfter.root.scale.setScalar(0.64); // 0.30 -> 0.19

    const locoBefore = loco ? makeActor(loco) : null;
    const locoAfter = loco ? makeActor(loco) : null;
    const tenderAfter = tender ? makeActor(tender) : null;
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

    return { birdBefore, birdAfter, locoBefore, locoAfter, tenderAfter, horseBefore, wagonBefore, driverBefore, horseAfter, wagonAfter, driverAfter };
  }, [models]);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    manActor?.mixer?.update(dt);
    womanActor?.mixer?.update(dt);

    // Walk mode: the pair really walk round the stage, at their clip's own ground speed (no foot
    // slide); otherwise they stand at home facing the camera.
    const walking = walkRef.current;
    if (walking) trackRef.current += dt;
    [
      { actor: manActor, behind: 0 },
      { actor: womanActor, behind: WALK_SPACING },
    ].forEach(({ actor, behind }) => {
      if (!actor) return;
      const root = actor.char.root;
      if (!walking) {
        root.position.copy(actor.home);
        root.rotation.set(0, 0, 0);
        return;
      }
      const p = ovalPose(STAGE_TRACK, trackRef.current * walkPace(manActor, womanActor) - behind);
      root.position.set(p.x, 0, p.z);
      root.rotation.set(0, p.heading, 0);
    });

    // Subtle natural periodic blink via GPU morph target
    const { expression, autoBlink } = exprRef.current;
    if (autoBlink) {
      const cycleMan = t % 3.8;
      const blinkMan = cycleMan < 0.14 ? Math.sin((cycleMan / 0.14) * Math.PI) : 0;
      const cycleWoman = (t + 1.7) % 4.1;
      const blinkWoman = cycleWoman < 0.14 ? Math.sin((cycleWoman / 0.14) * Math.PI) : 0;
      if (manActor) applyFacialExpression(manActor.char.body, expression, blinkMan);
      if (womanActor) applyFacialExpression(womanActor.char.body, expression, blinkWoman);
    }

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
      {manActor && <primitive object={manActor.char.root} />}
      {womanActor && <primitive object={womanActor.char.root} />}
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

interface CastEntry {
  key: string;
  label: string;
  height: number;
  row: 0 | 1;
  col: number;
  hide: string[];
}

const CAST_LINEUP: CastEntry[] = [
  // Front row (z = 1.55): Adult Men, Jobs & Winter Adult (1–8)
  { key: 'base.man', label: '1. Farm Worker', height: 1.1, row: 0, col: 0, hide: ['attach-righthand-mesh'] },
  { key: 'wardrobe.man-walking', label: '2. Man Walking', height: 1.1, row: 0, col: 1, hide: [] },
  { key: 'wardrobe.cowboy-extra', label: '3. Cowboy / Rancher', height: 1.12, row: 0, col: 2, hide: [] },
  { key: 'wardrobe.lighthouse-keeper', label: '4. Rugged Worker', height: 1.1, row: 0, col: 3, hide: ['attach-righthand-mesh', 'attach-lefthand-mesh'] },
  { key: 'wardrobe.audience-gentleman', label: '5. Gentleman', height: 1.1, row: 0, col: 4, hide: [] },
  { key: 'wardrobe.station-attendant', label: '6. Station Attendant', height: 1.1, row: 0, col: 5, hide: ['attach-righthand-mesh'] },
  { key: 'wardrobe.older-person-with-stick', label: '7. Elder Man', height: 1.05, row: 0, col: 6, hide: [] },
  { key: 'cast.winter_adult', label: '8. Winter Adult', height: 1.1, row: 0, col: 7, hide: ['attach-righthand-mesh'] },
  // Back row (z = -0.65): Women, Elders & Kids (9–16)
  { key: 'base.woman', label: '9. Woman (Base)', height: 1.06, row: 1, col: 0, hide: ['attach-lefthand-mesh'] },
  { key: 'wardrobe.teen-audience-member', label: '10. Young Woman', height: 1.04, row: 1, col: 1, hide: [] },
  { key: 'wardrobe.elderly-audience-member', label: '11. Town Woman', height: 1.04, row: 1, col: 2, hide: ['attach-righthand-mesh'] },
  { key: 'wardrobe.older-woman-with-a-basket', label: '12. Elder Woman (Apron)', height: 1.04, row: 1, col: 3, hide: [] },
  { key: 'cast.elderly_woman_umbrella', label: '13. Elder Woman (Hat)', height: 1.0, row: 1, col: 4, hide: ['attach-lefthand-mesh', 'attach-righthand-mesh'] },
  { key: 'cast.child', label: '14. Child 1', height: 0.76, row: 1, col: 5, hide: [] },
  { key: 'wardrobe.kite-kid', label: '15. Child 2', height: 0.76, row: 1, col: 6, hide: ['attach-righthand-mesh'] },
  { key: 'cast.winter_kid', label: '16. Winter Child', height: 0.76, row: 1, col: 7, hide: [] },
];

interface LoadedCastActor {
  entry: CastEntry;
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  triangles: number;
}

/** Tab 6: Side-by-side lineup of 16 curated authentic Polyfork characters-v3 `-base` models (`flatShading: false`). */
function Cast16Tab({
  clipName,
  onStats,
}: {
  clipName: 'Idle' | 'Walk' | 'Run';
  onStats: (k: string, tris: number) => void;
}) {
  const [actors, setActors] = useState<LoadedCastActor[]>([]);

  useEffect(() => {
    let alive = true;
    void Promise.all(
      CAST_LINEUP.map(async (entry) => {
        const gltf = await gltfLoader
          .loadAsync(`${import.meta.env.BASE_URL}models/showcase/${entry.key}.glb`)
          .catch(() => null);
        if (!gltf || !alive) return null;
        const inner = gltf.scene;
        inner.updateMatrixWorld(true);
        inner.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          if (entry.hide.includes(m.name)) {
            m.visible = false;
            return;
          }
          m.castShadow = true;
          m.receiveShadow = false;
          m.frustumCulled = false;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          const next = mats.map((mat) => {
            const c = (mat as THREE.MeshStandardMaterial).clone();
            c.flatShading = false;
            c.roughness = m.name === 'body' ? 0.78 : 0.86;
            return c;
          });
          m.material = Array.isArray(m.material) ? next : next[0];
        });

        // Compute accurate rest-pose standing bounds across visible dequantized skinned vertices
        const box = new THREE.Box3();
        inner.traverse((o) => {
          const m = o as THREE.SkinnedMesh;
          if (!m.isMesh || !m.visible) return;
          if (m.isSkinnedMesh) {
            const pos = m.geometry.attributes.position;
            const si = m.geometry.attributes.skinIndex;
            const sw = m.geometry.attributes.skinWeight;
            const bones = m.skeleton.bones;
            const invs = m.skeleton.boneInverses;
            const mats = bones.map((b, i) => (invs[i] ? b.matrixWorld.clone().multiply(invs[i]) : b.matrixWorld.clone()));
            const v = new THREE.Vector3();
            const rest = new THREE.Vector3();
            const tmp = new THREE.Vector3();
            for (let i = 0; i < pos.count; i += 2) {
              rest.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.bindMatrix);
              v.set(0, 0, 0);
              let tw = 0;
              for (let k = 0; k < 4; k++) {
                const w = sw.getComponent(i, k);
                const bi = Math.round(si.getComponent(i, k));
                if (w > 0 && mats[bi]) {
                  v.addScaledVector(tmp.copy(rest).applyMatrix4(mats[bi]), w);
                  tw += w;
                }
              }
              if (tw > 0) v.multiplyScalar(1 / tw);
              else v.copy(rest).applyMatrix4(m.matrixWorld);
              box.expandByPoint(v);
            }
          } else {
            box.expandByObject(m);
          }
        });

        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = entry.height / Math.max(size.y, 1e-4);

        const root = new THREE.Group();
        const scaled = new THREE.Group();
        scaled.scale.setScalar(scale);
        inner.position.set(-center.x, -box.min.y, -center.z);
        scaled.add(inner);
        root.add(scaled);

        const x = (entry.col - 3.5) * 1.08;
        const z = entry.row === 0 ? 1.55 : -0.65;
        root.position.set(x, 0, z);

        let tris = 0;
        inner.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.visible) return;
          tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        });

        const mixer = gltf.animations.length ? new THREE.AnimationMixer(inner) : null;
        return {
          entry,
          root,
          mixer,
          clips: gltf.animations,
          triangles: Math.round(tris),
        } as LoadedCastActor;
      }),
    ).then((res) => {
      if (!alive) return;
      const valid = res.filter((x): x is LoadedCastActor => x !== null);
      for (const a of valid) onStats(a.entry.key, a.triangles);
      setActors(valid);
    });
    return () => {
      alive = false;
    };
  }, [onStats]);

  useEffect(() => {
    const re = new RegExp(clipName, 'i');
    for (const a of actors) {
      if (!a.mixer) continue;
      const clip = a.clips.find((c) => re.test(c.name)) ?? a.clips[0];
      if (!clip) continue;
      a.mixer.stopAllAction();
      a.mixer.clipAction(clip).reset().play();
    }
  }, [actors, clipName]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    for (const a of actors) a.mixer?.update(dt);
  });

  return (
    <group>
      {actors.map((a) => (
        <primitive key={a.entry.key} object={a.root} />
      ))}
    </group>
  );
}

/** Syncs shared houseMaterial uniforms + resets camera cleanly when switching tabs. */
function SceneRig({
  tab,
  faceCloseUp,
  castView,
  voxelView,
  scaleView,
  glow,
  snow,
}: {
  tab: TabId;
  faceCloseUp: boolean;
  castView: CastFocusView;
  voxelView: VoxelCitizenView;
  scaleView: ScaleCheckView;
  glow: number;
  snow: number;
}) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const spec = TABS.find((t) => t.id === tab);
    if (!spec) return;
    const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
    if (tab === 'cast16') {
      const views: Record<CastFocusView, { cam: [number, number, number]; target: [number, number, number] }> = {
        all: { cam: [0, 2.55, 9.3], target: [0, 0.55, 0.35] },
        row1: { cam: [0, 1.15, 7.4], target: [0, 0.58, 1.55] },
        row2: { cam: [0, 2.15, 5.1], target: [0, 0.58, -0.65] },
      };
      const v = views[castView];
      camera.position.set(...v.cam);
      if (c?.target) {
        c.target.set(...v.target);
        c.update?.();
      }
      return;
    }
    if (tab === 'scale') {
      const v = SCALE_CHECK_VIEWS[scaleView];
      camera.position.set(...v.cam);
      if (c?.target) {
        c.target.set(...v.target);
        c.update?.();
      }
      return;
    }
    if (tab === 'voxel') {
      const v = VOXEL_CITIZEN_VIEWS[voxelView];
      camera.position.set(...v.cam);
      if (c?.target) {
        c.target.set(...v.target);
        c.update?.();
      }
      return;
    }
    if (tab === 'life' && faceCloseUp) {
      camera.position.set(-5.11, 0.98, 3.62);
      if (c?.target) {
        c.target.set(-5.11, 0.92, 2.2);
        c.update?.();
      }
      return;
    }
    camera.position.set(...spec.cam);
    if (c?.target) {
      c.target.set(...spec.target);
      c.update?.();
    }
  }, [tab, faceCloseUp, castView, voxelView, scaleView, camera, controls]);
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
  const [winterHat, setWinterHat] = useState(false);
  const [faceCloseUp, setFaceCloseUp] = useState(false);
  const [castClip, setCastClip] = useState<'Idle' | 'Walk' | 'Run'>('Idle');
  const [castView, setCastView] = useState<CastFocusView>('all');
  const [voxelAction, setVoxelAction] = useState<VoxelAction>('idle');
  const [voxelExpr, setVoxelExpr] = useState<VoxelExpression>('neutral');
  const [voxelView, setVoxelView] = useState<VoxelCitizenView>('mid');
  const [scaleView, setScaleView] = useState<ScaleCheckView>('all');
  const [charState, setCharState] = useState<CharacterControlState>({
    ethnicity: 'east_asian',
    manHair: 'side_part',
    womanHair: 'modern_bob',
    hairColor: 'dark_brown',
    beard: true,
    expression: 'neutral',
    autoBlink: true,
    era: 'fort',
    role: 'citizen',
  });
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
        {tab === 'life' && (
          <LifeTab season={season} snow={snow} walkMode={winterHat} charState={charState} onStats={recordStats} />
        )}
        {tab === 'cast16' && <Cast16Tab clipName={castClip} onStats={recordStats} />}
        {tab === 'scale' && <ScaleCheckTab onStats={recordStats} />}
        {tab === 'voxel' && <VoxelCitizensTab action={voxelAction} expression={voxelExpr} onStats={recordStats} />}

        <SceneRig tab={tab} faceCloseUp={faceCloseUp} castView={castView} voxelView={voxelView} scaleView={scaleView} glow={light.glow} snow={snow} />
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
                Pose: {winterHat ? 'Walk' : 'Idle'}
              </button>
              <button
                type="button"
                onClick={() => setFaceCloseUp((v) => !v)}
                className={`rounded-md px-2 py-0.5 font-semibold ${faceCloseUp ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                Face Close-up: {faceCloseUp ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => setCharState((c) => ({ ...c, autoBlink: !c.autoBlink }))}
                className={`rounded-md px-2 py-0.5 font-semibold ${charState.autoBlink ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                Blink: {charState.autoBlink ? 'ON' : 'OFF'}
              </button>
            </>
          )}
          {tab === 'scale' && (
            <div className="flex w-full flex-col gap-1.5 pt-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className="w-12 font-semibold text-muted">View</span>
                {(['all', 'people', 'animals'] as ScaleCheckView[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setScaleView(v)}
                    className={`rounded-md px-2 py-0.5 font-semibold ${scaleView === v ? 'bg-ink text-white' : 'bg-chip'}`}
                  >
                    {v === 'all' ? 'All' : v === 'people' ? 'People' : 'Animals'}
                  </button>
                ))}
              </div>
              <div className="text-[10.5px] text-muted">
                People: voxel citizens in front, the map's models behind · Animals on the right · Ruler bands 0.25 units, red tick at 1.0
              </div>
            </div>
          )}
          {tab === 'voxel' && (
            <div className="flex w-full flex-col gap-1.5 pt-1">
              {(
                [
                  ['Action', VOXEL_CITIZEN_ACTIONS, voxelAction, setVoxelAction],
                  ['Face', VOXEL_CITIZEN_EXPRESSIONS, voxelExpr, setVoxelExpr],
                ] as const
              ).map(([name, items, value, set]) => (
                <div key={name} className="flex flex-wrap items-center gap-1">
                  <span className="w-12 font-semibold text-muted">{name}</span>
                  {items.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => (set as (v: string) => void)(it.id)}
                      className={`rounded-md px-2 py-0.5 font-semibold ${value === it.id ? 'bg-accent text-on-accent' : 'bg-chip'}`}
                    >
                      {it.label}
                    </button>
                  ))}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-1">
                <span className="w-12 font-semibold text-muted">View</span>
                {(['near', 'mid', 'far'] as VoxelCitizenView[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVoxelView(v)}
                    className={`rounded-md px-2 py-0.5 font-semibold ${voxelView === v ? 'bg-ink text-white' : 'bg-chip'}`}
                  >
                    {v === 'near' ? 'Near (faces)' : v === 'mid' ? 'Mid (row)' : 'Far (map size)'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {tab === 'cast16' && (
            <div className="flex w-full flex-col gap-1.5 pt-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className="w-12 font-semibold text-muted">Pose</span>
                {(['Idle', 'Walk', 'Run'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCastClip(c)}
                    className={`rounded-md px-2 py-0.5 font-semibold ${castClip === c ? 'bg-accent text-on-accent' : 'bg-chip'}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="w-12 font-semibold text-muted">Focus</span>
                {(['all', 'row1', 'row2'] as CastFocusView[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setCastView(v)}
                    className={`rounded-md px-2 py-0.5 font-semibold ${castView === v ? 'bg-ink text-white' : 'bg-chip'}`}
                  >
                    {v === 'all' ? 'All 16' : v === 'row1' ? 'Front Row (1–8)' : 'Back Row (9–16)'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-left lineup legend (Tab 6 only) */}
      {tab === 'cast16' && (
        <div className="panel fixed bottom-3 left-3 z-10 max-w-[540px] space-y-1 p-2.5 text-[10.5px]">
          <div className="font-bold text-ink">Polyfork characters-v3 Curated Cast (Left → Right)</div>
          <div className="text-muted">
            <b>Front (1–8):</b> {CAST_LINEUP.filter((e) => e.row === 0).map((e) => e.label).join(' · ')}
          </div>
          <div className="text-muted">
            <b>Back (9–16):</b> {CAST_LINEUP.filter((e) => e.row === 1).map((e) => e.label).join(' · ')}
          </div>
        </div>
      )}

      {/* Bottom-left Character Customizer drawer (Tab 5 only) */}
      {tab === 'life' && (
        <div className="panel fixed bottom-3 left-3 z-10 flex max-h-[58vh] w-[420px] flex-col gap-2 overflow-y-auto p-3 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-ink">Modular Character Customizer</span>
            <span className="text-[10px] text-muted">
              {CHARACTER_ERAS.find((e) => e.id === charState.era)?.label} · {season}
            </span>
          </div>

          {/* Era & Role */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Era</span>
            {CHARACTER_ERAS.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => setCharState((c) => ({ ...c, era: e.id }))}
                className={`rounded-md px-2 py-0.5 font-semibold ${charState.era === e.id ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                {e.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Role</span>
            {(['citizen', 'rcmp', 'railway_official'] as CharacterRole[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setCharState((c) => ({ ...c, role: r }))}
                className={`rounded-md px-2 py-0.5 font-semibold ${charState.role === r ? 'bg-ink text-white' : 'bg-chip'}`}
              >
                {r === 'citizen' ? 'Citizen' : r === 'rcmp' ? 'Police (NWMP)' : 'Railway Staff'}
              </button>
            ))}
          </div>

          {/* Ethnicity / Skin Tone */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Ethnicity</span>
            {(Object.keys(ETHNICITY_PRESETS) as EthnicityId[]).map((id) => {
              const p = ETHNICITY_PRESETS[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setCharState((c) => ({ ...c, ethnicity: id, hairColor: p.defaultHairColor }))}
                  className={`flex items-center gap-1 rounded-md px-2 py-0.5 ${
                    charState.ethnicity === id ? 'bg-ink font-semibold text-white' : 'bg-chip'
                  }`}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                    style={{ backgroundColor: p.skin }}
                  />
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Expression (GPU Morph Targets) */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Expression</span>
            {EXPRESSIONS.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setCharState((c) => ({ ...c, expression: ex.id }))}
                className={`rounded-md px-2 py-0.5 ${
                  charState.expression === ex.id ? 'bg-accent font-semibold text-on-accent' : 'bg-chip'
                }`}
              >
                {ex.label}
              </button>
            ))}
          </div>

          {/* Hair Color + Beard */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Hair Color</span>
            {(Object.keys(HAIR_COLORS) as HairColorId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setCharState((c) => ({ ...c, hairColor: id }))}
                className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 ${
                  charState.hairColor === id ? 'bg-ink font-semibold text-white' : 'bg-chip'
                }`}
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                  style={{ backgroundColor: HAIR_COLORS[id].hex }}
                />
                {HAIR_COLORS[id].label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCharState((c) => ({ ...c, beard: !c.beard }))}
              className={`ml-1 rounded-md px-2 py-0.5 font-semibold ${
                charState.beard ? 'bg-accent text-on-accent' : 'bg-chip'
              }`}
            >
              Beard: {charState.beard ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Man Hairstyle */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Man Hair</span>
            {HAIRSTYLES.man.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setCharState((c) => ({ ...c, manHair: h.id as ManHairId }))}
                className={`rounded-md px-2 py-0.5 ${
                  charState.manHair === h.id ? 'bg-ink font-semibold text-white' : 'bg-chip'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>

          {/* Woman Hairstyle */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="w-16 font-semibold text-muted">Woman Hair</span>
            {HAIRSTYLES.woman.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setCharState((c) => ({ ...c, womanHair: h.id as WomanHairId }))}
                className={`rounded-md px-2 py-0.5 ${
                  charState.womanHair === h.id ? 'bg-ink font-semibold text-white' : 'bg-chip'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>
      )}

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
