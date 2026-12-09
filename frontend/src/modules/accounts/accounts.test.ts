import { describe, expect, it } from 'vitest';
import { parseProfile } from './api';
import { checkDisplayName, looksLikeEmail } from './displayName';
import { devUserFromSearch } from './devSession';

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
  it('parses a profile with and without a name', () => {
    expect(parseProfile({ user_id: 'u1', display_name: null })).toEqual({ userId: 'u1', displayName: null });
    expect(parseProfile({ user_id: 'u1', display_name: 'Mina' })).toEqual({ userId: 'u1', displayName: 'Mina' });
  });
  it.each([null, {}, { user_id: 1, display_name: null }, { user_id: 'u1', display_name: 3 }])('rejects %j', (raw) => {
    expect(() => parseProfile(raw)).toThrow(/profile/);
  });
});

describe('devUserFromSearch', () => {
  it.each([
    ['?devuser=1', '1'],
    ['?devuser=2', '2'],
    ['?devuser=3', null],
    ['', null],
  ])('%s → %s', (search, user) => expect(devUserFromSearch(search)).toBe(user));
});
