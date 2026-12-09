import { describe, expect, it } from 'vitest';
import { mergePage, patchPosts } from './feedStore';
import { viewerBlockedText } from './viewer';
import { dayLabel, earningHint, parseComment, parsePost, parsePosts, type Post } from './talk';

const raw = {
  id: 'p1',
  type: 'news',
  destination: 'community',
  body: 'The rink on 52 St is open again',
  author_name: 'Ann',
  mine: false,
  community_code: 'MAH',
  community_name: 'Mahogany',
  day: '2026-12-09',
  days_ago: 0,
  helpful_count: 2,
  comment_count: 1,
  i_helpful: true,
  promoted: false,
  hidden: false,
};

describe('parsePost', () => {
  it('parses a post', () => {
    const p = parsePost(raw);
    expect(p).toMatchObject({ id: 'p1', authorName: 'Ann', communityName: 'Mahogany', daysAgo: 0, helpfulCount: 2, iHelpful: true });
  });
  it('accepts a missing author name (deleted account)', () => expect(parsePost({ ...raw, author_name: null }).authorName).toBeNull());
  it.each([
    ['type', { ...raw, type: 'poem' }],
    ['destination', { ...raw, destination: 'moon' }],
    ['day', { ...raw, day: 'Dec 9' }],
    ['days_ago', { ...raw, days_ago: 0.5 }],
    ['helpful_count', { ...raw, helpful_count: '2' }],
    ['mine', { ...raw, mine: 'no' }],
  ])('rejects a bad %s', (_, value) => expect(() => parsePost(value)).toThrow(/post/));
  it('rejects a non-list feed', () => expect(() => parsePosts({})).toThrow(/feed/));
});

describe('parseComment', () => {
  it('parses a comment', () => {
    expect(parseComment({ id: 'c1', body: 'hi', author_name: 'Ben', mine: true, day: '2026-12-08', days_ago: 1 })).toEqual({
      id: 'c1', body: 'hi', authorName: 'Ben', mine: true, day: '2026-12-08', daysAgo: 1,
    });
  });
});

describe('dayLabel (server day labels only)', () => {
  it.each([
    ['2026-12-09', 0, '2026-12-09', 'Today'],
    ['2026-12-08', 1, '2026-12-09', 'Yesterday'],
    ['2026-12-03', 6, '2026-12-09', 'Dec 3'],
    ['2026-01-31', 312, '2026-12-09', 'Jan 31'],
    ['2025-12-31', 343, '2026-12-09', 'Dec 31, 2025'],
    ['2026-12-03', 6, undefined, 'Dec 3'],
  ])('%s (%i days ago, today %s) → %s', (day, ago, today, label) => {
    expect(dayLabel(day, ago, today)).toBe(label);
  });
});

describe('earningHint (20-character rule)', () => {
  it('counts what is missing', () => expect(earningHint('  ' + 'a'.repeat(19) + '  ')).toBe('1 more characters to earn Materials.'));
  it('says when it is enough', () => expect(earningHint('a'.repeat(20))).toBe('Long enough to earn Materials.'));
});

describe('feed helpers', () => {
  const a = parsePost(raw);
  const b: Post = { ...a, id: 'p2' };
  const c: Post = { ...a, id: 'p3' };
  it('appends a page without duplicates', () => expect(mergePage([a, b], [b, c]).map((p) => p.id)).toEqual(['p1', 'p2', 'p3']));
  it('patches one post', () => {
    const out = patchPosts([a, b], 'p2', { helpfulCount: 9 });
    expect(out.map((p) => p.helpfulCount)).toEqual([2, 9]);
  });
});

describe('viewerBlockedText', () => {
  it.each([
    ['signedOut', 'Sign in on Home to join in.'],
    ['needsSetup', 'Choose your name and community on Home first.'],
    ['ready', null],
  ] as const)('%s', (viewer, text) => expect(viewerBlockedText(viewer)).toBe(text));
});
