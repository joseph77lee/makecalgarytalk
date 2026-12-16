/**
 * Polyfork trees and ground dressing (rocks, grass, flowers, props) prepared as one flat-shaded,
 * vertex-coloured geometry each with a foliage mask, and the shared tree material that tints
 * foliage by season and lays snow on it in the GPU (moved from the Visual Showcase, tab 1, so the
 * map draws the same thing).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import manifest from './polyforkModels.json';

/** Size spec of a nature model (manifest entry). */
export interface NatureSpec {
  width?: number;
  height?: number;
  rotate?: number;
}

export interface PreparedNature {
  geometry: THREE.BufferGeometry;
  size: { w: number; d: number; h: number };
  triangles: number;
}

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
export function prepareNatureGeometry(root: THREE.Object3D, spec: NatureSpec): PreparedNature {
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

/** Shared GPU shader for all Polyfork trees & foliage: season tint + winter snow-laden crowns, zero per-frame JS. */
export function makeTreeMaterial() {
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

// --- loading for the map (models self-hosted from polyforkModels.json) --------------------------


const SPECS = manifest.models as Record<string, NatureSpec>;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<PreparedNature | null>>();

/** A tree or ground-dressing model prepared for instancing (null if it is not fetched: the caller keeps its stand-in). */
export function loadNature(key: string): Promise<PreparedNature | null> {
  let p = cache.get(key);
  if (!p) {
    const spec = SPECS[key];
    p = spec
      ? loader
          .loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`)
          .then((g) => prepareNatureGeometry(g.scene, spec))
          .catch(() => null)
      : Promise.resolve(null);
    cache.set(key, p);
  }
  return p;
}
