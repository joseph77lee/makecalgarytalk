import { describe, expect, it } from 'vitest';
import { GUIDE_CARDS } from './guideCards';
import { guideDone, type GuideInput } from './guideDone';

const fresh: GuideInput = {
  hasCommunity: true,
  customized: false,
  mine: true,
  inTutorial: true,
  attendedToday: false,
  verified: false,
  helpedElsewhere: false,
  invited: 0,
  linked: false,
  hallBuilt: false,
};

describe('starter guide ticks (v1.57 §5.3)', () => {
  it('a brand-new player has only picked a neighbourhood', () => {
    const done = guideDone(fresh);
    expect(GUIDE_CARDS.filter((c) => done[c.key]).map((c) => c.key)).toEqual(['neighbourhood']);
  });

  it('ticks each card once it is done', () => {
    const done = guideDone({ ...fresh, customized: true, inTutorial: false, attendedToday: true, verified: true, helpedElsewhere: true, invited: 1, linked: true, hallBuilt: true });
    expect(GUIDE_CARDS.filter((c) => !done[c.key]).map((c) => c.key)).toEqual([]);
  });

  it('on another community\'s island: my tutorial and Hall are unknown, help elsewhere still counts', () => {
    const visiting = { ...fresh, mine: false, inTutorial: false, hallBuilt: true };
    expect(guideDone(visiting)).toMatchObject({ help: false, hall: false });
    expect(guideDone({ ...visiting, helpedElsewhere: true }).help).toBe(true);
  });

  it('the check-in tick is for today only', () => {
    expect(guideDone({ ...fresh, attendedToday: false }).checkIn).toBe(false);
  });

  it('has cards in play order with the Hall (the goal, it opens the news) last', () => {
    expect(GUIDE_CARDS.map((c) => c.key)).toEqual(['neighbourhood', 'villager', 'help', 'checkIn', 'resident', 'elsewhere', 'invite', 'link', 'hall']);
    expect(GUIDE_CARDS.at(-1)?.goal).toBe(true);
  });
});
