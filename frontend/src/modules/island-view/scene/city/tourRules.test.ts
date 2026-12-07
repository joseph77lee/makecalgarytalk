import { describe, expect, it } from 'vitest';
import { TOUR_FILL, blockHeight, blockShare, heroesFor, nudgeApart, railTest } from './tourRules';

const KEYS = ['welcome-sign', 'community-hall', 'place.lake.sailing-dock', 'place.lake.boardwalk', 'landmark.mah', 'landmark-2', 'decoration-1'];

describe('tourist map rules (requirement v1.62 §9)', () => {
  it('fills more of a community with houses at each level, never all of it', () => {
    for (let l = 1; l < TOUR_FILL.length; l++) expect(TOUR_FILL[l]).toBeGreaterThan(TOUR_FILL[l - 1]!);
    expect(TOUR_FILL[0]).toBe(0);
    expect(Math.max(...TOUR_FILL)).toBeLessThan(1);
  });

  it('shows at most two enlarged places, by level', () => {
    expect(heroesFor(0, KEYS)).toEqual([]);
    expect(heroesFor(1, KEYS).map((h) => h.key)).toEqual(['welcome-sign']);
    expect(heroesFor(2, KEYS).map((h) => h.key)).toEqual(['community-hall']);
    expect(heroesFor(3, KEYS).map((h) => h.key)).toEqual(['community-hall', 'place.lake.sailing-dock']);
    expect(heroesFor(4, KEYS).map((h) => h.key)).toEqual(['landmark.mah', 'community-hall']);
    for (let l = 0; l <= 4; l++) expect(heroesFor(l, KEYS).length).toBeLessThanOrEqual(2);
  });

  it('never takes a later-landmark spare lot for the signature landmark, and falls back without one', () => {
    expect(heroesFor(4, KEYS)[0]!.key).toBe('landmark.mah');
    const noLandmark = KEYS.filter((k) => !k.startsWith('landmark.'));
    expect(heroesFor(4, noLandmark).map((h) => h.key)).toEqual(['community-hall', 'place.lake.sailing-dock']);
  });

  it('makes the landmark the biggest place at level 4', () => {
    const [lm, hall] = heroesFor(4, KEYS);
    expect(lm!.scale).toBeGreaterThan(hall!.scale);
  });

  it('pushes the second place clear of the first (there are never more than two), leaves apart ones alone', () => {
    expect(nudgeApart([{ at: [0, 0], r: 1 }, { at: [5, 0], r: 1 }])[1]!.at).toEqual([5, 0]);
    for (const second of [[0.5, 0.3], [0, 0]] as const) {
      const [a, b] = nudgeApart([{ at: [0, 0], r: 1 }, { at: [second[0], second[1]], r: 0.8 }]);
      expect(a!.at).toEqual([0, 0]);
      expect(Math.hypot(b!.at[0] - a!.at[0], b!.at[1] - a!.at[1])).toBeGreaterThanOrEqual(1.8 - 1e-9);
    }
  });

  it('keeps houses and trees off the CTrain: points near a line, at its ends and across cells', () => {
    // a line from (0, 0) to (10, 0) map units, in metres with 250 m a unit, and a bend up to (10, 6)
    const near = railTest([{ points: [0, 0, 2500, 0, 2500, 1500] }], 250);
    expect(near(5, 0.1, 0.16)).toBe(true);
    expect(near(5, 0.3, 0.16)).toBe(false);
    expect(near(10.1, 3, 0.16)).toBe(true);
    expect(near(-0.1, 0, 0.16)).toBe(true);
    expect(near(20, 20, 0.16)).toBe(false);
    expect(railTest([], 250)(0, 0, 1)).toBe(false);
  });
});

describe('map variety (requirement v1.65 §9)', () => {
  const KEYS2 = ['welcome-sign', 'community-hall', 'place.mature-suburb.tennis-courts', 'real.library@BLN', 'landmark.bln'];
  it('from level 3 the community shows its own feature, else its first persona place; the landmark still wins at 4', () => {
    expect(heroesFor(3, KEYS2, 'real.library@BLN').map((h) => h.key)).toEqual(['community-hall', 'real.library@BLN']);
    expect(heroesFor(3, KEYS2, null).map((h) => h.key)).toEqual(['community-hall', 'place.mature-suburb.tennis-courts']);
    expect(heroesFor(3, KEYS2, 'not-on-this-island').map((h) => h.key)).toEqual(['community-hall', 'place.mature-suburb.tennis-courts']);
    expect(heroesFor(4, KEYS2, 'real.library@BLN')[0]!.key).toBe('landmark.bln');
    expect(heroesFor(4, KEYS2.filter((k) => !k.startsWith('landmark')), 'real.library@BLN').map((h) => h.key)).toEqual(['community-hall', 'real.library@BLN']);
  });
  it('apartment blocks: more near downtown, none beyond the reach, never more than about half', () => {
    expect(blockShare(0, 10)).toBeCloseTo(0.55);
    expect(blockShare(5, 10)).toBeCloseTo(0.275);
    expect(blockShare(10, 10)).toBe(0);
    expect(blockShare(30, 10)).toBe(0);
  });
  it('downtown blocks are tall in the core and lower outwards, within limits', () => {
    expect(blockHeight(0, 4, 0.5)).toBeGreaterThan(blockHeight(4, 4, 0.5));
    expect(blockHeight(4, 4, 0.5)).toBeGreaterThan(blockHeight(10, 4, 0.5));
    for (const d of [0, 2, 8, 50]) for (const j of [0, 1]) {
      expect(blockHeight(d, 4, j)).toBeGreaterThanOrEqual(0.16 * 0.75 - 1e-9);
      expect(blockHeight(d, 4, j)).toBeLessThanOrEqual(0.95 * 1.25 + 1e-9);
    }
  });
});
