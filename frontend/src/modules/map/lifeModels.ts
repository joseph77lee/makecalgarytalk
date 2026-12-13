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
import manifest from './polyforkModels.json';

const MODELS = manifest.models as Record<string, { polyfork: string; width: number; rotate?: number; tint?: string }>;

export interface LifeModel {
  /** The model scaled to its width, standing on y = 0, centred, facing +z. */
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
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
            const s = spec.width / Math.max(size.x, size.z, 1e-4);
            const centre = box.getCenter(new THREE.Vector3());
            inner.position.set(-centre.x, -box.min.y, -centre.z);
            const scene = new THREE.Group();
            const scaled = new THREE.Group();
            scaled.scale.setScalar(s);
            scaled.add(inner);
            scene.add(scaled);
            inner.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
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
            return { scene, clips: gltf.animations };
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
}

export function makeActor(model: LifeModel): Actor {
  const root = cloneSkinned(model.scene);
  const mixer = model.clips.length ? new THREE.AnimationMixer(root) : null;
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of model.clips) if (mixer) actions.set(clip.name, mixer.clipAction(clip));
  let current: THREE.AnimationAction | null = null;
  return {
    root,
    mixer,
    play: (name, speed = 1) => {
      const next = actions.get(name) ?? actions.get('Idle') ?? null;
      if (!next) return;
      next.timeScale = speed;
      if (next === current) return;
      next.reset().play();
      if (current) next.crossFadeFrom(current, 0.25, false);
      current = next;
    },
  };
}
