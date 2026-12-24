import { afterEach, describe, expect, it, vi } from 'vitest';
import { suggestPlaces } from './communityPlaces';
import { isCrierDismissed, setCrierDismissed } from './dismiss';
import { answeredLine, crierCaption, parsePicks, parseToday } from './questions';

describe('parseToday', () => {
  const raw = { code: 'WELCOME', prompt: "What's your favourite spot?", welcome: true, answered: false, answer_count: 3, lanterns: 0 };
  it('parses', () =>
    expect(parseToday(raw)).toEqual({
      code: 'WELCOME', prompt: "What's your favourite spot?", welcome: true, answered: false, answerCount: 3, lanterns: 0, scope: 'calgary', communityName: null,
    }));
  it('reads a community question', () =>
    expect(parseToday({ ...raw, welcome: false, scope: 'community', community_name: 'Mahogany' })).toMatchObject({ scope: 'community', communityName: 'Mahogany' }));
  it.each([null, { ...raw, welcome: 'yes' }, { ...raw, answer_count: 1.5 }, { ...raw, prompt: null }])('rejects %j', (r) => {
    expect(() => parseToday(r)).toThrow(/question/);
  });
});

describe('crierCaption', () => {
  it('welcomes first, then asks Calgary or my community', () => {
    expect(crierCaption({ welcome: true, scope: 'community', communityName: 'Mahogany' })).toBe('The town crier welcomes you');
    expect(crierCaption({ welcome: false, scope: 'calgary', communityName: null })).toBe('The town crier asks');
    expect(crierCaption({ welcome: false, scope: 'community', communityName: 'Mahogany' })).toBe('The town crier asks Mahogany');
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

describe('crier dismiss storage', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStorage() {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (k: string) => map.delete(k),
    });
  }

  it('isolates dismissed state per user and resets on the next Calgary day', () => {
    stubStorage();
    setCrierDismissed('ann', '2026-12-16', true);
    expect(isCrierDismissed('ann', '2026-12-16')).toBe(true);
    expect(isCrierDismissed('ben', '2026-12-16')).toBe(false);
    expect(isCrierDismissed('ann', '2026-12-17')).toBe(false);
    expect(isCrierDismissed('ann', null)).toBe(false);
    setCrierDismissed('ann', '2026-12-16', false);
    expect(isCrierDismissed('ann', '2026-12-16')).toBe(false);
  });
});

describe('suggestPlaces', () => {
  it('includes real OSM neighbourhood places when known, padded up to 4', () => {
    const ssd = suggestPlaces('SSD', 'Sunnyside');
    expect(ssd[0]).toBe('Sunnyside Outdoor Skating Rink');
    expect(ssd[1]).toBe('Calgary Curling Club');
    expect(ssd).toHaveLength(4);
  });
  it('builds local suggestions for communities without named OSM overrides', () => {
    const mah = suggestPlaces('MAH', 'Mahogany');
    expect(mah).toEqual(['Mahogany park', 'Mahogany outdoor rink', 'Mahogany pathway', 'Mahogany community hall']);
  });
  it('falls back to Calgary landmarks when no community is given', () => {
    expect(suggestPlaces(null, null)).toEqual(['Fish Creek Park', 'Nose Hill Park', 'Bow River pathway', 'Fort Calgary']);
  });
});
