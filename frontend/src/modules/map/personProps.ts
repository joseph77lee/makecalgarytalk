/**
 * What people hold and wear on top of their character model: the work tool in the right hand, the
 * umbrella over the left hand, the night lantern, and a code-built hat on the head (the winter toque).
 * Placed from the model's own bones after it is posed, so a hammer stays in the hand that swings it.
 * Shared by the map (instanced parts) and the model bench. Geometry is in the code-built rig's
 * units; `PERSON_SCALE` × the person's scale turns it into scene units.
 */
import * as THREE from 'three';
import { boneAt, type Actor } from './lifeModels';
import type { BodyPose } from './personPose';
import type { Work } from './npcSim';

/** People and animals are drawn a little larger than true scale so they read and can be tapped at the default zoom. */
export const PERSON_SCALE = 1.45;

export const PROP_PARTS = {
  hatTop: new THREE.CylinderGeometry(0.07, 0.078, 0.07, 8).translate(0, 0.035, 0),
  hatBrim: new THREE.CylinderGeometry(0.13, 0.13, 0.012, 10),
  umbrella: new THREE.ConeGeometry(0.26, 0.1, 8).translate(0, 0.05, 0),
  stick: new THREE.CylinderGeometry(0.008, 0.008, 0.42, 4).translate(0, -0.21, 0),
  lantern: new THREE.BoxGeometry(0.08, 0.1, 0.08),
  tool: new THREE.BoxGeometry(0.03, 0.18, 0.03).translate(0, -0.09, 0),
};

export interface PropLook {
  heading: number;
  /** The person's scale (spec.scale). */
  scale: number;
  work: Work;
  umbrella: boolean;
  lantern: boolean;
  /** Draw a toque on the head (winter), the model's own hat being hidden. */
  toque: boolean;
}

/** World matrices for each prop this frame (null = not shown). */
export interface PropMatrices {
  tool: THREE.Matrix4 | null;
  umbrella: THREE.Matrix4 | null;
  stick: THREE.Matrix4 | null;
  lantern: THREE.Matrix4 | null;
  toque: THREE.Matrix4 | null;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();

function place(out: THREE.Matrix4, at: THREE.Vector3, heading: number, pitch: number, size: number, stretch = 1): THREE.Matrix4 {
  return out.compose(at, _q.setFromEuler(_e.set(pitch, heading, 0, 'YXZ')), _s.set(size, size * stretch, size));
}

/** Places the props on a posed character (call after `posePerson`). Reuses `out`'s matrices. */
export function propMatrices(actor: Actor, body: BodyPose, look: PropLook, out: PropMatrices): PropMatrices {
  const size = look.scale * PERSON_SCALE;
  const person = actor.model.person;
  // Tool in the right hand: the handle carries on from the forearm, angled forward like a grip
  // (the geometry hangs down from its origin, so pitch 0 = straight down, -π/2 = straight ahead).
  if (body.tool && boneAt(actor, 'RightHand', _p)) {
    const fish = look.work === 'fish';
    out.tool = place(out.tool ?? new THREE.Matrix4(), _p, look.heading, body.armR + body.foreR - (fish ? 0.6 : 0.9), size * 0.8, fish ? 3.5 : 1.3);
  } else out.tool = null;
  // Umbrella held up in the left hand: canopy above the head, shaft down to the hand.
  if (look.umbrella && boneAt(actor, 'LeftHand', _p)) {
    const head = boneAt(actor, 'Head', new THREE.Vector3());
    const top = (head?.y ?? _p.y) + (person?.headTop ?? 0.15) + 0.12 * size;
    const canopy = new THREE.Vector3(_p.x, Math.max(top, _p.y + 0.3 * size), _p.z);
    out.umbrella = place(out.umbrella ?? new THREE.Matrix4(), canopy, look.heading, 0, size);
    const shaft = (canopy.y - _p.y) / (0.42 * size);
    out.stick = place(out.stick ?? new THREE.Matrix4(), canopy, look.heading, 0, size, shaft);
  } else {
    out.umbrella = null;
    out.stick = null;
  }
  // Lantern hanging from the right hand.
  if (look.lantern && boneAt(actor, 'RightHand', _p)) {
    _p.y -= 0.07 * size;
    out.lantern = place(out.lantern ?? new THREE.Matrix4(), _p, look.heading, 0, size);
  } else out.lantern = null;
  // Toque on top of the head.
  if (look.toque && person && boneAt(actor, 'Head', _p)) {
    // Sized to the model's head (the code-built hat was made for the bigger block head).
    _p.y += person.headTop * 0.62;
    out.toque = place(out.toque ?? new THREE.Matrix4(), _p, look.heading, 0, size * 0.62, 1.5);
  } else out.toque = null;
  return out;
}

export const noProps = (): PropMatrices => ({ tool: null, umbrella: null, stick: null, lantern: null, toque: null });
