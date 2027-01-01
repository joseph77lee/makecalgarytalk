/**
 * Animals, the riders' and carts' horses, the wagon and the canoe as Polyfork free models
 * (polyforkModels.json, self-hosted by `npm run fetch-models`; requirement.md §19.6). The animals
 * are rigged with Walk / Idle / Run clips, so each one on screen is a light clone (shared geometry
 * and materials, its own skeleton) with an AnimationMixer. If a model is missing the life layer
 * draws its code-built stand-in instead.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import manifest from './polyforkModels.json';
import type { NpcSpec } from './npcSim';
import { REST, type BodyPose } from './personPose';

interface ModelSpec {
  polyfork: string;
  width?: number;
  height?: number;
  rotate?: number;
  tint?: string;
  /** New colour for a part (by node name), e.g. the RCMP's red serge. */
  recolor?: Record<string, string>;
  /** Character parts by role: `top` takes the winter coat colour, `hat` can be hidden or raised. */
  parts?: { top?: string[]; hat?: string[] };
  /** Parts left out (things the model carries that do not belong in 1875: a jar, a bag, a kite). */
  hide?: string[];
  /**
   * Parts put on from another base-family model (e.g. a long skirt over trousers), fitted to this
   * model's bones. `waist`: keep only what lies below the donor's hips plus this many metres, and
   * leave out the sleeves (a dress becomes a skirt). `taper` narrows the skirt's top to this share of
   * its width, widening back to full by mid-thigh (for a slim wearer); `flare` widens the hem by this
   * factor (for a wide stance). `name` is the new part's name (for `recolor`).
   */
  graft?: Graft[];
  /**
   * The winter look (loaded as its own model, `loadLifeModel(key, 'winter')`): a coat, scarf and
   * headwear put on (`graft`), what the coat replaces left out (`hide`), and colours. Grafted parts
   * named `graft-hat` take the hat role (raised when tipping).
   */
  winter?: { hide?: string[]; graft?: Graft[]; recolor?: Record<string, string> };
}
/** See ModelSpec.graft. `head`: headwear, fitted to the wearer's head and hair. `inflate`: pushed out along its normals (metres), so the wearer's own clothes stay inside. */
interface Graft {
  from: string;
  part: string;
  name: string;
  waist?: number;
  taper?: number;
  flare?: number;
  head?: boolean;
  inflate?: number;
}
const MODELS = manifest.models as Record<string, ModelSpec>;

export interface LifeModel {
  /** The model scaled to its width (or height), standing on y = 0, centred, facing +z. */
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
  /** Ground speed of each clip at normal speed (scene units a second), from its feet. */
  gait: Record<string, number>;
  /** Characters only: body measures in the rest pose (scene units) for posing and props. */
  person?: PersonBody;
  /** Saddled horses and wagons: where a rider or driver sits, in the given bone's own space ('' = the model's root). */
  seat?: { bone: string; at: THREE.Vector3 };
}

