import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShowLabels, writeShowLabels } from './labelPrefs';
import { latestFor, parseMapHouses } from './mapStore';

const house = { id: 'h', community_code: 'MAH', owner_name: 'Bo', level: 3, colour: null, dormant: false, lanterns: 0, slot_seed: 1, mine: false };

describe('map houses', () => {
  it('reads the fade of a banned resident’s house, clamped to 0–1, missing = 0', () => {
    expect(parseMapHouses([{ ...house, fade: 0.5 }])[0].fade).toBe(0.5);
    expect(parseMapHouses([{ ...house, fade: 3 }])[0].fade).toBe(1);
    expect(parseMapHouses([house])[0].fade).toBe(0);
  });
});

describe('map label preference', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to on and persists on/off', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    expect(readShowLabels()).toBe(true);
    writeShowLabels(false);
    expect(readShowLabels()).toBe(false);
    writeShowLabels(true);
    expect(readShowLabels()).toBe(true);
  });
});

describe('the fort bubble', () => {
  const post = (id: string, i_reported = false) => ({ id, body: `body ${id}`, i_reported });
  it('shows the newest post', () => expect(latestFor([post('a'), post('b')])).toEqual({ id: 'a', body: 'body a' }));
  it('skips the words of a post I reported but still marks it as the newest', () => expect(latestFor([post('a', true), post('b')])).toEqual({ id: 'a', body: 'body b' }));
  it('has no words when I reported them all, and nothing without posts', () => {
    expect(latestFor([post('a', true)])).toEqual({ id: 'a', body: '' });
    expect(latestFor([])).toBeNull();
  });
});
