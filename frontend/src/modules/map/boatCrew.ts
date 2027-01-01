/**
 * The people in the canoes and on the raft (lifeActors.tsx): where they sit or stand, how their hands
 * move through a stroke, and the paddle or pole they really hold. The arms are led by the hands
 * (`reachHand`), so the shaft always runs through both fists.
 *
 * Boat space: x to the left of the bow, y up, z toward the bow, scene units, origin on the water.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Boat } from './lifeSim';
import { boneAt, posePerson, reachFoot, reachHand, type Actor } from './lifeModels';
import { boatPose } from './personPose';

/** Character models of each boat's crew, bow first. */
export const CREW_KEYS: Record<Boat['kind'], readonly string[]> = { canoe: ['person.settler', 'person.man'], raft: ['person.man'] };

/** Each crew member's place: hips (sitting) or feet (standing), and the side they work on (+1 left). */
const PLACES: Record<Boat['kind'], readonly { x: number; y: number; z: number; side: 1 | -1 }[]> = {
  canoe: [
    { x: 0, y: 0.21, z: 0.3, side: 1 },
    { x: 0, y: 0.21, z: -0.58, side: -1 },
  ],
  raft: [{ x: 0.34, y: 0.1, z: -0.1, side: 1 }],
};

export interface Grip {
  /** From the middle of the shoulders, in the person's own space. */
  top: [number, number, number];
  low: [number, number, number];
}

/** Both hands at phase `a` of the stroke: the blade goes back through the water, then comes forward over it. */
export function strokeGrip(kind: Boat['kind'], a: number, side: 1 | -1): Grip {
  const reach = Math.cos(a);
  const out = Math.max(0, -Math.sin(a));
  return kind === 'canoe'
    ? { top: [side * 0.06, -0.02 + out * 0.03, 0.24 + reach * 0.05], low: [side * 0.24, -0.2 + out * 0.09, 0.14 + reach * 0.13] }
    : { top: [side * 0.13, 0.02 + reach * 0.05, 0.25], low: [side * 0.21, -0.2 + reach * 0.05, 0.2] };
}

const tint = (g: THREE.BufferGeometry, hex: string) => {
  const out = g.toNonIndexed();
  out.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = out.attributes.position.count;
  out.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3])), 3));
  return out;
};
const built = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
};

/** Origin at the lower fist, the blade toward -y. */
const paddle = built([
  tint(new THREE.CylinderGeometry(0.014, 0.014, 0.62, 6).translate(0, -0.02, 0), '#b98a52'),
  tint(new THREE.BoxGeometry(0.075, 0.022, 0.022).translate(0, 0.29, 0), '#8a5a32'),
  tint(new THREE.CylinderGeometry(0.055, 0.04, 0.26, 6).scale(1, 1, 0.24).translate(0, -0.42, 0), '#a8743f'),
]);
const pole = built([tint(new THREE.CylinderGeometry(0.016, 0.02, 1.9, 6).translate(0, -0.15, 0), '#b98a52')]);

/** Six logs side by side, two cross logs lashed over them. */
const logs = built([
  ...[0, 1, 2, 3, 4, 5].map((i) => tint(new THREE.CylinderGeometry(0.1, 0.11, 1.75 + (i % 2 ? 0.16 : -0.04) + (i % 3) * 0.05, 7).rotateX(Math.PI / 2).translate((i - 2.5) * 0.2, 0, i % 2 ? 0.04 : -0.03), i % 2 ? '#8a623c' : '#7a5433')),
  ...[-0.6, 0.6].map((z) => tint(new THREE.CylinderGeometry(0.04, 0.04, 1.24, 6).rotateZ(Math.PI / 2).translate(0, 0.125, z), '#a37a4c')),
]);

const wood = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
const shape = (g: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(g, wood);
  m.castShadow = true;
  return m;
};
export const makeRaft = () => shape(logs);
export const makeShaft = (kind: Boat['kind']) => shape(kind === 'canoe' ? paddle : pole);

const _at = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _other = new THREE.Vector3();
const _top = new THREE.Vector3();
const _low = new THREE.Vector3();
const _dir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Puts one of the crew in their place this frame, both hands on the shaft (or one waving after a tap). */
export function placeCrew(boat: Boat, hull: THREE.Object3D, n: number, person: Actor, shaft: THREE.Object3D, dt: number): void {
  const body = person.model.person;
  const place = PLACES[boat.kind][n];
  person.root.visible = shaft.visible = !!body && hull.visible;
  if (!body || !hull.visible) return;
  hull.updateMatrixWorld(true);
  const sitting = boat.kind === 'canoe';
  hull.localToWorld(_at.set(place.x, place.y, place.z));
  person.root.position.set(_at.x, sitting ? _at.y - body.hips : _at.y, _at.z);
  hull.getWorldQuaternion(person.root.quaternion);
  person.play('Idle');
  person.update(dt);
  // Bow and stern keep time, on opposite sides.
  const a = boat.paddle;
  const waving = boat.wave > 0 && n === 0;
  posePerson(person, boatPose(boat.kind, waving ? 0 : a, place.side));
  if (sitting) {
    // Feet on the floor of the hull, inside its sides.
    for (const s of ['Left', 'Right'] as const) reachFoot(person, s, hull.localToWorld(_at.set(s === 'Left' ? 0.05 : -0.05, place.y - 0.06, place.z + 0.25)));
  }
  const q = person.root.quaternion;
  const mid = boneAt(person, 'LeftArm', _mid);
  const other = boneAt(person, 'RightArm', _other);
  if (!mid || !other) return;
  mid.add(other).multiplyScalar(0.5);
  const grip = strokeGrip(boat.kind, waving ? -Math.PI / 2 : a, place.side);
  const world = (v: [number, number, number], out: THREE.Vector3) => out.set(...v).applyQuaternion(q).add(_mid);
  world(grip.top, _top);
  world(grip.low, _low);
  _dir.subVectors(_top, _low).normalize();
  const near = place.side > 0 ? 'Left' : 'Right';
  const far = place.side > 0 ? 'Right' : 'Left';
  reachHand(person, near, _low, _low);
  if (waving) world([-place.side * (0.2 + Math.sin(boat.wave * 9) * 0.07), 0.33, 0.06], _top);
  reachHand(person, far, _top, _top);
  shaft.position.copy(_low);
  shaft.quaternion.setFromUnitVectors(UP, _dir);
}
