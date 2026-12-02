import { describe, expect, it } from 'vitest';
import { developmentLevel } from './development';

const b = (key: string, status: 'built' | 'building' | 'locked' = 'built', level = 1) => ({ key, status, level });

describe('developmentLevel (same rule as gamecore.development_level, requirement v1.55 §7.4)', () => {
  it('follows the building tree', () => {
    expect(developmentLevel([])).toBe(0);
    expect(developmentLevel([b('welcome-sign', 'building')])).toBe(0);
    expect(developmentLevel([b('welcome-sign')])).toBe(1);
    expect(developmentLevel([b('welcome-sign'), b('playground'), b('real.splash-park@MAH')])).toBe(1); // nature and starter steps do not raise the level
    expect(developmentLevel([b('welcome-sign'), b('place.lake.sailing-dock')])).toBe(2); // the first persona place
    expect(developmentLevel([b('welcome-sign'), b('community-hall')])).toBe(3);
    expect(developmentLevel([b('welcome-sign'), b('landmark.mah')])).toBe(4); // the signature landmark
    expect(developmentLevel([b('welcome-sign'), b('neighbourhood-park')])).toBe(1); // the park is a nature step now
  });

  it('a building being upgraded past level 1 still counts', () => {
    expect(developmentLevel([b('welcome-sign', 'building', 2)])).toBe(1);
  });

  it('without a Welcome sign nothing else counts', () => {
    expect(developmentLevel([b('community-hall'), b('neighbourhood-park')])).toBe(0);
  });
});
