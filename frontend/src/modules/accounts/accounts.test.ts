import { describe, expect, it } from 'vitest';
import { parseProfile } from './api';
import { checkDisplayName, looksLikeEmail } from './displayName';
import { devUserFromSearch, resolveDevChoice } from './devSession';

describe('checkDisplayName (mirrors accounts.clean_display_name)', () => {
  it.each([
    ['  Mina   Lee ', 'Mina Lee'],
    ['Jo', 'Jo'],
    ['a'.repeat(24), 'a'.repeat(24)],
    ["Émile O'Neil-Ng", "Émile O'Neil-Ng"],
    ['dave_2.0', 'dave_2.0'],
  ])('accepts %j as %j', (raw, name) => {
    expect(checkDisplayName(raw)).toEqual({ ok: true, name });
  });

  it.each(['J', ' J ', 'a'.repeat(25), '   ', '', '<script>', 'hi!', 'a@b'])('refuses %j', (raw) => {
    expect(checkDisplayName(raw).ok).toBe(false);
  });
});

describe('looksLikeEmail', () => {
  it.each(['a@b.co', ' mina@example.com '])('accepts %j', (v) => expect(looksLikeEmail(v)).toBe(true));
  it.each(['', 'mina', 'mina@', 'mina@example', 'a b@c.d'])('refuses %j', (v) => expect(looksLikeEmail(v)).toBe(false));
});

describe('parseProfile', () => {
  const base = { user_id: 'u1', display_name: null, community_code: null, community_name: null, community_change_from: null };
  it('parses a new profile', () => {
    expect(parseProfile(base)).toEqual({ userId: 'u1', displayName: null, communityCode: null, communityName: null, communityChangeFrom: null });
  });
  it('parses a profile with a community and a 90-day wait', () => {
    const p = parseProfile({ ...base, display_name: 'Mina', community_code: 'MAH', community_name: 'Mahogany', community_change_from: '2027-03-09T18:00:00+00:00' });
    expect(p.communityName).toBe('Mahogany');
    expect(p.communityChangeFrom?.toISOString()).toBe('2027-03-09T18:00:00.000Z');
  });
  it.each([
    null,
    {},
    { ...base, user_id: 1 },
    { ...base, display_name: 3 },
    { ...base, community_code: 5 },
    { ...base, community_change_from: 'someday' },
  ])('rejects %j', (raw) => {
    expect(() => parseProfile(raw)).toThrow(/profile/);
  });
});

describe('devUserFromSearch', () => {
  it.each([
    ['?devuser=1', '1'],
    ['?devuser=2', '2'],
    ['?devuser=visitor', 'visitor'],
    ['?devuser=3', null],
    ['', null],
  ])('%s → %s', (search, user) => expect(devUserFromSearch(search)).toBe(user));
});

describe('resolveDevChoice', () => {
  it.each([
    [null, null, '1'],
    [null, '2', '2'],
    [null, 'visitor', 'visitor'],
    [null, 'junk', '1'],
    ['2', 'visitor', '2'],
    ['visitor', '1', 'visitor'],
  ] as const)('url %s, remembered %s → %s', (url, remembered, choice) => {
    expect(resolveDevChoice(url, remembered)).toBe(choice);
  });
});

describe('standing', () => {
  it('reads what the operator removed and says why', async () => {
    const { parseStanding, removedWhy } = await import('./standing');
    const removed = { id: 'r1', what: 'post', excerpt: 'Buy now', reason: 'spam', note: null, day: '2026-12-31' };
    const r = parseStanding({ blocked: false, notice: null, removed }).removed!;
    expect(removedWhy(r)).toMatch(/spam/);
    expect(removedWhy({ ...r, note: 'Please use the market.' })).toBe('Please use the market.');
    expect(removedWhy({ ...r, reason: 'other' })).toMatch(/rules/);
    expect(parseStanding({ blocked: false, notice: null }).removed).toBeNull();
    expect(() => parseStanding({ blocked: false, notice: null, removed: { ...removed, what: 'house' } })).toThrow();
  });
  it('reads a suspension notice and the block', async () => {
    const { parseStanding, dayName } = await import('./standing');
    const s = parseStanding({ blocked: true, blocked_kind: 'suspend', until_day: '2026-12-17', notice: { id: 'n1', kind: 'suspend', reason: 'Spam', until_day: '2026-12-17', day: '2026-12-14' } });
    expect(s).toMatchObject({ blocked: true, blockedKind: 'suspend', untilDay: '2026-12-17', notice: { kind: 'suspend', reason: 'Spam' } });
    expect(parseStanding({ blocked: false, notice: null }).notice).toBeNull();
    expect(() => parseStanding({ blocked: false, notice: { id: 'x', kind: 'fine', reason: 'r', day: 'd' } })).toThrow();
    expect(dayName('2026-12-17')).toBe('Dec 17');
  });
});
