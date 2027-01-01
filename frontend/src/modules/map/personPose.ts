/**
 * How a person holds their body for each thing they do: work (hammering, chopping, stirring...),
 * reactions to a tap (wave, bow, tip the hat, laugh, jump), chatting, sitting and idling. Pure
 * numbers, shared by the code-built rig and the character models (lifeModels.ts `posePerson`), so
 * both move the same way and the model bench shows exactly what the map shows.
 *
 * Angles are radians about the person's own axes (x to their left, y up, z forward), the same
 * convention as the code-built rig: a negative arm angle swings the arm forward and up, a positive
 * lean bends the upper body forward, a negative leg angle lifts the thigh forward.
 */
import type { Load } from './npcLife';
import type { Reaction, Work } from './npcSim';

export interface BodyPose {
  /** Upper arms forward (negative) or back. */
  armL: number;
  armR: number;
  /** Upper arms out to the side (right arm: negative = out). */
  armSideL: number;
  armSideR: number;
  /** Elbows: negative bends the forearm forward and up. */
  foreL: number;
  foreR: number;
  /** Upper body forward (positive) and twist. */
  lean: number;
  twist: number;
  /** Thighs (negative = forward) and knees (positive = shin back). */
  legL: number;
  legR: number;
  knee: number;
  /** Thighs apart (astride a horse). */
  legSpread: number;
  /** Whole body lifted (jump), scene units at full size. */
  lift: number;
  /** Hat raised off the head (code-built rig only), scene units. */
  hatLift: number;
  /** Head nodded forward (tipping the hat, bowing). */
  nod: number;
  /** A tool in the right hand (which one depends on the work). */
  tool: boolean;
  /** Sitting (on the elder's bench). */
  sit: boolean;
  /** Arms keep this pose while walking (hands full) instead of swinging with the step. */
  steady?: boolean;
}

export const REST: BodyPose = { armL: 0, armR: 0, armSideL: 0.08, armSideR: -0.08, foreL: 0, foreR: 0, lean: 0, twist: 0, legL: 0, legR: 0, knee: 0, legSpread: 0, lift: 0, hatLift: 0, nod: 0, tool: false, sit: false };

const pose = (p: Partial<BodyPose>): BodyPose => ({ ...REST, ...p });

/** Working at their spot (§4a jobs), `t` seconds into it. */
export function workPose(work: Work, t: number): BodyPose {
  switch (work) {
    case 'hammer':
      return pose({ armR: -1.6 + Math.max(0, Math.sin(t * 5)) * 1.4, foreR: -0.5, tool: true, lean: 0.15 });
    case 'chop': {
      const k = Math.abs(Math.sin(t * 3));
      // Both hands together on the axe handle, overhead then down.
      return pose({ armR: -2.4 + k * 2.1, armL: -2.4 + k * 2.1, armSideR: 0.3, armSideL: -0.3, foreR: -0.3, foreL: -0.3, tool: true, lean: 0.1 + k * 0.2 });
    }
    case 'sweep':
    case 'stir':
      return pose({ armR: -0.9, armL: -0.9, foreR: -0.4, foreL: -0.4, twist: Math.sin(t * 3) * 0.35, tool: true });
    case 'carry':
      return pose({ armR: -1.1, armL: -1.1, foreR: -0.9, foreL: -0.9, lean: 0.05 });
    case 'fish':
      return pose({ armR: -1.3 + Math.sin(t * 0.8) * 0.1, foreR: -0.3, tool: true });
    case 'feed':
      // Bucket in the left hand, scattering with the right.
      return pose({ armR: -0.6 - Math.max(0, Math.sin(t * 2.5)) * 1.0, foreR: -0.3, armL: -0.15, armSideL: 0.2, lean: 0.1 });
    case 'hang':
      return pose({ armR: -2.8 + Math.sin(t * 2) * 0.2, armL: -2.8 + Math.sin(t * 2) * 0.2 });
    case 'teach':
      // Book held at the chest in the left hand, pointing with the right.
      return pose({ armR: -1.8 + Math.sin(t * 1.5) * 0.3, foreR: -0.4, armL: -0.45, foreL: -1.6, armSideL: -0.1 });
    case 'tap':
      // At the telegraph key: forearm forward, the hand tapping out the message.
      return pose({ armR: -0.7, foreR: -1.1 - Math.max(0, Math.sin(t * 14)) * 0.18, armL: -0.4, foreL: -1.0, lean: 0.12 });
    case 'fill':
      // Down at the water's edge, dipping the bucket.
      return pose({ ...bendPose(0.75 + Math.sin(t * 1.6) * 0.12) });
    case 'wash':
      // Bent over the tub, scrubbing up and down.
      return pose({ lean: 0.5, nod: 0.15, armR: -0.75 + Math.sin(t * 6) * 0.22, armL: -0.75 - Math.sin(t * 6) * 0.22, foreR: -0.55, foreL: -0.55, armSideR: 0.05, armSideL: -0.05 });
    case 'stack':
      // Bends for one, sets it on the pile, looks it over.
      return bendPose(Math.max(0, Math.sin(t * 1.5)));
    case 'eat':
      return eatPose(t, 0, false);
    case 'sit':
      return sitPose(t, 0);
    default:
      return pose({ armL: Math.sin(t * 0.7) * 0.05, armR: -Math.sin(t * 0.7) * 0.05 });
  }
}

/** Bending down to pick something up or put it down (`k`: 0 upright, 1 all the way). */
export function bendPose(k: number): BodyPose {
  return pose({ lean: 0.95 * k, nod: 0.2 * k, armR: -0.35 - 0.75 * k, armL: -0.35 - 0.75 * k, foreR: -0.35, foreL: -0.35, legL: -0.35 * k, legR: -0.35 * k, knee: 0.4 * k });
}

