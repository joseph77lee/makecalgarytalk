/**
 * House models by asset key (`house.<era>.lv<level>`): Polyfork models self-hosted under
 * /models/ (see polyforkModels.json and `npm run fetch-models`), prepared for instancing; the
 * code-built kit stands in for any key that is not fetched or fails to load. Also the far-zoom
 * stand-ins (a coloured block and roof per level) and the shared house material.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildHouse } from './houseKit';
import manifest from './polyforkModels.json';
import { prepareModel, type PreparedModel } from './modelPrep';

const MODELS = manifest.models as Record<string, { polyfork: string; width?: number; height?: number; rotate?: number; sink?: number }>;

/** Levels with two house models; each house gets one of the two, fixed by its id (§9 variety). */
export const VARIANT_LEVELS = new Set([5, 6, 7]);

/** A stable 0/1 from a house id (FNV-1a), so a house keeps its variant on every load and device. */
export function houseVariant(id: string): 0 | 1 {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) & 1) as 0 | 1;
}

/** The asset key of a house: `house.<era>.lv<level>`, or `….b` for the second model of Lv5–7 (by house id). */
export const houseKey = (era: string, level: number, id?: string) => {
  const lv = Math.min(8, Math.max(1, level));
  return `house.${era}.lv${lv}${id !== undefined && VARIANT_LEVELS.has(lv) && houseVariant(id) === 1 ? '.b' : ''}`;
};
const levelOf = (key: string) => Number(/lv(\d)/.exec(key)?.[1] ?? 1);

/** How far a model is set into the ground (scene units), e.g. a dock whose posts are made to stand in water. */
export function modelSink(key: string): number {
  return MODELS[key]?.sink ?? 0;
}

/** Footprint width of a house key (scene units). */
export function houseWidth(key: string): number {
  return MODELS[key]?.width ?? 2.4;
}

function withMarks(g: THREE.BufferGeometry, paint: number, glass: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  const count = n.attributes.position.count;
  if (!n.attributes.color) {
    const c = new THREE.Color(paint ? '#5a4433' : '#2b2116');
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  n.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(count).fill(paint), 1));
  n.setAttribute('glass', new THREE.BufferAttribute(new Float32Array(count).fill(glass), 1));
  if (n.attributes.normal) n.deleteAttribute('normal');
  return n;
}

/** The code-built kit in the same form as a prepared model (fallback). */
export function kitModel(key: string): PreparedModel {
  const h = buildHouse(levelOf(key), null);
  const g = mergeGeometries([withMarks(h.body, 0, 0), withMarks(h.roof, 1, 0), withMarks(h.windows, 0, 1)]);
  if (!g) throw new Error('kit: merge failed');
  g.computeVertexNormals();
  return { geometry: g, size: { w: h.size.w, d: h.size.d, h: h.size.top } };
}

/** A far-zoom stand-in: the model's box with a roof, in its average wall and roof colours. */
export function lowModel(m: PreparedModel): THREE.BufferGeometry {
  const { w, d, h } = m.size;
  const wallH = h * 0.6;
  const walls = new THREE.BoxGeometry(w * 0.9, wallH, d * 0.9);
  walls.translate(0, wallH / 2, 0);
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h - wallH)]);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  roof.translate(0, 0, -w / 2);
  roof.rotateY(Math.PI / 2);
  roof.translate(0, wallH, 0);
  for (const g of [walls, roof]) g.deleteAttribute('uv');
  const col = m.geometry.attributes.color;
  const paint = m.geometry.attributes.paint;
  const avg = (wantRoof: boolean) => {
    const c = new THREE.Color(0, 0, 0);
    let n = 0;
    for (let i = 0; i < col.count; i += 3) {
      if ((paint.getX(i) > 0) !== wantRoof) continue;
      c.r += col.getX(i);
      c.g += col.getY(i);
      c.b += col.getZ(i);
      n++;
    }
    return n ? c.multiplyScalar(1 / n) : new THREE.Color('#6b5a48');
  };
  const wallC = avg(false);
  const roofC = avg(true);
  const paintColour = (g: THREE.BufferGeometry, c: THREE.Color, isRoof: boolean) => {
    const n = g.index ? g.toNonIndexed() : g;
    const arr = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    n.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count).fill(isRoof ? 1 : 0), 1));
    n.setAttribute('glass', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count), 1));
    n.deleteAttribute('normal');
    return n;
  };
  const g = mergeGeometries([paintColour(walls, wallC, false), paintColour(roof, roofC, true)]);
  if (!g) throw new Error('low: merge failed');
  g.computeVertexNormals();
  return g;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<PreparedModel>>();

/** The prepared model of a key: the Polyfork model, or the kit if it is missing. Cached. */
export function loadHouse(key: string): Promise<PreparedModel> {
  let p = cache.get(key);
  if (!p) {
    const spec = MODELS[key];
    p = spec
      ? loader
          .loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`)
          .then((gltf) => prepareModel(gltf.scene, spec.width ?? 2.4, spec.rotate ?? 0))
          .catch(() => kitModel(key))
      : Promise.resolve(kitModel(key));
    cache.set(key, p);
  }
  return p;
}

/**
 * The house material: vertex colours, the resident's colour on roof faces (instanced `paintColor`,
 * applied when its alpha is 2 — a missing attribute reads as alpha 1), snow on upward faces and
 * glowing windows. One material for every house; uniforms change with the time and season.
 */
export function houseMaterial(): { material: THREE.MeshStandardMaterial; uniforms: { uGlow: { value: number }; uSnow: { value: number } } } {
  const uniforms = { uGlow: { value: 0 }, uSnow: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = uniforms.uGlow;
    shader.uniforms.uSnow = uniforms.uSnow;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float paint;\nattribute float glass;\nattribute vec4 paintColor;\nvarying float vPaint;\nvarying float vGlass;\nvarying vec4 vPaintColor;\nvarying float vUp;',
      )
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n#ifdef USE_INSTANCING\nvUp = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;\n#else\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;\n#endif\nvPaint = paint;\nvGlass = glass;\nvPaintColor = paintColor;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;\nuniform float uSnow;\nvarying float vPaint;\nvarying float vGlass;\nvarying vec4 vPaintColor;\nvarying float vUp;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nif (vPaint > 0.0 && vPaintColor.a > 1.5) diffuseColor.rgb = vPaintColor.rgb * vPaint;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.97), uSnow * smoothstep(0.55, 0.85, vUp) * (1.0 - vGlass));',
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.77, 0.42) * uGlow * vGlass;');
  };
  return { material, uniforms };
}
