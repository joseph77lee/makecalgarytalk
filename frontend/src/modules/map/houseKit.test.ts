import { describe, expect, it } from 'vitest';
import { buildHouse, triangles } from './houseKit';

describe('buildHouse', () => {
  it('builds every level with body, roof and glass within the phone budget', () => {
    for (let level = 1; level <= 8; level++) {
      const h = buildHouse(level, level >= 3 ? '#3f6fa0' : null);
      expect(h.body.attributes.position.count, `Lv${level} body`).toBeGreaterThan(0);
      expect(h.roof.attributes.position.count, `Lv${level} roof`).toBeGreaterThan(0);
      expect(h.body.attributes.color.count).toBe(h.body.attributes.position.count);
      expect(triangles(h), `Lv${level} triangles`).toBeLessThan(2500);
    }
  });
  it('grows with the level', () => {
    const tops = [1, 2, 4, 5, 8].map((l) => buildHouse(l, null).size.top);
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
  });
  it('has windows from the cabin on (a tent has none)', () => {
    expect(buildHouse(1, null).windows.attributes.position.count).toBe(0);
    expect(buildHouse(2, null).windows.attributes.position.count).toBeGreaterThan(0);
  });
});
