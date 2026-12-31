import { describe, expect, it } from 'vitest';
import { mergePage, patchPosts } from './boardStore';
import { matchesPlaceQuery, normalizePlaceQuery, shouldShowHallsExpanded } from './placesFilter';
import { viewerBlockedText } from './viewer';
import { photosHiddenText, reportWarning } from '../common';
import { audienceText, boardKey, dayLabel, earningHint, editHint, parseComment, parseNotice, parsePost, parsePosts, postReportReasons, type Post } from './talk';

const raw = {
  id: 'p1',
  category: 'general',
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
  popular: false,
  hidden: false,
  question: null,
  place_name: null,
};

describe('parsePost', () => {
  it('parses a post', () => {
    const p = parsePost(raw);
    expect(p).toMatchObject({ id: 'p1', authorName: 'Ann', communityName: 'Mahogany', daysAgo: 0, helpfulCount: 2, iHelpful: true });
  });
  it('parses a safety post', () => {
    expect(parsePost({ ...raw, category: 'safety' }).category).toBe('safety');
  });
  it('accepts a missing author name (deleted account)', () => expect(parsePost({ ...raw, author_name: null }).authorName).toBeNull());
  it('reads Calgary Today by the Town Crier with its https source only', () => {
    expect(parsePost({ ...raw, crier: true, source_url: 'https://newsroom.calgary.ca/x' })).toMatchObject({ crier: true, sourceUrl: 'https://newsroom.calgary.ca/x' });
    expect(parsePost({ ...raw, source_url: 'javascript:alert(1)' }).sourceUrl).toBeNull();
    expect(parsePost(raw)).toMatchObject({ crier: false, sourceUrl: null });
  });
  it.each([
    ['category', { ...raw, category: 'news' }],
    ['popular', { ...raw, popular: 'yes' }],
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
      id: 'c1', body: 'hi', authorName: 'Ben', mine: true, iReported: false, day: '2026-12-08', daysAgo: 1,
    });
  });
});

describe('parseNotice', () => {
  it('parses a notice', () => {
    expect(parseNotice({ id: 'n1', body: 'Welcome!', day: '2026-12-09', days_ago: 0 })).toEqual({ id: 'n1', body: 'Welcome!', day: '2026-12-09', daysAgo: 0 });
  });
  it('rejects a bad notice', () => expect(() => parseNotice({ id: 'n1' })).toThrow(/notice/));
});

