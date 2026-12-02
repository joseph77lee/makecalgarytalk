import { describe, expect, it } from 'vitest';
import { bubbleTurn, MAX_REPLAYS } from './bubbleQueue';

const run = (turns: number, counts: { posts: number; replays: number; hints: number }) => Array.from({ length: turns }, (_, t) => bubbleTurn(t, counts));

describe('one bubble at a time (v1.58 §7.3)', () => {
  it('posts, helps and hints take turns in that order', () => {
    expect(run(6, { posts: 2, replays: 5, hints: 3 }).map((b) => b?.kind)).toEqual(['post', 'replay', 'hint', 'post', 'replay', 'hint']);
  });

  it('each kind goes through its own list; only the newest few helps come round', () => {
    const turns = run(30, { posts: 2, replays: 10, hints: 3 });
    expect(new Set(turns.filter((b) => b?.kind === 'post').map((b) => b?.index))).toEqual(new Set([0, 1]));
    expect(new Set(turns.filter((b) => b?.kind === 'replay').map((b) => b?.index))).toEqual(new Set(Array.from({ length: MAX_REPLAYS }, (_, i) => i)));
    expect(new Set(turns.filter((b) => b?.kind === 'hint').map((b) => b?.index))).toEqual(new Set([0, 1, 2]));
  });

  it('skips kinds with nothing to say, and says nothing when all are empty', () => {
    expect(run(3, { posts: 0, replays: 0, hints: 2 }).map((b) => b?.index)).toEqual([0, 1, 0]);
    expect(bubbleTurn(5, { posts: 0, replays: 0, hints: 0 })).toBeNull();
  });
});
