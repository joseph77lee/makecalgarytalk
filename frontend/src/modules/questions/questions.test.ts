import { describe, expect, it } from 'vitest';
import { answeredLine, parsePicks, parseToday } from './questions';

describe('parseToday', () => {
  const raw = { code: 'WELCOME', prompt: "What's your favourite spot?", welcome: true, answered: false, answer_count: 3, lanterns: 0 };
  it('parses', () => expect(parseToday(raw)).toEqual({ code: 'WELCOME', prompt: "What's your favourite spot?", welcome: true, answered: false, answerCount: 3, lanterns: 0 }));
  it.each([null, { ...raw, welcome: 'yes' }, { ...raw, answer_count: 1.5 }, { ...raw, prompt: null }])('rejects %j', (r) => {
    expect(() => parseToday(r)).toThrow(/question/);
  });
});

describe('parsePicks', () => {
  it('parses answers with places', () => {
    const p = parsePicks({ answers: [{ id: 'p1', body: 'The pond', author_name: 'Ann', community_name: 'Mahogany', place_name: 'Mahogany Lake', helpful_count: 2, mine: false }] });
    expect(p[0]).toMatchObject({ placeName: 'Mahogany Lake', helpfulCount: 2 });
  });
  it('rejects a missing list', () => expect(() => parsePicks({})).toThrow(/picks/));
});

describe('answeredLine', () => {
  it.each([
    [0, 'Be the first to answer today.'],
    [1, '1 neighbour answered today.'],
    [12, '12 neighbours answered today.'],
  ])('%i → %s', (n, line) => expect(answeredLine(n)).toBe(line));
});
