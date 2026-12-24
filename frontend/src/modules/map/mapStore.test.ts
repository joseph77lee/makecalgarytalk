import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShowLabels, writeShowLabels } from './labelPrefs';
import { parseMapHouses } from './mapStore';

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
