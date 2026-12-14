import { describe, expect, it } from 'vitest';
import { parseMapHouses } from './mapStore';

const house = { id: 'h', community_code: 'MAH', owner_name: 'Bo', level: 3, colour: null, dormant: false, lanterns: 0, slot_seed: 1, mine: false };

describe('map houses', () => {
  it('reads the fade of a banned resident’s house, clamped to 0–1, missing = 0', () => {
    expect(parseMapHouses([{ ...house, fade: 0.5 }])[0].fade).toBe(0.5);
    expect(parseMapHouses([{ ...house, fade: 3 }])[0].fade).toBe(1);
    expect(parseMapHouses([house])[0].fade).toBe(0);
  });
});
