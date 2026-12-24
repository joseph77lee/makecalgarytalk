import { describe, expect, it } from 'vitest';
import { ERA_ROADMAP, milestoneState, milestoneThresholdLabel } from './roadmap';
import { chapterLabel, parseEraStatus, progressLine, progressPercent } from './status';

const fort = (residents: number, extra: Record<string, unknown> = {}) => ({
  residents,
  era: { n: 1, key: 'fort', name: 'Fort Era', years: '1875–1882' },
  next: { n: 2, key: 'railway', name: 'Railway & Town', years: '1883–1893', threshold: 50, left: Math.max(0, 50 - residents), teaser: residents >= 30, coming_soon: false },
  reached: [{ n: 1, key: 'fort', calgary_day: '2026-01-01', residents: 0 }],
  museum: [],
  arrival: null,
  market_open: false,
  ...extra,
});

describe('era status', () => {
  it('parses the server status, and refuses a broken one', () => {
    const s = parseEraStatus(fort(12));
    expect(s.era.key).toBe('fort');
    expect(s.next).toMatchObject({ key: 'railway', left: 38, teaser: false, comingSoon: false });
    expect(() => parseEraStatus({ ...fort(12), era: { n: 1, key: 'atlantis', name: 'x', years: 'y' } })).toThrow(/era key/);
    expect(() => parseEraStatus({ ...fort(12), residents: undefined })).toThrow(/residents/);
  });

  it('shows the way to the railway, then the way to the next era', () => {
    expect(progressLine(parseEraStatus(fort(1)))).toBe('1 resident · 49 more until the railway arrives');
    expect(progressLine(parseEraStatus(fort(49)))).toBe('49 residents · 1 more until the railway arrives');
    expect(progressPercent(parseEraStatus(fort(25)))).toBe(50);
    const railway = parseEraStatus({
      residents: 120,
      era: { n: 2, key: 'railway', name: 'Railway & Town', years: '1883–1893' },
      next: { n: 3, key: 'sandstone', name: 'Sandstone City', years: '1894–1911', threshold: 300, left: 180, teaser: true, coming_soon: false },
      reached: [
        { n: 1, key: 'fort', calgary_day: '2026-01-01', residents: 0 },
        { n: 2, key: 'railway', calgary_day: '2026-12-14', residents: 50 },
      ],
      museum: [{ n: 1, key: 'fort', name: 'Fort Era', calgary_day: '2026-12-14' }],
      arrival: { n: 2, key: 'railway', name: 'Railway & Town' },
      market_open: true,
    });
    expect(chapterLabel(railway.era)).toBe('Ch. 2 · Railway & Town 1883');
    expect(progressLine(railway)).toBe('120 residents · Sandstone City at 300 residents');
    // From 50 (when the railway came) to 300: 120 is 28 % of the way.
    expect(progressPercent(railway)).toBe(28);
    expect(railway.arrival?.key).toBe('railway');
    expect(railway.marketOpen).toBe(true);
  });

  it('says "coming soon" when the city outgrows what is built', () => {
    const s = parseEraStatus({
      ...fort(310),
      era: { n: 2, key: 'railway', name: 'Railway & Town', years: '1883–1893' },
      next: { n: 3, key: 'sandstone', name: 'Sandstone City', years: '1894–1911', threshold: 300, left: 0, teaser: true, coming_soon: true },
    });
    expect(progressLine(s)).toBe('310 residents · Sandstone City is coming soon');
  });

  it('classifies era roadmap milestones across current, reached, next, and future eras', () => {
    expect(ERA_ROADMAP).toHaveLength(8);
    expect(ERA_ROADMAP[0].threshold).toBe(0);
    expect(ERA_ROADMAP[1].threshold).toBe(50);
    expect(milestoneState(ERA_ROADMAP[0], 1)).toBe('current');
    expect(milestoneState(ERA_ROADMAP[1], 1)).toBe('next');
    expect(milestoneState(ERA_ROADMAP[2], 1)).toBe('future');
    expect(milestoneState(ERA_ROADMAP[0], 2)).toBe('reached');
    expect(milestoneState(ERA_ROADMAP[1], 2)).toBe('current');
    expect(milestoneState(ERA_ROADMAP[2], 2)).toBe('next');
    expect(milestoneThresholdLabel(ERA_ROADMAP[0])).toBe('Start');
    expect(milestoneThresholdLabel(ERA_ROADMAP[1])).toBe('50 residents');
    expect(milestoneThresholdLabel(ERA_ROADMAP[7])).toBe('30,000 residents');
  });
});
