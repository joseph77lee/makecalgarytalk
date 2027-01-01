/**
 * Small effects other map parts trigger in the life layer (lifeView.tsx): a chimney puff when a
 * house is tapped, a ripple on tapped water, snow falling off a tapped tree; and the fort's flag,
 * which follows the officers' day. Changed only in event
 * handlers and frame callbacks, never during render (like compassLink).
 */
export interface LifeLink {
  houseTapped: (id: string) => void;
  waterTapped: (x: number, y: number, z: number) => void;
  treeTapped: (x: number, y: number, z: number, snowy: boolean) => void;
  /** Shows a speech bubble at a fixed spot (the hidden places). */
  say: (text: string, emote: string, x: number, y: number, z: number, seconds: number) => void;
  /** The fort's flag flies (by day, until an officer takes it down at dusk; never in a storm). */
  flagUp: boolean;
}

const noop = () => {};
export const lifeLink: LifeLink = { houseTapped: noop, waterTapped: noop, treeTapped: noop, say: noop, flagUp: true };
