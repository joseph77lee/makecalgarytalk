/**
 * One speech bubble at a time on the whole island (requirement.md v1.58 §7.3): today's posts,
 * today's helps, hints and things villagers or houses say take turns in one line, each shown for a few seconds with a quiet gap
 * before the next. Pure, so the order is tested; the island runs the clock.
 */

/** How long one bubble stays up. */
export const BUBBLE_SHOW_MS = 5000;
/** The quiet gap after it before the next one. */
export const BUBBLE_REST_MS = 12000;
/** The first bubble comes this long after the island opens. */
export const BUBBLE_FIRST_MS = 3000;
/** Only the newest few of today's helps are replayed. */
export const MAX_REPLAYS = 3;

export type BubbleKind = 'post' | 'replay' | 'hint' | 'say';
export interface BubbleTurn {
  kind: BubbleKind;
  /** Index into that kind's list. */
  index: number;
}

/**
 * The bubble for turn `turn` (0, 1, 2, …): the kinds that have something take turns in the order
 * post → replay → hint → say, and each kind goes through its own list one by one. Null when nothing.
 * `says`: lines a villager or a house says (the view state's speech bubbles), never shown all at once.
 */
export function bubbleTurn(turn: number, counts: { posts: number; replays: number; hints: number; says?: number }): BubbleTurn | null {
  const kinds: [BubbleKind, number][] = [
    ['post', counts.posts],
    ['replay', Math.min(counts.replays, MAX_REPLAYS)],
    ['hint', counts.hints],
    ['say', counts.says ?? 0],
  ];
  const live = kinds.filter(([, n]) => n > 0);
  if (live.length === 0) return null;
  const [kind, n] = live[turn % live.length];
  return { kind, index: Math.floor(turn / live.length) % n };
}