describe('boardKey', () => {
  it('names each window including search queries', () => {
    expect(boardKey({ community: null, category: null })).toBe('all|all');
    expect(boardKey({ community: 'MAH', category: 'event' })).toBe('MAH|event');
    expect(boardKey({ community: 'MAH', category: 'safety', search: '  Ice ' })).toBe('MAH|safety|ice');
    expect(boardKey({ community: null, category: null, search: '   ' })).toBe('all|all');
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

describe('audienceText (where a new post shows)', () => {
  it('names my community, and its hall only once there is one', () => {
    expect(audienceText('Auburn Bay', null, null)).toBe('It shows your community: Auburn Bay.');
    expect(audienceText('Mahogany', 'the Mahogany hall', null)).toBe('It shows your community: Mahogany. It also shows in the Mahogany hall.');
  });
  it('says when the post will not show in the hall it is written from', () => {
    expect(audienceText('Auburn Bay', null, 'the Mahogany hall')).toBe("It shows your community: Auburn Bay. It won't show in the Mahogany hall.");
    expect(audienceText('Auburn Bay', 'the Auburn Bay hall', 'the Mahogany hall')).toBe(
      "It shows your community: Auburn Bay. It also shows in the Auburn Bay hall. It won't show in the Mahogany hall.",
    );
  });
});

describe('viewerBlockedText', () => {
  it.each([
    ['loading', 'Still loading. Try again in a moment.'],
    ['signedOut', 'Sign in on Home to join in.'],
    ['needsSetup', 'Choose your name and community on Home first.'],
    ['ready', null],
  ] as const)('%s', (viewer, text) => expect(viewerBlockedText(viewer)).toBe(text));
});

describe('placesFilter', () => {
  it('matches accents, case, and subtitle words', () => {
    const hall = { name: 'Eau Claire', line: 'Village hall' };
    expect(matchesPlaceQuery(hall, normalizePlaceQuery(''))).toBe(true);
    expect(matchesPlaceQuery(hall, normalizePlaceQuery('  eau '))).toBe(true);
    expect(matchesPlaceQuery(hall, normalizePlaceQuery('VILLAGE'))).toBe(true);
    expect(matchesPlaceQuery({ name: 'Café Square', line: 'Small hall' }, normalizePlaceQuery('cafe'))).toBe(true);
    expect(matchesPlaceQuery(hall, normalizePlaceQuery('mahogany'))).toBe(false);
  });

  it('auto-collapses large hall lists, expands on search, and respects manual toggles', () => {
    expect(shouldShowHallsExpanded(3, null, '')).toBe(true);
    expect(shouldShowHallsExpanded(4, null, '')).toBe(true);
    expect(shouldShowHallsExpanded(5, null, '')).toBe(false);
    expect(shouldShowHallsExpanded(20, true, '')).toBe(true);
    expect(shouldShowHallsExpanded(2, false, '')).toBe(false);
    expect(shouldShowHallsExpanded(20, false, 'auburn')).toBe(true);
  });
});

describe('post photos', () => {
  it('reads the photo ids and whether they are hidden', () => {
    expect(parsePost({ ...raw, photos: ['a', 'b'], photos_hidden: false })).toMatchObject({ photos: ['a', 'b'], photosHidden: false });
    expect(parsePost({ ...raw, photos: [], photos_hidden: true })).toMatchObject({ photos: [], photosHidden: true });
    expect(parsePost(raw)).toMatchObject({ photos: [], photosHidden: false });
  });
  it('offers "Nudity or violence" only for posts with photos, urgent reasons first', () => {
    expect(postReportReasons(true).map((r) => r.value)).toEqual(['graphic', 'personal_info', 'spam', 'hate', 'other']);
    expect(postReportReasons(false).map((r) => r.value)).toEqual(['spam', 'personal_info', 'hate', 'other']);
  });
});

describe('editing a post', () => {
  it('reads whether a post was edited', () => {
    expect(parsePost({ ...raw, edited: true }).edited).toBe(true);
    expect(parsePost(raw).edited).toBe(false);
  });
  it('warns only when an earning post gets shorter than 20 characters', () => {
    const long = 'x'.repeat(20);
    expect(editHint(long, 'x'.repeat(19))).toMatch(/taken back/);
    expect(editHint(long, long + '!')).toMatch(/Edited/);
    expect(editHint('short', 'shorter')).toMatch(/Edited/);
    expect(editHint(long, '  ')).toBe('Write a few words.');
  });
});

describe('reportWarning', () => {
  it('warns about the photos only when an urgent reason can hide them', () => {
    expect(reportWarning('graphic', true)).toMatch(/photos may be hidden/);
    expect(reportWarning('personal_info', true)).toMatch(/photos may be hidden/);
    expect(reportWarning('personal_info', false)).toBeNull();
    expect(reportWarning('spam', true)).toBeNull();
  });
});

describe('after a report', () => {
  it('knows what I reported; older answers count as not reported', () => {
    expect(parsePost({ ...raw, i_reported: true }).iReported).toBe(true);
    expect(parsePost(raw).iReported).toBe(false);
    expect(parsePost({ ...raw, i_reported: true, i_folded: false }).iFolded).toBe(false);
    expect(parsePost({ ...raw, i_folded: true }).iFolded).toBe(true);
  });
  it('tells the author why, and others nothing about a report', () => {
    expect(photosHiddenText(true)).toMatch(/reported/);
    expect(photosHiddenText(false)).not.toMatch(/report/);
  });
});
