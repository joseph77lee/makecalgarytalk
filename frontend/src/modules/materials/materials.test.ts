import { describe, expect, it } from 'vitest';
import { parseMyMaterials, rewardText, sumToday } from './materials';

describe('parseMyMaterials', () => {
  it('parses total and today', () => {
    expect(parseMyMaterials({ total: 14, today: { post: 9, event_post: 5 } })).toEqual({ total: 14, today: { post: 9, event_post: 5 } });
  });
  it.each([null, { total: '3', today: {} }, { total: 1.5, today: {} }, { total: 3 }, { total: 3, today: { post: 'x' } }])('rejects %j', (raw) => {
    expect(() => parseMyMaterials(raw)).toThrow(/materials/);
  });
});

describe('sumToday', () => {
  it('adds the reasons', () => expect(sumToday({ post: 3, comment: 2 })).toBe(5));
  it('is 0 for nothing', () => expect(sumToday({})).toBe(0));
});

describe('rewardText', () => {
  it.each([
    [3, '+3 Materials'],
    [1, '+1 Material'],
    [0, null],
    [-1, null],
  ])('%i → %s', (n, text) => expect(rewardText(n)).toBe(text));
});
