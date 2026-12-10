import { describe, expect, it } from 'vitest';
import { cleanOptions, draftProblem, parsePoll } from './polls';

const raw = {
  id: 'p1', question: 'Best rink?', author_name: 'Ann', community_name: 'Mahogany', mine: false, day: '2026-12-10', days_ago: 0,
  closed: false, my_vote: null, total: 4, options: [{ label: 'A', votes: null }, { label: 'B', votes: null }],
};

describe('parsePoll', () => {
  it('keeps results hidden until I vote', () => expect(parsePoll(raw).options.map((o) => o.votes)).toEqual([null, null]));
  it('reads results after voting', () => {
    const p = parsePoll({ ...raw, my_vote: 1, options: [{ label: 'A', votes: 1 }, { label: 'B', votes: 3 }] });
    expect(p.myVote).toBe(1);
    expect(p.options[1].votes).toBe(3);
  });
  it('rejects a poll without options', () => expect(() => parsePoll({ ...raw, options: null })).toThrow(/poll/));
});

describe('drafts', () => {
  it('drops blank answers', () => expect(cleanOptions([' A ', '', '  ', 'B'])).toEqual(['A', 'B']));
  it('explains what is missing', () => {
    expect(draftProblem('Hi', ['a', 'b'])).toMatch(/5\+/);
    expect(draftProblem('Best rink in town?', ['Only', ' '])).toMatch(/two answers/);
    expect(draftProblem('Best rink in town?', ['Same', 'same'])).toMatch(/differ/);
    expect(draftProblem('Best rink in town?', ['Bonavista', 'Mahogany'])).toBeNull();
  });
});
