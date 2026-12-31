import { describe, expect, it } from 'vitest';
import { parseBlockedList, parseHouseSocial, parseMine, parseSummary, summaryLines } from './social';

describe('parseHouseSocial', () => {
  it('parses a house', () => {
    const h = parseHouseSocial({
      guestbook: [{ id: 'g1', body: 'Hi!', author_name: 'Ben', mine: false, can_delete: true, day: '2026-12-10', days_ago: 0 }],
      visitors_today: 2, wreath: true, favourite: false, can_gift: true, blocked_me: false,
      yard: [{ item: 'bench', slot: 0, from: 'Ann' }],
    });
    expect(h.guestbook[0].canDelete).toBe(true);
    expect(h.yard[0]).toEqual({ item: 'bench', slot: 0, from: 'Ann' });
  });
  it('rejects a bad house', () => expect(() => parseHouseSocial({ guestbook: 'x' })).toThrow(/social/));
});

describe('parseMine', () => {
  it('parses items in the shed and the yard', () => {
    const m = parseMine({ house_id: 'h1', badges: [{ badge: 'welcome', name: 'Settled in' }], visitors_today: 1,
      items: [{ id: 'i1', item: 'birdhouse', name: 'Birdhouse', slot: null, from: null }, { id: 'i2', item: 'bench', name: 'Bench', slot: 0, from: 'Ben' }] });
    expect(m.items.map((i) => i.slot)).toEqual([null, 0]);
  });
});

describe('summary', () => {
  it('shows nothing on a first visit', () => expect(parseSummary({ show: false }).show).toBe(false));
  it('lists only real changes', () => {
    const s = parseSummary({ show: true, days_away: 2, new_posts: 5, comments: 2, helpful_received: 1, visitors: 0, guestbook: 2, new_neighbours: 0 });
    expect(summaryLines(s)).toEqual(['2 new comments on your posts', '5 new posts on the Fort Calgary board', '1 Helpful on your posts', '2 new notes in your guestbook']);
    expect(summaryLines({ ...s, comments: 1 })[0]).toBe('1 new comment on your posts');
    expect(summaryLines({ ...s, comments: 0 })[0]).toBe('5 new posts on the Fort Calgary board');
  });
});

describe('parseBlockedList', () => {
  it('parses blocked neighbours using public keys', () => {
    expect(parseBlockedList([{ key: 'pub-1', name: 'Newt' }, { key: 'pub-2', name: null }])).toEqual([
      { key: 'pub-1', name: 'Newt' },
      { key: 'pub-2', name: null },
    ]);
  });
  it('rejects non-arrays', () => expect(() => parseBlockedList({})).toThrow(/blocked/));
});