export interface PersonBody {
  /** Scene units per model unit (the model is scaled to its height). */
  scale: number;
  /** From the Head bone up to the top of the head. */
  headTop: number;
  /** Height of the hips above the feet. */
  hips: number;
  /** Hip joint to knee. */
  thigh: number;
  /** Has a hat of its own (part `hat`). */
  hasHat: boolean;
  /** Hair colour (for the hair shown when the hat is off). */
  hair: string;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<LifeModel | null>>();

/** Loads a life model once (null if it is not there: the caller draws its stand-in). */
export function loadLifeModel(key: string, look: 'base' | 'winter' = 'base'): Promise<LifeModel | null> {
  const id = look === 'winter' ? `${key}|winter` : key;
  let p = cache.get(id);
  if (!p) {
    const base = MODELS[key];
    const w = look === 'winter' ? base?.winter : undefined;
    const spec: ModelSpec | undefined =
      base && w
        ? {
            ...base,
            hide: [...(base.hide ?? []), ...(w.hide ?? [])],
            graft: [...(base.graft ?? []), ...(w.graft ?? [])],
            recolor: { ...base.recolor, ...w.recolor },
            parts: {
              top: [],
              hat: [...(base.parts?.hat ?? []).filter((h) => !(w.hide ?? []).includes(h)), ...((w.graft ?? []).some((g) => g.name === 'graft-hat') ? ['graft-hat'] : [])],
            },
          }
        : look === 'winter'
          ? undefined
          : base;
    p = spec
      ? loader
          .loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`)
          .then(async (gltf) => {
            const inner = gltf.scene;
            if (spec.rotate) inner.rotation.y = (spec.rotate * Math.PI) / 180;
            inner.updateMatrixWorld(true);
            for (const g of spec.graft ?? []) {
              const donor = await loadRaw(g.from);
              if (donor) graftPart(inner, donor, g);
            }
            const box = new THREE.Box3().setFromObject(inner);
            const size = box.getSize(new THREE.Vector3());
            const s = spec.height ? spec.height / Math.max(size.y, 1e-4) : (spec.width ?? 1) / Math.max(size.x, size.z, 1e-4);
            const centre = box.getCenter(new THREE.Vector3());
            inner.position.set(-centre.x, -box.min.y, -centre.z);
            const scene = new THREE.Group();
            const scaled = new THREE.Group();
            scaled.scale.setScalar(s);
            scaled.add(inner);
            scene.add(scaled);
            // Before merging (the parts lose their names): where a rider sits, the hair colour.
            const seat = saddleSeat(scene, inner);
            const hair = averageColour(inner, /hair/i);
            mergeSkinned(inner, spec.recolor ?? {}, spec.parts ?? {}, spec.hide ?? []);
            inner.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
              if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
              m.castShadow = true;
              m.frustumCulled = false;
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              const out = mats.map((mat) => {
                const c = (mat as THREE.MeshStandardMaterial).clone();
                c.flatShading = true;
                if (spec.tint) c.color.multiply(new THREE.Color(spec.tint).multiplyScalar(2.2));
                return c;
              });
              m.material = Array.isArray(m.material) ? out : out[0];
            });
            // A wagon's driver sits on the front of the box (the wagon faces +z).
            const wagonSeat = key.startsWith('cart.') ? { bone: '', at: new THREE.Vector3(0, size.y * s * 0.66, size.z * s * 0.17) } : undefined;
            const model: LifeModel = { scene, clips: gltf.animations, gait: {}, seat: seat ?? wagonSeat };
            for (const clip of gltf.animations) model.gait[clip.name] = measureGait(model, clip);
            if (key.startsWith('person.')) model.person = { ...measureBody(scene, s, spec.height ?? size.y * s, !!spec.parts?.hat?.length), hair };
            return model;
          })
          .catch(() => null)
      : Promise.resolve(null);
    cache.set(id, p);
  }
  return p;
}

/** Whether a model has its own winter look (ModelSpec.winter). */
export function hasWinterLook(key: string): boolean {
  return !!MODELS[key]?.winter;
}

/** One animated copy of a model. */
export interface Actor {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  /** Plays a clip by name ('Walk', 'Idle', 'Run'), cross-fading from the current one. */
  play: (name: string, speed?: number) => void;
  /** Plays Walk or Run so the feet match a ground speed (units a second; 0 = Idle). */
  move: (groundSpeed: number) => void;
  /** The skeleton's bones by name (Hips, Spine, RightArm, Head...). */
  bones: Map<string, THREE.Object3D>;
  model: LifeModel;
  /** Characters: coat colour (null = the model's own), hat hidden, hat raised (scene units). */
  dress: (top: string | null, hatOff: boolean, hatLift: number) => void;
  /**
   * Advances the clips by dt, first undoing last frame's pose (`posePerson`). The mixer only writes a
   * bone when the clip's value changed, so a posed bone that the clip holds still would otherwise
   * keep turning further every frame. Always use this instead of `mixer.update`.
   */
  update: (dt: number) => void;
  /** Bones `posePerson` turned this frame, with the clip's rotation to put back. */
  posed: { bone: THREE.Object3D; was: THREE.Quaternion }[];
}

export function makeActor(model: LifeModel): Actor {
  const root = cloneSkinned(model.scene);
  const bones = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o);
  });
  // Characters: each gets its own copy of the shared shader's settings (coat colour, hat).
  let look: PersonLook | null = null;
  if (model.person) {
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.geometry.attributes.part && !look) {
        look = personMaterial();
        m.material = look.material;
      }
    });
  }
  const personLook = look as PersonLook | null;
  const mixer = model.clips.length ? new THREE.AnimationMixer(root) : null;
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of model.clips) if (mixer) actions.set(clip.name, mixer.clipAction(clip));
  let current: THREE.AnimationAction | null = null;
  const play = (name: string, speed = 1) => {
    const next = actions.get(name) ?? actions.get('Idle') ?? null;
    if (!next) return;
    next.timeScale = speed;
    if (next === current) return;
    next.reset().play();
    if (current) next.crossFadeFrom(current, 0.25, false);
    current = next;
  };
  const walk = model.gait.Walk || 0;
  const run = model.gait.Run || 0;
  const posed: { bone: THREE.Object3D; was: THREE.Quaternion }[] = [];
  return {
    root,
    mixer,
    bones,
    model,
    posed,
    update: (dt) => {
      for (const p of posed) p.bone.quaternion.copy(p.was);
      posed.length = 0;
      mixer?.update(dt);
    },
    dress: (top, hatOff, hatLift) => {
      if (!personLook) return;
      const u = personLook.uniforms;
      u.uTopOn.value = top ? 1 : 0;
      if (top) u.uTop.value.set(top);
      u.uHatOff.value = hatOff ? 1 : 0;
      u.uHatLift.value = model.person ? hatLift / model.person.scale : 0;
    },
    play,
    move: (v) => {
      if (v < 0.02 || !walk) return play('Idle');
      // Whichever clip needs the smaller change of pace (walk below the geometric mean of the two
      // clip speeds, run above it); the clip's speed then follows the ground speed.
      const useRun = run > 0 && v > Math.sqrt(walk * run);
      play(useRun ? 'Run' : 'Walk', Math.min(3, Math.max(0.3, v / (useRun ? run : walk))));
    },
  };
}

/** Rest-pose world position of a skinned mesh's vertex. */
function restPosition(mesh: THREE.SkinnedMesh, i: number, out: THREE.Vector3, m4: THREE.Matrix4, tmp: THREE.Vector3): THREE.Vector3 {
  const g = mesh.geometry;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  tmp.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mesh.bindMatrix);
  const rest = tmp.clone();
  out.set(0, 0, 0);
  let total = 0;
  for (let k = 0; k < 4; k++) {
    const w = sw.getComponent(i, k);
    const bi = Math.round(si.getComponent(i, k));
    const b = mesh.skeleton.bones[bi];
    const inv = mesh.skeleton.boneInverses[bi];
    if (!w || !b || !inv) continue;
    out.addScaledVector(tmp.copy(rest).applyMatrix4(m4.multiplyMatrices(b.matrixWorld, inv)), w);
    total += w;
  }
  return total > 0 ? out.multiplyScalar(1 / total) : out.copy(rest).applyMatrix4(mesh.matrixWorld);
}

/** The box round a model's head and hair (rest pose): vertices of the body and hair carried mostly by the Head bone. */
function headBox(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const tmp = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !(m.name === 'body' || /hair/.test(m.name))) return;
    const head = m.skeleton.bones.findIndex((b) => b.name === 'Head');
    const g = m.geometry;
    for (let i = 0; i < g.attributes.position.count; i++) {
      let hw = 0;
      for (let k = 0; k < 4; k++) if (Math.round(g.attributes.skinIndex.getComponent(i, k)) === head) hw += g.attributes.skinWeight.getComponent(i, k);
      if (hw > 0.6) box.expandByPoint(restPosition(m, i, v, m4, tmp));
    }
  });
  return box;
}

/**
 * Fits grafted headwear (world positions in `pos`, already carried to the wearer's Head bone) to the
 * wearer: heads and hair differ in size between models, so it is scaled by the ratio of the two
 * head-and-hair boxes (width and depth) about the head's centre, and its height kept relative to the top of the head.
 */
function fitToHead(root: THREE.Object3D, donor: THREE.Object3D, hostBones: THREE.Bone[], hostIndex: Map<string, number>, pos: Float32Array, n: number): void {
  const hb = headBox(root);
  const db = headBox(donor);
  const dHead = donor.getObjectByName('Head');
  const hHead = hostBones[hostIndex.get('Head') ?? -1];
  if (hb.isEmpty() || db.isEmpty() || !dHead || !hHead) return;
  const hs = hb.getSize(new THREE.Vector3());
  const ds = db.getSize(new THREE.Vector3());
  const s = (hs.x / ds.x + hs.z / ds.z) / 2;
  // The donor's head box carried to the wearer's Head bone (where the headwear now sits).
  const carry = new THREE.Matrix4().multiplyMatrices(hHead.matrixWorld, dHead.matrixWorld.clone().invert());
  const dCentre = db.getCenter(new THREE.Vector3()).applyMatrix4(carry);
  const dTop = new THREE.Vector3(0, db.max.y, 0).add(new THREE.Vector3(db.getCenter(new THREE.Vector3()).x, 0, db.getCenter(new THREE.Vector3()).z)).applyMatrix4(carry).y;
  const hCentre = hb.getCenter(new THREE.Vector3());
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    pos[i * 3] = hCentre.x + (x - dCentre.x) * s;
    pos[i * 3 + 2] = hCentre.z + (z - dCentre.z) * s;
    pos[i * 3 + 1] = hb.max.y + (y - dTop) * s;
  }
}

/** How far above the ankle bone a grafted skirt's hem ends (metres, model scale). */
const GRAFT_HEM_ABOVE_FOOT = 0.03;
/** Least share of a vertex's weight on the hips and legs for it to stay in a skirt (sleeves go). */
const GRAFT_SKIRT_SHARE = 0.6;
const GRAFT_SKIRT_BONES = new Set(['Hips', 'Spine', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg']);

/**
 * Puts a part of another base-family model on this one (see ModelSpec.graft). Base-family bodies
 * share bone names but not proportions, so each vertex is carried by its bones: its rest position
 * in the donor, taken into each weighted bone's space and back out of the same bone in this model.
 * The result is skinned to this model's skeleton, so the merge joins it like the model's own parts.
 */
function graftPart(root: THREE.Object3D, donor: THREE.Object3D, g: Graft): void {
  let host: THREE.SkinnedMesh | undefined;
  root.traverse((o) => {
    if (!host && (o as THREE.SkinnedMesh).isSkinnedMesh) host = o as THREE.SkinnedMesh;
  });
  const src = donor.getObjectByName(g.part) as THREE.SkinnedMesh | undefined;
  if (!host || !src?.isSkinnedMesh) return;
  const hostBones = host.skeleton.bones;
  const hostIndex = new Map(hostBones.map((b, i) => [b.name, i]));
  const dBones = src.skeleton.bones;
  const dInv = src.skeleton.boneInverses;
  const shape = src.geometry.clone();
  if (g.inflate && !shape.attributes.normal) shape.computeVertexNormals();
  const geo = shape.index ? shape.toNonIndexed() : shape;
  const n = geo.attributes.position.count;
  const nrm = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  // Host rest space: world = hips' world × its inverse bind × bind matrix × position.
  const toHost = new THREE.Matrix4().multiplyMatrices(hostBones[0].matrixWorld, host.skeleton.boneInverses[0]).multiply(host.bindMatrix).invert();
  const hipsY = (donor.getObjectByName('Hips') as THREE.Object3D | undefined)?.getWorldPosition(new THREE.Vector3()).y ?? 0;
  const skirt = g.waist !== undefined;
  const pos = new Float32Array(n * 3);
  const idx = new Uint16Array(n * 4);
  const wts = new Float32Array(n * 4);
  const keepV = new Uint8Array(n);
  const rest = new THREE.Vector3();
  const world = new THREE.Vector3();
  const one = new THREE.Vector3();
  const out = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    rest.fromBufferAttribute(geo.attributes.position, i).applyMatrix4(src.bindMatrix);
    world.set(0, 0, 0);
    out.set(0, 0, 0);
    let total = 0;
    let all = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      const b = dBones[Math.round(si.getComponent(i, k))];
      const inv = dInv[Math.round(si.getComponent(i, k))];
      const hi = b ? hostIndex.get(b.name) : undefined;
      if (!w || !b || !inv || hi === undefined) continue;
      m4.multiplyMatrices(b.matrixWorld, inv);
      one.copy(rest).applyMatrix4(m4);
      world.addScaledVector(one, w);
      all += w;
      // A skirt follows only the hips and legs (a little weight on the hands would stretch it up the arm);
      // clothes other than headwear do not follow the head (a collar would be pulled out where heads differ).
      if (skirt && !GRAFT_SKIRT_BONES.has(b.name)) continue;
      if (!g.head && b.name === 'Head' && w < 0.999) continue;
      // Into the donor bone's space, out of the host's bone of the same name.
      one.applyMatrix4(m4.copy(b.matrixWorld).invert()).applyMatrix4(hostBones[hi].matrixWorld);
      out.addScaledVector(one, w);
      idx[i * 4 + k] = hi;
      wts[i * 4 + k] = w;
      total += w;
    }
    if (all > 0) world.multiplyScalar(1 / all);
    if (total > 0) {
      out.multiplyScalar(1 / total);
      for (let k = 0; k < 4; k++) wts[i * 4 + k] /= total;
    }
    if (g.inflate && geo.attributes.normal) {
      // The normal turned as the vertex's first bone turns it (rest pose), then pushed out.
      const b0 = Math.round(si.getComponent(i, 0));
      if (dBones[b0] && dInv[b0]) {
        nm.getNormalMatrix(m4.multiplyMatrices(dBones[b0].matrixWorld, dInv[b0]).multiply(src.bindMatrix));
        nrm.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(nm).normalize();
        out.addScaledVector(nrm, g.inflate);
      }
    }
    pos.set([out.x, out.y, out.z], i * 3);
    keepV[i] = total > 0 && (!skirt || (world.y < hipsY + (g.waist ?? 0) && total >= GRAFT_SKIRT_SHARE * all)) ? 1 : 0;
  }
  const keep: number[] = [];
  for (let t = 0; t < n; t += 3) if (keepV[t] && keepV[t + 1] && keepV[t + 2]) keep.push(t, t + 1, t + 2);
  if (!keep.length) return;
  // A skirt reaches the host's ankles (the donor's may end higher on longer legs): stretched down
  // from the waist so its hem sits just above the feet.
  if (g.waist !== undefined) {
    const foot = hostBones[hostIndex.get('LeftFoot') ?? 0].getWorldPosition(new THREE.Vector3()).y;
    let top = -Infinity;
    let hem = Infinity;
    for (const v of keep) {
      top = Math.max(top, pos[v * 3 + 1]);
      hem = Math.min(hem, pos[v * 3 + 1]);
    }
    const want = foot + GRAFT_HEM_ABOVE_FOOT;
    if (hem > want && top > hem) {
      const k = (top - want) / (top - hem);
      for (let i = 0; i < n; i++) pos[i * 3 + 1] = top - (top - pos[i * 3 + 1]) * k;
    }
    if (g.taper !== undefined || g.flare !== undefined) {
      const taper = g.taper ?? 1;
      const flare = g.flare ?? 1;
      const hips = hostBones[0].getWorldPosition(new THREE.Vector3());
      const knee = hostBones[hostIndex.get('LeftLeg') ?? 0].getWorldPosition(new THREE.Vector3()).y;
      const mid = Math.max((top - knee) * 0.5, 1e-4);
      const rest = Math.max(top - Math.min(hem, want) - mid, 1e-4);
      for (let i = 0; i < n; i++) {
        const d = Math.max(0, top - pos[i * 3 + 1]);
        const s = d < mid ? taper + (1 - taper) * (d / mid) : 1 + (flare - 1) * Math.min(1, (d - mid) / rest);
        pos[i * 3] = hips.x + (pos[i * 3] - hips.x) * s;
        pos[i * 3 + 2] = hips.z + (pos[i * 3 + 2] - hips.z) * s;
      }
    }
  }
  if (g.head) fitToHead(root, donor, hostBones, hostIndex, pos, n);
  const p3 = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p3.fromArray(pos, i * 3).applyMatrix4(toHost);
    p3.toArray(pos, i * 3);
  }
  const out3 = new THREE.BufferGeometry();
  const pick = (a: ArrayLike<number>, size: number, Ctor: Float32ArrayConstructor | Uint16ArrayConstructor) => {
    const arr = new Ctor(keep.length * size);
    keep.forEach((v, j) => {
      for (let c = 0; c < size; c++) arr[j * size + c] = a[v * size + c];
    });
    return arr;
  };
  out3.setAttribute('position', new THREE.BufferAttribute(pick(pos, 3, Float32Array), 3));
  out3.setAttribute('skinIndex', new THREE.BufferAttribute(pick(idx, 4, Uint16Array), 4));
  out3.setAttribute('skinWeight', new THREE.BufferAttribute(pick(wts, 4, Float32Array), 4));
  const mesh = new THREE.SkinnedMesh(out3, new THREE.MeshStandardMaterial({ color: '#555' }));
  mesh.name = g.name;
  mesh.bind(host.skeleton, host.bindMatrix);
  host.parent?.add(mesh);
}

/**
 * Joins a character's skinned meshes (Polyfork characters come as several parts, each with its own
 * skin over the same bones) into one, so a person is one draw call. Material colours are baked into
 * vertex colours; `recolor` gives a part (by node name) a new colour, e.g. the NWMP's red serge coat.
 * Left as it is if the parts do not share the same bones.
 */
function mergeSkinned(root: THREE.Object3D, recolor: Record<string, string>, roles: { top?: string[]; hat?: string[] }, hide: string[]): void {
  const all: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) all.push(o as THREE.SkinnedMesh);
  });
  for (const p of all) if (hide.includes(p.name)) p.visible = false;
  const parts = all.filter((p) => !hide.includes(p.name));
  if (parts.length < 2) return;
  const bones = parts[0].skeleton.bones;
  const same = parts.every((p) => p.skeleton.bones.length === bones.length && p.skeleton.bones.every((b, i) => b === bones[i]) && p.bindMatrix.equals(parts[0].bindMatrix));
  if (!same) return;
  // Compressed models quantise each part's positions differently and fold the dequantisation into
  // that skin's inverse bind matrices; bring every part into the first part's space.
  const ref = parts[0].skeleton.boneInverses[0].clone().invert();
  const geos = parts.map((p) => {
    const src = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    const n = src.attributes.position.count;
    const g = new THREE.BufferGeometry();
    const rel = ref.clone().multiply(p.skeleton.boneInverses[0]);
    const pos = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(rel);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const idx = new Uint16Array(n * 4);
    const wts = new Float32Array(n * 4);
    const si = src.attributes.skinIndex;
    const sw = src.attributes.skinWeight;
    for (let i = 0; i < n; i++) {
      idx.set([si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], i * 4);
      wts.set([sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)], i * 4);
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(wts, 4));
    // Vertex colour × material colour, baked.
    const own = recolor[p.name];
    const mc = own ? new THREE.Color(own) : (((Array.isArray(p.material) ? p.material[0] : p.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color('#999'));
    const sc = own ? undefined : src.attributes.color;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(sc ? [sc.getX(i) * mc.r, sc.getY(i) * mc.g, sc.getZ(i) * mc.b] : [mc.r, mc.g, mc.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // Which part each vertex belongs to: 0 body, 1 top (takes the winter coat colour), 2 hat.
    const role = roles.hat?.includes(p.name) ? PART_HAT : roles.top?.includes(p.name) ? PART_TOP : 0;
    g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(role), 1));
    return g;
  });
  const merged = mergeGeometries(geos);
  if (!merged) return;
  merged.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.bind(parts[0].skeleton, parts[0].bindMatrix);
  parts[0].parent?.add(mesh);
  // Polyfork characters keep their bones under the body mesh: an empty node with the same transform
  // takes each part's place, so the bones keep the space their animation tracks are written in.
  for (const p of all) {
    const kids = p.children.filter((c) => !all.includes(c as THREE.SkinnedMesh));
    if (kids.length) {
      const holder = new THREE.Object3D();
      holder.name = p.name;
      holder.position.copy(p.position);
      holder.quaternion.copy(p.quaternion);
      holder.scale.copy(p.scale);
      p.parent?.add(holder);
      for (const c of kids) holder.add(c);
    }
    p.parent?.remove(p);
  }
}

/**
 * How fast a clip carries the body over the ground: the feet's backward speed (relative to the
 * body) while they are planted, measured over one loop. Playing the clip at movingSpeed / gait
 * keeps the feet from sliding.
 */
function measureGait(model: Pick<LifeModel, 'scene'>, clip: THREE.AnimationClip): number {
  const root = cloneSkinned(model.scene);
  const feet = footContacts(root);
  if (!feet.length || clip.duration <= 0) return 0;
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const steps = 72;
  const dt = clip.duration / steps;
  const track = feet.map(() => [] as { y: number; z: number }[]);
  const v = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    mixer.setTime(i * dt);
    root.updateMatrixWorld(true);
    feet.forEach((f, k) => {
      contactPoint(f, v);
      track[k].push({ y: v.y, z: v.z });
    });
  }
  const speeds: number[] = [];
  for (const samples of track) {
    const ys = samples.map((s) => s.y);
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const band = lo + (hi - lo) * 0.2;
    for (let i = 1; i < samples.length; i++) {
      if (samples[i].y <= band && samples[i - 1].y <= band) {
        const back = (samples[i - 1].z - samples[i].z) / dt;
        if (back > 0) speeds.push(back);
      }
    }
  }
  mixer.stopAllAction();
  if (!speeds.length) return 0;
  speeds.sort((a, b) => a - b);
  return speeds[Math.floor(speeds.length / 2)];
}

/** Ground speed (m/s, in the scene's own scale) at which `clip` plays without the feet sliding. */
export function gaitSpeedOf(scene: THREE.Object3D, clip: THREE.AnimationClip): number {
  return measureGait({ scene: scene as THREE.Group }, clip);
}

/** Each foot bone with its toe bone (if the rig has one): the lower of the two touches the ground. */
export interface FootContact {
  foot: THREE.Object3D;
  toe: THREE.Object3D | null;
}

export function footContacts(root: THREE.Object3D): FootContact[] {
  const out: FootContact[] = [];
  root.traverse((o) => {
    if (!/foot$/i.test(o.name) || /toe/i.test(o.name)) return;
    let toe: THREE.Object3D | null = null;
    o.traverse((c) => {
      if (!toe && c !== o && /toe/i.test(c.name)) toe = c;
    });
    out.push({ foot: o, toe });
  });
  return out;
}

const TOE = new THREE.Vector3();
/** Where a foot meets the ground: the lower of its ankle and toe (world space). */
export function contactPoint(f: FootContact, out: THREE.Vector3): THREE.Vector3 {
  f.foot.getWorldPosition(out);
  if (f.toe) {
    f.toe.getWorldPosition(TOE);
    if (TOE.y < out.y) out.copy(TOE);
  }
  return out;
}

/**
 * How fast an actor is really moving over the ground (units a second, smoothed), from where it was
 * last frame, so its Walk / Run clip can be played at the pace that keeps its feet from sliding.
 */
const lastSeen = new WeakMap<Actor, { x: number; z: number; v: number }>();
export function groundSpeed(actor: Actor, x: number, z: number, dt: number): number {
  const prev = lastSeen.get(actor);
  if (!prev || dt <= 0) {
    lastSeen.set(actor, { x, z, v: 0 });
    return 0;
  }
  const step = Math.hypot(x - prev.x, z - prev.z);
  // A jump (respawn, a turn at a trail's end teleporting the team) is not movement.
  const raw = step > 2 ? 0 : step / dt;
  prev.v += (raw - prev.v) * Math.min(1, dt * 6);
  prev.x = x;
  prev.z = z;
  return prev.v < 0.02 ? 0 : prev.v;
}

/**
 * Which character model each person wears (always the same for the same person). Women and men
 * share most jobs; in 1875 the Mounted Police, the mail rider, the blacksmith and the doctor were
 * men, and the laundress and the cook are women here.
 */
export function personKey(spec: NpcSpec, era = 'fort'): string {
  const fort = spec.look ?? fortKey(spec);
  if (era === 'fort') return fort;
  // Railway Era (1883–): the railway's people in uniform, the town in 1880s dress; the Mounted
  // Police, farmers, children and the elderly keep their look.
  switch (spec.job) {
    case 'station_master':
    case 'porter':
      return 'person.railway.official';
    case 'telegraph_operator':
      return 'person.railway.clerk';
    case 'shopkeeper':
      return 'person.railway.shopkeeper';
  }
  if (fort === 'person.man' || (fort === 'person.settler' && spec.job !== 'mail_rider')) return 'person.railway.man';
  if (fort === 'person.settler.f') return 'person.railway.woman';
  return fort;
}

/** Does their model wear a hat with a brim (one the wind can take)? Caps, headscarves and bare heads do not count. */
export const wearsHat = (spec: NpcSpec, era = 'fort'): boolean => !!MODELS[personKey(spec, era)]?.parts?.hat?.includes('garment-hat');

function fortKey(spec: NpcSpec): string {
  // A second draw from the seed, so being a woman does not follow other seed-based choices.
  const woman = (spec.seed * 7919) % 1 < 0.5;
  if (spec.age === 'kid') return woman ? 'person.child.f' : 'person.child';
  switch (spec.job) {
    case 'nwmp':
      return 'person.officer';
    case 'mail_rider':
      return 'person.settler';
    case 'blacksmith':
      return 'person.man';
    case 'doctor':
      return 'person.elder';
    case 'cook':
    case 'laundress':
      return 'person.woman';
    case 'farmer':
      return woman ? 'person.farmer.f' : 'person.farmer';
    case 'elder':
      return woman ? 'person.elder.f' : 'person.elder';
    case 'trader':
      return woman ? townWomanKey(spec) : 'person.settler';
    case 'teacher':
      return woman ? 'person.woman' : 'person.man';
    default:
      return woman ? townWomanKey(spec) : spec.seed < 0.5 ? 'person.man' : 'person.settler';
  }
}

/** The town's women in three looks (settler dress, coat, young woman), by a third draw from the seed. */
function townWomanKey(spec: NpcSpec): string {
  const r = (spec.seed * 104729) % 1;
  return r < 1 / 3 ? 'person.settler.f' : r < 2 / 3 ? 'person.townwoman' : 'person.youngwoman';
}
export const PERSON_KEYS = ['person.child', 'person.child.f', 'person.officer', 'person.farmer', 'person.farmer.f', 'person.woman', 'person.elder', 'person.elder.f', 'person.settler', 'person.settler.f', 'person.townwoman', 'person.youngwoman', 'person.man'];
/** Extra character models of the Railway Era. */
export const RAILWAY_PERSON_KEYS = ['person.railway.man', 'person.railway.official', 'person.railway.clerk', 'person.railway.woman', 'person.railway.shopkeeper'];

// --- characters: parts, look and pose -----------------------------------------------------------------

const PART_TOP = 1;
const PART_HAT = 2;

interface PersonLook {
  material: THREE.MeshStandardMaterial;
  uniforms: { uTop: { value: THREE.Color }; uTopOn: { value: number }; uHatOff: { value: number }; uHatLift: { value: number } };
}

/**
 * A character's material: vertex colours as modelled, except the `top` part can take another colour
 * (winter coats) and the `hat` part can be hidden (a toque instead, or blown off by a chinook) or
 * raised (tipping it). One shader program for everyone; each person has their own uniforms.
 */
function personMaterial(): PersonLook {
  const uniforms = { uTop: { value: new THREE.Color() }, uTopOn: { value: 0 }, uHatOff: { value: 0 }, uHatLift: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      'attribute float part;\nuniform vec3 uTop;\nuniform float uTopOn;\nuniform float uHatOff;\nuniform float uHatLift;\n' +
      shader.vertexShader
        .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR\n  if (part > 0.5 && part < 1.5 && uTopOn > 0.5) vColor.rgb = uTop;\n#endif')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  if (part > 1.5) { transformed.y += uHatLift; transformed *= 1.0 - uHatOff; }');
  };
  material.customProgramCacheKey = () => 'person-look-1';
  return { material, uniforms };
}

/** Rest-pose measures of a character (scene units). */
function measureBody(scene: THREE.Object3D, scale: number, height: number, hasHat: boolean): Omit<PersonBody, 'hair'> {
  scene.updateMatrixWorld(true);
  const at = (name: string) => {
    const b = scene.getObjectByName(name);
    return b ? b.getWorldPosition(new THREE.Vector3()) : null;
  };
  const head = at('Head');
  const hips = at('Hips');
  const upLeg = at('LeftUpLeg');
  const knee = at('LeftLeg');
  return {
    scale,
    headTop: head ? Math.max(0.05, height - head.y) : height * 0.12,
    hips: hips?.y ?? height * 0.5,
    thigh: upLeg && knee ? upLeg.distanceTo(knee) : height * 0.24,
    hasHat,
  };
}

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const _rootQ = new THREE.Quaternion();
const _parentQ = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _axis = new THREE.Vector3();

/** Turns a bone about one of the character's own axes (x left, y up, z forward), whatever the rig's bone axes are. */
function turn(actor: Actor, name: string, axis: THREE.Vector3, angle: number): void {
  const bone = actor.bones.get(name);
  if (!bone || !angle || !bone.parent) return;
  if (!actor.posed.some((p) => p.bone === bone)) actor.posed.push({ bone, was: bone.quaternion.clone() });
  bone.parent.getWorldQuaternion(_parentQ);
  _axis.copy(axis).applyQuaternion(_rootQ).applyQuaternion(_parentQ.invert()).normalize();
  bone.quaternion.premultiply(_turn.setFromAxisAngle(_axis, angle));
  bone.updateMatrixWorld(true);
}

const ARM_BONES = ['RightArm', 'LeftArm', 'RightForeArm', 'LeftForeArm'];
const armRest = new WeakMap<LifeModel, Map<string, THREE.Quaternion>>();
/** Takes the arms out of the walk's swing: they hang as at the start of the Idle clip (hands full). */
function steadyArms(actor: Actor): void {
  let rest = armRest.get(actor.model);
  if (!rest) {
    rest = new Map();
    const idle = actor.model.clips.find((c) => c.name === 'Idle');
    for (const name of ARM_BONES) {
      const track = idle?.tracks.find((t) => t.name === `${name}.quaternion`);
      if (track) rest.set(name, new THREE.Quaternion().fromArray(track.values as unknown as number[]));
    }
    armRest.set(actor.model, rest);
  }
  for (const [name, q] of rest) {
    const bone = actor.bones.get(name);
    if (!bone) continue;
    if (!actor.posed.some((p) => p.bone === bone)) actor.posed.push({ bone, was: bone.quaternion.clone() });
    bone.quaternion.copy(q);
  }
}

/**
 * Lays a body pose (personPose.ts) over the clip just played: call after `actor.update(dt)`, every
 * frame (a frame without it leaves the clip's own pose, since `update` undoes the last one).
 * Angles are relative to the clip's pose; the arms' rest is the clip's own hang.
 */
export function posePerson(actor: Actor, p: BodyPose): void {
  if (p.steady) steadyArms(actor);
  actor.root.updateMatrixWorld(true);
  actor.root.getWorldQuaternion(_rootQ);
  turn(actor, 'Spine', AXIS_X, p.lean);
  turn(actor, 'Spine', AXIS_Y, p.twist);
  turn(actor, 'RightArm', AXIS_X, p.armR);
  turn(actor, 'LeftArm', AXIS_X, p.armL);
  turn(actor, 'RightArm', AXIS_Z, p.armSideR - REST.armSideR);
  turn(actor, 'LeftArm', AXIS_Z, p.armSideL - REST.armSideL);
  turn(actor, 'RightForeArm', AXIS_X, p.foreR);
  turn(actor, 'LeftForeArm', AXIS_X, p.foreL);
  turn(actor, 'LeftUpLeg', AXIS_X, p.legL);
  turn(actor, 'RightUpLeg', AXIS_X, p.legR);
  turn(actor, 'LeftLeg', AXIS_X, p.knee);
  turn(actor, 'RightLeg', AXIS_X, p.knee);
  turn(actor, 'Head', AXIS_X, p.nod);
  turn(actor, 'LeftUpLeg', AXIS_Z, p.legSpread);
  turn(actor, 'RightUpLeg', AXIS_Z, -p.legSpread);
}

/** How far a sitting character drops so its hips rest on the elder's bench (seat top 0.19). */
export const sitDrop = (body: PersonBody): number => Math.max(0, body.hips - 0.22);

/** World position of a bone (e.g. 'RightHand', 'Head'). */
export function boneAt(actor: Actor, name: string, out: THREE.Vector3): THREE.Vector3 | null {
  const bone = actor.bones.get(name);
  return bone ? bone.getWorldPosition(out) : null;
}

const _shoulder = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _fist = new THREE.Vector3();
const _to = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _swing = new THREE.Quaternion();

/** Turns a bone by a rotation given in world space. */
function swing(actor: Actor, bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  if (!actor.posed.some((p) => p.bone === bone)) actor.posed.push({ bone, was: bone.quaternion.clone() });
  _swing.setFromUnitVectors(from.normalize(), to.normalize());
  bone.parent!.getWorldQuaternion(_parentQ);
  // world turn W on a bone with parent P: local' = P⁻¹ W P local
  bone.quaternion.premultiply(_parentQ).premultiply(_swing).premultiply(_parentQ.invert());
  bone.updateMatrixWorld(true);
}

/** The middle of a closed fist: a little past the wrist, along the forearm. */
function fistAt(hand: THREE.Object3D, elbow: THREE.Vector3, palm: number, out: THREE.Vector3): THREE.Vector3 {
  hand.getWorldPosition(out);
  return out.addScaledVector(_bend.subVectors(out, elbow).normalize(), palm);
}

/**
 * Bends an arm so its fist is at a point in the world (call after `posePerson`), the elbow hanging
 * down and outward; a point out of reach is reached toward. `got` gets where the fist really is.
 */
export function reachHand(actor: Actor, side: 'Left' | 'Right', target: THREE.Vector3, got: THREE.Vector3): void {
  reach(actor, [`${side}Arm`, `${side}ForeArm`, `${side}Hand`], (actor.model.person?.scale ?? 0.6) * 0.07, [side === 'Left' ? 0.5 : -0.5, -1, -0.2], target, got);
}

/** Bends a leg so its ankle is at a point in the world, the knee up (sitting low, as in a canoe). */
export function reachFoot(actor: Actor, side: 'Left' | 'Right', target: THREE.Vector3): void {
  reach(actor, [`${side}UpLeg`, `${side}Leg`, `${side}Foot`], 0, [0, 1, 0.1], target, _ankle);
}

/** Two bones and their tip toward a target; `bendTo` is where the joint between them points (the character's own axes). */
function reach(actor: Actor, bones: [string, string, string], palm: number, bendTo: [number, number, number], target: THREE.Vector3, got: THREE.Vector3): void {
  const upper = actor.bones.get(bones[0]);
  const fore = actor.bones.get(bones[1]);
  const hand = actor.bones.get(bones[2]);
  if (!upper || !fore || !hand) return;
  const goal = target.clone();
  upper.getWorldPosition(_shoulder);
  fore.getWorldPosition(_elbow);
  fistAt(hand, _elbow, palm, _fist);
  const a = _shoulder.distanceTo(_elbow);
  const b = _elbow.distanceTo(_fist);
  _to.subVectors(goal, _shoulder);
  const d = Math.min(Math.max(_to.length(), Math.abs(a - b) * 1.05 + 1e-3), (a + b) * 0.995);
  _to.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const away = Math.sqrt(Math.max(0, a * a - along * along));
  actor.root.getWorldQuaternion(_rootQ);
  const hint = new THREE.Vector3(...bendTo).applyQuaternion(_rootQ);
  hint.addScaledVector(_to, -hint.dot(_to)).normalize();
  const bent = _shoulder.clone().addScaledVector(_to, along).addScaledVector(hint, away);
  const end = _shoulder.clone().addScaledVector(_to, d);
  swing(actor, upper, _elbow.clone().sub(_shoulder), bent.sub(_shoulder));
  fore.getWorldPosition(_elbow);
  fistAt(hand, _elbow, palm, _fist);
  swing(actor, fore, _fist.clone().sub(_elbow), end.sub(_elbow));
  fore.getWorldPosition(_elbow);
  fistAt(hand, _elbow, palm, got);
}

/** The top middle of a saddle (part `attach-saddle-mesh`), in the Spine bone's own space; null if no saddle. */
function saddleSeat(scene: THREE.Object3D, inner: THREE.Object3D): LifeModel['seat'] {
  const saddle = inner.getObjectByName('attach-saddle-mesh');
  const spine = inner.getObjectByName('Spine');
  if (!saddle || !spine) return undefined;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(saddle);
  const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
  return { bone: 'Spine', at: spine.worldToLocal(top) };
}

/** Average vertex × material colour of the meshes whose names match (e.g. the hair parts). */
function averageColour(root: THREE.Object3D, name: RegExp): string {
  const sum = new THREE.Color(0, 0, 0);
  let n = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !name.test(m.name)) return;
    const base = ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
    const c = m.geometry.attributes.color;
    const count = m.geometry.attributes.position.count;
    for (let i = 0; i < count; i += 7) {
      sum.r += (c ? c.getX(i) : 1) * base.r;
      sum.g += (c ? c.getY(i) : 1) * base.g;
      sum.b += (c ? c.getZ(i) : 1) * base.b;
      n++;
    }
  });
  return n ? new THREE.Color(sum.r / n, sum.g / n, sum.b / n).getHexString().replace(/^/, '#') : '#4a3424';
}

// --- parts carried over from other models (same Polyfork base body) ---------------------------------

const rawCache = new Map<string, Promise<THREE.Group | null>>();
function loadRaw(key: string): Promise<THREE.Group | null> {
  let p = rawCache.get(key);
  if (!p) {
    p = MODELS[key]
      ? loader
          .loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`)
          .then((g) => {
            g.scene.updateMatrixWorld(true);
            return g.scene;
          })
          .catch(() => null)
      : Promise.resolve(null);
    rawCache.set(key, p);
  }
  return p;
}

