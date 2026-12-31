import { describe, expect, it } from 'vitest';
import { parseImport, parseMetrics, parseQueue, parseSanctions, parseSwitch, percent } from './ops';

describe('question import', () => {
  it('reads plain lines, days and seasons', () => {
    const r = parseImport('Where do you go sledding?\n2026-12-20 | What is your winter ritual?\n2026-12-21 | winter | Best hot chocolate in town?\n\n');
    expect(r).toEqual({
      rows: [
        { prompt: 'Where do you go sledding?', season: 'any' },
        { prompt: 'What is your winter ritual?', season: 'any', day: '2026-12-20' },
        { prompt: 'Best hot chocolate in town?', season: 'winter', day: '2026-12-21' },
      ],
    });
  });
  it('keeps a | inside the question and refuses short or empty input', () => {
    expect(parseImport('Chinook or snow | which do you prefer?')).toEqual({ rows: [{ prompt: 'Chinook or snow | which do you prefer?', season: 'any' }] });
    expect(parseImport('2026-12-20 | Hi')).toEqual({ error: 'Line 1: a question is 5 to 200 characters.' });
    expect(parseImport('   ')).toEqual({ error: 'Paste at least one question.' });
    expect('error' in parseImport(Array.from({ length: 101 }, (_, i) => `Question number ${i}?`).join('\n'))).toBe(true);
  });
});

describe('ops parsers', () => {
  it('merges posts and listings into one queue', () => {
    const item = { id: 'x', body: 'b', author_name: 'Bo', community_name: null, day: '2026-12-14', hidden: true, reports: 3, reasons: ['spam', 1] };
    const q = parseQueue({ posts: [{ ...item, kind: 'post' }], listings: [{ ...item, id: 'y', kind: 'listing' }] });
    expect(q.map((i) => i.kind)).toEqual(['post', 'listing']);
    expect(q[0].reasons).toEqual(['spam']);
    expect(q[0].photosHidden).toBe(false);
    expect(q[0].reportedText).toBeNull();
    expect(q[0].details).toEqual([]);
    expect(q[0].otherReports).toBe(0);
    expect(parseQueue({ posts: [{ ...item, kind: 'post', other_reports: 2 }], listings: [] })[0].otherReports).toBe(2);
    expect(parseQueue({ posts: [{ ...item, kind: 'post', details: [{ reason: 'hate', text: 'Names my street' }] }], listings: [] })[0].details).toEqual([{ reason: 'hate', text: 'Names my street' }]);
    expect(parseQueue({ posts: [{ ...item, kind: 'post', reported_text: 'before' }], listings: [] })[0].reportedText).toBe('before');
    expect(parseQueue({ posts: [{ ...item, kind: 'post', photos: ['a'], photos_hidden: true }], listings: [] })[0]).toMatchObject({ photos: ['a'], photosHidden: true });
    expect(() => parseQueue({ posts: [] })).toThrow();
    const more = parseQueue({ posts: [], listings: [], comments: [{ ...item, kind: 'comment' }], entries: [{ ...item, id: 'z', kind: 'entry' }] });
    expect(more.map((i) => i.kind)).toEqual(['comment', 'entry']);
    expect(() => parseQueue({ posts: [{ ...item, kind: 'poll' }], listings: [] })).toThrow();
  });
  it('reads sanctions in force', () => {
    expect(parseSanctions([{ id: 's', kind: 'ban', reason: 'Spam', until_day: null, day: '2026-12-14', author_name: 'Bo' }])).toEqual([
      { id: 's', kind: 'ban', reason: 'Spam', untilDay: null, day: '2026-12-14', authorName: 'Bo' },
    ]);
  });
  it('reads the switch and metrics', () => {
    expect(parseSwitch({ mode: 'auto', open: true, railway_reached: true })).toEqual({ mode: 'auto', open: true, railwayReached: true });
    expect(() => parseSwitch({ mode: 'maybe' })).toThrow();
    const day = { day: '2026-12-14', visits: 10, signups: 1, seen: 4, posts: 2, answers: 5, comments: 1, market_posts: 0, trades: 0, writers: 3 };
    const m = parseMetrics({ today: '2026-12-14', residents: 10, first_talk: { signups: 4, answered: 3 }, return_7: { cohort: 0, returned: 0 }, independent_villages: 0, paying: null, days: [day] });
    expect(m.days[0].marketPosts).toBe(0);
    expect(m.days[0].tradesReviewed).toBe(0);
    expect(m.marketFlags).toEqual([]);
    const flagged = parseMetrics({
      today: '2026-12-14', residents: 10, first_talk: { signups: 0, answered: 0 }, return_7: { cohort: 0, returned: 0 }, independent_villages: 0,
      market_flags: [{ key: 'k1', name: 'Cy', reason: 'not_me', count: 2 }, { key: 'k2', name: 'Di', reason: 'no_shows', count: 3 }], days: [{ ...day, trades: 1, trades_reviewed: 3 }],
    });
    expect(flagged.marketFlags[0]).toEqual({ key: 'k1', name: 'Cy', reason: 'not_me', count: 2 });
    expect(flagged.marketFlags[1].reason).toBe('no_shows');
    expect(flagged.days[0].tradesReviewed).toBe(3);
    expect(percent(m.firstTalk.answered, m.firstTalk.signups)).toBe('75%');
    expect(percent(0, 0)).toBe('—');
  });
});
