import { describe, expect, it } from 'vitest';
import { HINT_TEXTS, hintsFor, type HintInput } from './hints';

const base: HintInput = {
  mine: true,
  inTutorial: false,
  communityName: 'Mahogany',
  verified: false,
  linked: false,
  hallBuilt: false,
  hasPosts: false,
  readyTomorrow: [],
  customized: true,
  attendedToday: true,
  tutorialDoneToday: false,
  helpedElsewhere: true,
};

describe('hint bubbles (v1.55 §7.3)', () => {
  it('a Visitor in my community hears about verification, the Hall and news', () => {
    const h = hintsFor(base);
    expect(h[0]).toBe('Check in from Mahogany on 3 days to become a resident!');
    expect(h).toContain(HINT_TEXTS.residentsBuildHall);
    expect(h).toContain(HINT_TEXTS.hallOpensNews);
    expect(h).not.toContain(HINT_TEXTS.linkForHall);
  });

  it('a resident without a linked account hears about linking, never about verifying', () => {
    const h = hintsFor({ ...base, verified: true });
    expect(h[0]).toBe(HINT_TEXTS.linkForHall);
    expect(h.some((t) => t.startsWith('Check in'))).toBe(false);
  });

  it('a linked resident is asked to finish the Hall; once it stands, nothing about it', () => {
    expect(hintsFor({ ...base, verified: true, linked: true })[0]).toBe(HINT_TEXTS.buildHall);
    const after = hintsFor({
      ...base,
      verified: true,
      linked: true,
      hallBuilt: true,
    });
    expect(after.some((t) => t.includes('Hall'))).toBe(false);
  });

  it('names places ready tomorrow', () => {
    expect(hintsFor({ ...base, readyTomorrow: ['Little Free Library'] })).toContain('Our Little Free Library will be ready tomorrow!');
  });

  it('rests while visiting, during the tutorial, and once the Hall stands and posts ride the villagers', () => {
    expect(hintsFor({ ...base, mine: false })).toEqual([]);
    expect(hintsFor({ ...base, inTutorial: true })).toEqual([]);
    expect(
      hintsFor({
        ...base,
        verified: true,
        linked: true,
        hallBuilt: true,
        hasPosts: true,
      }),
    ).toEqual([]);
  });

  it('starter hints (v1.57 §7.3) come only while not done', () => {
    const fresh = { ...base, customized: false, attendedToday: false, helpedElsewhere: false };
    expect(hintsFor(fresh)).toEqual(expect.arrayContaining([HINT_TEXTS.customize, HINT_TEXTS.checkIn, HINT_TEXTS.helpElsewhere]));
    const h = hintsFor(base);
    for (const t of [HINT_TEXTS.customize, HINT_TEXTS.checkIn, HINT_TEXTS.helpElsewhere]) expect(h).not.toContain(t);
    // no check-in hint on the tutorial day: the Welcome sign takes check-ins from the next day
    expect(hintsFor({ ...fresh, tutorialDoneToday: true })).not.toContain(HINT_TEXTS.checkIn);
    // a resident with everything else to do still hears them, after the main next step
    const resident = hintsFor({ ...fresh, verified: true });
    expect(resident[0]).toBe(HINT_TEXTS.linkForHall);
    expect(resident).toContain(HINT_TEXTS.customize);
    expect(hintsFor({ ...fresh, mine: false })).toEqual([]);
    expect(hintsFor({ ...fresh, inTutorial: true })).toEqual([]);
  });

  it('every hint is one plain sentence without emoji', () => {
    const all = [
      ...hintsFor({ ...base, customized: false, attendedToday: false, helpedElsewhere: false }),
      ...hintsFor(base),
      ...hintsFor({ ...base, verified: true }),
      ...hintsFor({
        ...base,
        verified: true,
        linked: true,
        readyTomorrow: ['Splash park'],
      }),
    ];
    for (const t of all) {
      expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(t.split(/[.!?]\s/).length).toBe(1);
      expect(t.split(' ').length).toBeLessThanOrEqual(12);
    }
  });
});
