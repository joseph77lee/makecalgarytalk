import { describe, expect, it } from 'vitest';
import { houseKey, houseWidth, kitModel, lowModel } from './houseAssets';

describe('house assets', () => {
  it('keys by era and level, clamped', () => {
    expect(houseKey('fort', 3)).toBe('house.fort.lv3');
    expect(houseKey('fort', 0)).toBe('house.fort.lv1');
    expect(houseKey('fort', 12)).toBe('house.fort.lv8');
  });
  it('has a width for every Fort Era level', () => {
    for (let l = 1; l <= 8; l++) expect(houseWidth(houseKey('fort', l))).toBeGreaterThan(1.5);
  });
  it('falls back to the code-built kit with the same attributes, and makes far stand-ins', () => {
    for (let l = 1; l <= 8; l++) {
      const m = kitModel(houseKey('fort', l));
      for (const a of ['position', 'normal', 'color', 'paint', 'glass']) expect(m.geometry.attributes[a], `${a} Lv${l}`).toBeDefined();
      const low = lowModel(m);
      expect(low.attributes.position.count).toBeLessThan(120);
      expect(low.attributes.paint).toBeDefined();
    }
  });
});