/**
 * A part of another base-family character (a beanie, hair, an umbrella in the hand), as a plain
 * mesh in the space of one bone. Base-family characters share one body and rig, so the part sits on
 * any of them when added under the same bone: it is placed as its own model wore it.
 * `colour` repaints it (e.g. the hair colour of the wearer).
 */
const partCache = new Map<string, Promise<THREE.BufferGeometry | null>>();
export function loadPart(key: string, part: string, bone: string): Promise<THREE.BufferGeometry | null> {
  const id = `${key}/${part}/${bone}`;
  let p = partCache.get(id);
  if (!p) {
    p = loadRaw(key).then((scene) => {
      const mesh = scene?.getObjectByName(part) as THREE.SkinnedMesh | undefined;
      const b = scene?.getObjectByName(bone);
      if (!mesh || !b) return null;
      const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const n = src.attributes.position.count;
      const toBone = b.matrixWorld.clone().invert();
      const v = new THREE.Vector3();
      const pos = new Float32Array(n * 3);
      // Skinned at rest (bone world × inverse bind × bind matrix, by weight), then into the bone's
      // space. Done by hand: the compressed skin's joint lists can be shorter than the indices.
      const bones = mesh.isSkinnedMesh ? mesh.skeleton.bones : [];
      const inverses = mesh.isSkinnedMesh ? mesh.skeleton.boneInverses : [];
      const si = src.attributes.skinIndex;
      const sw = src.attributes.skinWeight;
      const rest = new THREE.Vector3();
      const one = new THREE.Vector3();
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        rest.fromBufferAttribute(src.attributes.position, i);
        if (mesh.isSkinnedMesh && si && sw) {
          rest.applyMatrix4(mesh.bindMatrix);
          v.set(0, 0, 0);
          let total = 0;
          for (let k = 0; k < 4; k++) {
            const w = sw.getComponent(i, k);
            const bi = Math.round(si.getComponent(i, k));
            if (!w || !bones[bi] || !inverses[bi]) continue;
            m4.multiplyMatrices(bones[bi].matrixWorld, inverses[bi]);
            v.addScaledVector(one.copy(rest).applyMatrix4(m4), w);
            total += w;
          }
          if (total > 0) v.multiplyScalar(1 / total);
          else v.copy(rest).applyMatrix4(mesh.matrixWorld);
        } else v.copy(rest).applyMatrix4(mesh.matrixWorld);
        v.applyMatrix4(toBone);
        pos.set([v.x, v.y, v.z], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const base = ((Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
      const sc = src.attributes.color;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set(sc ? [sc.getX(i) * base.r, sc.getY(i) * base.g, sc.getZ(i) * base.b] : [base.r, base.g, base.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    });
    partCache.set(id, p);
  }
  return p;
}

/** A whole small model (a tool, a lantern) as one geometry with its colours, sized to `length` along its longest side. */
const propCache = new Map<string, Promise<THREE.BufferGeometry | null>>();
export function loadProp(key: string, length: number): Promise<THREE.BufferGeometry | null> {
  const id = `${key}@${length}`;
  let p = propCache.get(id);
  if (!p) {
    p = loadRaw(key).then((scene) => {
      if (!scene) return null;
      const geos: THREE.BufferGeometry[] = [];
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
        const n = g.attributes.position.count;
        const out = new THREE.BufferGeometry();
        const pos = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) pos.set([g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i)], i * 3);
        out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const base = ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
        const sc = g.attributes.color;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) col.set(sc ? [sc.getX(i) * base.r, sc.getY(i) * base.g, sc.getZ(i) * base.b] : [base.r, base.g, base.b], i * 3);
        out.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geos.push(out);
      });
      const merged = geos.length ? mergeGeometries(geos) : null;
      if (!merged) return null;
      merged.computeBoundingBox();
      const size = merged.boundingBox!.getSize(new THREE.Vector3());
      merged.scale(length / Math.max(size.x, size.y, size.z), length / Math.max(size.x, size.y, size.z), length / Math.max(size.x, size.y, size.z));
      merged.computeVertexNormals();
      return merged;
    });
    propCache.set(id, p);
  }
  return p;
}

