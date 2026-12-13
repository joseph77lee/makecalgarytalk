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

const MODELS = manifest.models as Record<string, { polyfork: string; width?: number; height?: number; rotate?: number; tint?: string; recolor?: Record<string, string> }>;

export interface LifeModel {
  /** The model scaled to its width (or height), standing on y = 0, centred, facing +z. */
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
  /** Ground speed of each clip at normal speed (scene units a second), from its feet. */
  gait: Record<string, number>;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<LifeModel | null>>();

/** Loads a life model once (null if it is not there: the caller draws its stand-in). */
export function loadLifeModel(key: string): Promise<LifeModel | null> {
  let p = cache.get(key);
  if (!p) {
    const spec = MODELS[key];
    p = spec
      ? loader
          .loadAsync(`${import.meta.env.BASE_URL}models/${key}.glb`)
          .then((gltf) => {
            const inner = gltf.scene;
            if (spec.rotate) inner.rotation.y = (spec.rotate * Math.PI) / 180;
            inner.updateMatrixWorld(true);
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
            mergeSkinned(inner, spec.recolor ?? {});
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
            const model: LifeModel = { scene, clips: gltf.animations, gait: {} };
            for (const clip of gltf.animations) model.gait[clip.name] = measureGait(model, clip);
            return model;
          })
          .catch(() => null)
      : Promise.resolve(null);
    cache.set(key, p);
  }
  return p;
}

/** One animated copy of a model. */
export interface Actor {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  /** Plays a clip by name ('Walk', 'Idle', 'Run'), cross-fading from the current one. */
  play: (name: string, speed?: number) => void;
  /** Plays Walk or Run so the feet match a ground speed (units a second; 0 = Idle). */
  move: (groundSpeed: number) => void;
}

export function makeActor(model: LifeModel): Actor {
  const root = cloneSkinned(model.scene);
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
  return {
    root,
    mixer,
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

/**
 * Joins a character's skinned meshes (Polyfork characters come as several parts, each with its own
 * skin over the same bones) into one, so a person is one draw call. Material colours are baked into
 * vertex colours; `recolor` gives a part (by node name) a new colour, e.g. the NWMP's red serge coat.
 * Left as it is if the parts do not share the same bones.
 */
function mergeSkinned(root: THREE.Object3D, recolor: Record<string, string>): void {
  const parts: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) parts.push(o as THREE.SkinnedMesh);
  });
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
  for (const p of parts) {
    const kids = p.children.filter((c) => !parts.includes(c as THREE.SkinnedMesh));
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
function measureGait(model: LifeModel, clip: THREE.AnimationClip): number {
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

/** Which character model each person wears (always the same for the same person). */
export function personKey(spec: NpcSpec): string {
  if (spec.age === 'kid') return 'person.child';
  const pickWoman = spec.seed < 0.5;
  switch (spec.job) {
    case 'nwmp':
      return 'person.officer';
    case 'farmer':
      return 'person.farmer';
    case 'elder':
      return pickWoman ? 'person.woman' : 'person.elder';
    case 'cook':
    case 'laundress':
      return 'person.woman';
    case 'trader':
    case 'mail_rider':
      return 'person.settler';
    case 'teacher':
      return pickWoman ? 'person.woman' : 'person.man';
    case 'doctor':
      return 'person.elder';
    default:
      return pickWoman && spec.job !== 'blacksmith' ? 'person.settler' : 'person.man';
  }
}
export const PERSON_KEYS = ['person.child', 'person.officer', 'person.farmer', 'person.woman', 'person.elder', 'person.settler', 'person.man'];
