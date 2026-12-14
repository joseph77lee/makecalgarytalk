import { describe, expect, it } from 'vitest';
import { parseHouse, parseMyHouse, progress, type MyHouse } from './houses';

const base = {
  id: 'h1',
  owner_name: 'Ann',
  community_code: 'MAH',
  community_name: 'Mahogany',
  level: 2,
  level_name: 'Cabin',
  era: 'fort',
  asset_key: 'house.fort.lv2',
  colour: null,
  house_name: null,
  status_line: null,
  dormant: false,
  slot_seed: 12345,
  lanterns: 0,
};
const mine = {
  ...base,
  materials: 12,
  next_level: { level: 3, name: 'Small house', materials: 30, needs: null },
  unlocks: { name_plate: true, colour: false, yard_slots: 0, visit_page: false, house_name: false, crest: false, landmark: false },
  posts: [{ id: 'p1', body: 'Hello', day: '2026-12-10', days_ago: 0, helpful_count: 1, mine: true }],
};

describe('parseHouse', () => {
  it('parses a public house', () => expect(parseHouse(base)).toMatchObject({ level: 2, assetKey: 'house.fort.lv2', posts: [] }));
  it.each([
    ['level 0', { ...base, level: 0 }],
    ['level 9', { ...base, level: 9 }],
    ['colour', { ...base, colour: 'pink' }],
    ['dormant', { ...base, dormant: 'no' }],
    ['slot_seed', { ...base, slot_seed: 1.5 }],
  ])('rejects a bad %s', (_, raw) => expect(() => parseHouse(raw)).toThrow(/house/));
});

describe('parseMyHouse', () => {
  it('parses the owner view', () => {
    const h = parseMyHouse(mine);
    expect(h.materials).toBe(12);
    expect(h.nextLevel).toEqual({ level: 3, name: 'Small house', materials: 30, needs: null });
    expect(h.posts[0].helpfulCount).toBe(1);
  });
  it('accepts the last level (no next level)', () => expect(parseMyHouse({ ...mine, level: 8, next_level: null }).nextLevel).toBeNull());
  it('rejects unknown needs', () => expect(() => parseMyHouse({ ...mine, next_level: { ...mine.next_level, needs: 'cake' } })).toThrow(/needs/));
});

describe('progress', () => {
  const h = (over: Partial<MyHouse>): MyHouse => ({ ...parseMyHouse(mine), ...over });
  it('asks for a first post in a tent', () => {
    expect(progress(h({ level: 1, nextLevel: { level: 2, name: 'Cabin', materials: 0, needs: 'first_talk' } })).text).toMatch(/first post/);
  });
  it('counts Materials from 0 below level 3', () => expect(progress(h({ materials: 12 }))).toEqual({ pct: 40, text: '18 more Materials to a small house.' }));
  it('counts from the current level start', () => {
    const p = progress(h({ level: 3, materials: 90, nextLevel: { level: 4, name: 'House with yard', materials: 150, needs: null } }));
    expect(p.pct).toBe(50);
  });
  it('explains verification for the manor', () => {
    const p = progress(h({ level: 6, materials: 3000, nextLevel: { level: 7, name: 'Manor', materials: 2500, needs: 'verified' } }));
    expect(p).toEqual({ pct: 100, text: 'A manor needs a verified address (opens with the market).' });
  });
  it('is complete at level 8', () => expect(progress(h({ level: 8, nextLevel: null })).text).toBe('Your house is complete.'));
});
