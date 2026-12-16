import { describe, expect, it } from 'vitest';
import { VARIANT_LEVELS, houseKey, houseWidth, kitModel, lowModel } from './houseAssets';

describe('house assets', () => {
  it('keys by era and level, clamped', () => {
    expect(houseKey('fort', 3)).toBe('house.fort.lv3');
    expect(houseKey('fort', 0)).toBe('house.fort.lv1');
    expect(houseKey('fort', 12)).toBe('house.fort.lv8');
  });
  it('has a width for every level of both eras, and for both models of Lv5–7', () => {
    for (const era of ['fort', 'railway'])
      for (let l = 1; l <= 8; l++) {
        expect(houseWidth(houseKey(era, l))).toBeGreaterThan(1.5);
        if (VARIANT_LEVELS.has(l)) expect(houseWidth(`${houseKey(era, l)}.b`)).toBeGreaterThan(1.5);
        // Lots are LOT_STEP (3.6) apart along a lane: no house much wider than its lot.
        expect(houseWidth(houseKey(era, l))).toBeLessThanOrEqual(3.9);
      }
  });
  it('gives Lv5–7 houses one of two models, fixed by the house id, and about half each', () => {
    const ids = Array.from({ length: 400 }, (_, i) => `house-${i}-${(i * 7919) % 1000}`);
    const b = ids.filter((id) => houseKey('fort', 6, id).endsWith('.b')).length;
    expect(b).toBeGreaterThan(150);
    expect(b).toBeLessThan(250);
    for (const id of ids.slice(0, 20)) expect(houseKey('fort', 6, id)).toBe(houseKey('fort', 6, id));
    // Other levels have one model.
    for (const l of [1, 2, 3, 4, 8]) for (const id of ids.slice(0, 50)) expect(houseKey('fort', l, id)).toBe(`house.fort.lv${l}`);
    // The variant does not change with the era (the same house keeps its look across eras).
    for (const id of ids.slice(0, 50)) expect(houseKey('fort', 5, id).endsWith('.b')).toBe(houseKey('railway', 5, id).endsWith('.b'));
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