const _seat = new THREE.Vector3();
const _seatQ = new THREE.Quaternion();
/**
 * Seats a rider in a horse's saddle this frame (call after the horse's `update`): the rider's hips
 * on the saddle's top, facing the horse's way, bobbing with the horse's back, legs astride.
 */
export function seatAt(horse: Actor, rider: Actor, body: BodyPose, dt: number): boolean {
  const seat = horse.model.seat;
  const bone = seat && (seat.bone ? horse.bones.get(seat.bone) : horse.root);
  const person = rider.model.person;
  if (!seat || !bone || !person) return false;
  horse.root.updateMatrixWorld(true);
  bone.localToWorld(_seat.copy(seat.at));
  horse.root.getWorldQuaternion(_seatQ);
  rider.root.position.set(_seat.x, _seat.y - person.hips * 0.92, _seat.z);
  rider.root.quaternion.copy(_seatQ);
  rider.root.visible = horse.root.visible;
  rider.play('Idle');
  rider.update(dt);
  posePerson(rider, body);
  return true;
}

/** How far a cart's draft horse walks ahead of its wagon (scene units; showcase tab 5, room for the reins). */
export const WAGON_HITCH = 1.98;

/**
 * Leather reins from the wagon seat to the horse's collar (showcase tab 5), added to a wagon actor:
 * two thin straps in the wagon's own space (it faces +z), drawn with it wherever it goes.
 */
export function addReins(wagon: Actor): void {
  if (wagon.root.getObjectByName('reins')) return;
  const reins = new THREE.Group();
  reins.name = 'reins';
  const mat = new THREE.MeshStandardMaterial({ color: '#3d2718', flatShading: true });
  // From the driver's hands, over the horse's rump, along its back to the collar (wagon space, +z ahead).
  const path: [number, number][] = [
    [0.47, 0.72],
    [1.85, 0.95],
    [3.1, 1.02],
  ];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (const x of [-0.14, 0.14])
    for (let i = 0; i + 1 < path.length; i++) {
      a.set(x, path[i][1], path[i][0]);
      b.set(x * (i === 0 ? 1 : 0.8), path[i + 1][1], path[i + 1][0]);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, a.distanceTo(b)), mat);
      strap.position.copy(a).add(b).multiplyScalar(0.5);
      strap.lookAt(strap.position.clone().add(b.clone().sub(a)));
      reins.add(strap);
    }
  wagon.root.add(reins);
}