/** Eating from a bowl, seated by the fire or standing. */
export function eatPose(t: number, seed: number, seated: boolean): BodyPose {
  const bite = Math.max(0, Math.sin(t * 1.7 + seed * 20));
  return pose({ ...(seated ? { sit: true, legL: -1.45, legR: -1.45, knee: 1.45 } : {}), armL: -0.5, foreL: -1.35, armSideL: -0.12, armR: -0.45 - bite * 0.45, foreR: -1.3 - bite * 0.75, armSideR: 0.12, nod: 0.12 + bite * 0.1 });
}

/** Holding what they carry, standing or walking. */
export function loadPose(load: Load): BodyPose {
  switch (load) {
    case 'water':
      // A bucket in each hand, held clear of the legs.
      return pose({ steady: true, armSideL: 0.24, armSideR: -0.24, lean: 0.04 });
    case 'wood':
    case 'boards':
    case 'sack':
      // On the right shoulder, the hand up to steady it.
      return pose({ steady: true, armR: -1.15, foreR: -1.75, armSideR: -0.15, lean: 0.08 });
    case 'fish':
      return pose({ steady: true, armR: -0.35, foreR: -0.5 });
    case 'letter':
      return pose({ steady: true, armR: -0.7, foreR: -1.0 });
    case 'cart':
      // Both hands behind on the handles.
      return pose({ steady: true, armL: 0.45, armR: 0.45, armSideL: 0.16, armSideR: -0.16, lean: 0.2 });
    case 'mailbag':
      return REST;
    default:
      return pose({ steady: true, armR: -0.75, armL: -0.75, foreR: -0.85, foreL: -0.85, lean: -0.03 });
  }
}

/** Holding something out to someone (`k`: 0..1), or reaching for it. */
export function handPose(k: number): BodyPose {
  return pose({ steady: true, armR: -0.55 - 0.75 * k, armL: -0.55 - 0.75 * k, foreR: -0.75 + 0.45 * k, foreL: -0.75 + 0.45 * k, lean: 0.08 * k });
}

/** Hands full when tapped: a nod instead of a wave. */
export function nodPose(load: Load, t: number): BodyPose {
  return { ...loadPose(load), nod: Math.max(0, Math.sin(Math.min(t, 1.6) * 7.8)) * 0.3 };
}

/** Reacting to a tap, `t` seconds into it (REACT_SECONDS long). */
export function reactionPose(r: Reaction, t: number): BodyPose {
  const k = Math.min(1, t / 0.3);
  const arc = Math.sin(Math.min(1, t / 1.2) * Math.PI);
  switch (r) {
    case 'wave':
      return pose({ armR: -2.6 * k, armSideR: -0.3 + Math.sin(t * 12) * 0.35, foreR: -0.3 * k });
    case 'jump':
      return pose({ lift: Math.max(0, Math.sin(Math.min(t, 1.2) * Math.PI * 2.5)) * 0.18 });
    case 'bow':
      return pose({ lean: 0.6 * arc, nod: 0.3 * arc });
    case 'tip':
      // Hand up to the brim and a nod (the code-built rig also lifts its hat).
      return pose({ hatLift: 0.12 * arc, armR: -2.0 * arc, foreR: -1.9 * arc, armSideR: -0.08 + 0.25 * arc, nod: 0.35 * arc });
    case 'laugh':
      return pose({ lean: -0.15 + Math.sin(t * 18) * 0.06, armL: -0.4, armR: -0.4, foreL: -0.8, foreR: -0.8 });
  }
}

/** Talking with someone: hands moving now and then. */
export function chatPose(t: number, seed: number): BodyPose {
  return pose({ armR: -0.5 - Math.max(0, Math.sin(t * 2.3 + seed * 9)) * 0.7, foreR: -0.6, armL: Math.sin(t * 1.1) * 0.08, lift: Math.abs(Math.sin(t * 4.6 + seed)) * 0.006 });
}

/** Sitting on a bench, hands resting. */
export function sitPose(t: number, seed: number): BodyPose {
  return pose({ sit: true, legL: -1.45, legR: -1.45, knee: 1.45, armL: -0.35 + Math.sin(t * 0.8 + seed) * 0.04, armR: -0.35, foreL: -0.5, foreR: -0.5 });
}

/** Standing about. */
export function idlePose(t: number, seed: number): BodyPose {
  const a = Math.sin(t * 0.8 + seed) * 0.06;
  return pose({ armL: a, armR: -a });
}

/** Holding an umbrella up in the left hand (rain), on top of whatever else. */
export function withUmbrella(p: BodyPose): BodyPose {
  // Fist at chest height, out to the side, forearm upright: the shaft stands clear of the face.
  return { ...p, armL: -0.35, foreL: -1.5, armSideL: 0.3 };
}

/** Astride a saddle, reins in both hands. */
export function ridePose(t: number, seed: number): BodyPose {
  return pose({ sit: true, legL: -0.55, legR: -0.55, knee: 0.7, legSpread: 0.42, armL: -0.3, armR: -0.3, foreL: -1.0, foreR: -1.0, armSideL: -0.05, armSideR: 0.05, lean: 0.06 + Math.sin(t * 1.3 + seed) * 0.02 });
}

/** On a wagon seat, reins in both hands. */
export function drivePose(t: number, seed: number): BodyPose {
  return pose({ sit: true, legL: -1.45, legR: -1.45, knee: 1.35, legSpread: 0.12, armL: -0.7, armR: -0.7, foreL: -0.7, foreR: -0.7, lean: 0.12 + Math.sin(t * 0.9 + seed) * 0.02 });
}
