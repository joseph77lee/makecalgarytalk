import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseMapBuildings, parseState, percent, timeLeft } from './construction';
import { isVoteHidden, setVoteHidden } from './votePrefs';

const vote = {
  id: 'v1', kind: 'building', closes_at: '2026-12-14T06:00:00Z', closed: false, winner: null, total: 3, my_vote: 'bakery',
  options: [{ key: 'bakery', name: 'Bakery', votes: 2 }, { key: 'well', name: 'Town well', votes: 1 }],
};
const project = { id: 'p1', key: 'well', name: 'Town well', asset_key: 'building.well', goal: 150, earned: 60, started_day: '2026-12-07', completed_day: null, top_contributor: null };

describe('parseState', () => {
  it('parses a vote, a project and buildings', () => {
    const s = parseState({ polity: 'settlement', name: 'Fort Calgary settlement', mine: true, vote, last_vote: null, project, built: [{ ...project, id: 'p0', completed_day: '2026-12-01', top_contributor: 'Ann' }] });
    expect(s.vote?.closesAt.toISOString()).toBe('2026-12-14T06:00:00.000Z');
    expect(s.vote?.myVote).toBe('bakery');
    expect(s.project?.earned).toBe(60);
    expect(s.built[0].topContributor).toBe('Ann');
  });
  it('accepts no vote and no project', () => {
    const s = parseState({ polity: 'c:HIL', name: 'Hillhurst', mine: false, vote: null, last_vote: null, project: null, built: [] });
    expect(s.vote).toBeNull();
    expect(s.project).toBeNull();
  });
  it('rejects a bad closing time', () => expect(() => parseState({ polity: 's', built: [], vote: { ...vote, closes_at: 'soon' } })).toThrow(/construction/));
});

describe('map buildings', () => {
  it('parses lots', () => expect(parseMapBuildings([{ ...project, polity: 'settlement', done: false, lot: 2 }])[0]).toMatchObject({ lot: 2, done: false }));
});

describe('helpers', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  it('says how long a vote has left', () => {
    expect(timeLeft(new Date('2026-12-14T06:00:00Z'), now)).toBe('3 days left');
    expect(timeLeft(new Date('2026-12-11T11:00:00Z'), now)).toBe('23h 00m left');
    expect(timeLeft(new Date('2026-12-10T11:00:00Z'), now)).toBe('closing');
  });
  it('caps progress at 100%', () => {
    expect(percent({ earned: 75, goal: 150 })).toBe(50);
    expect(percent({ earned: 200, goal: 150 })).toBe(100);
  });
});

describe('vote hidden prefs', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('isolates hidden building votes per user', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    setVoteHidden('ann', 'v1', true);
    expect(isVoteHidden('ann', 'v1')).toBe(true);
    expect(isVoteHidden('ben', 'v1')).toBe(false);
    setVoteHidden('ann', 'v1', false);
    expect(isVoteHidden('ann', 'v1')).toBe(false);
  });
});
