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
  /** Whole body lifted (jump), scene units at full size. */
  lift: number;
  /** Hat raised off the head (tipping it), scene units. */
  hatLift: number;
  /** A tool in the right hand (which one depends on the work). */
  tool: boolean;
  /** Sitting (on the elder's bench). */
  sit: boolean;
}

export const REST: BodyPose = { armL: 0, armR: 0, armSideL: 0.08, armSideR: -0.08, foreL: 0, foreR: 0, lean: 0, twist: 0, legL: 0, legR: 0, knee: 0, lift: 0, hatLift: 0, tool: false, sit: false };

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
      return pose({ armR: -0.6 - Math.max(0, Math.sin(t * 2.5)) * 1.0, foreR: -0.3, lean: 0.1 });
    case 'hang':
      return pose({ armR: -2.8 + Math.sin(t * 2) * 0.2, armL: -2.8 + Math.sin(t * 2) * 0.2 });
    case 'teach':
      return pose({ armR: -1.8 + Math.sin(t * 1.5) * 0.3, foreR: -0.4 });
    case 'sit':
      return sitPose(t, 0);
    default:
      return pose({ armL: Math.sin(t * 0.7) * 0.05, armR: -Math.sin(t * 0.7) * 0.05 });
  }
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
      return pose({ lean: 0.6 * arc });
    case 'tip':
      return pose({ hatLift: 0.12 * arc, armR: -2.2 * arc, foreR: -1.2 * arc });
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
  // Hand at chest height and out to the side, so the shaft clears the face.
  return { ...p, armL: -0.55, foreL: -1.35, armSideL: 0.35 };
}
