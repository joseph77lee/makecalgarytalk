import { describe, expect, it } from 'vitest';
import type { QueueState } from './actionQueue';
import type { ServerCommunityState, ServerProject } from './api';
import { todayHelps, todayShare, todayShares } from './todayHelp';
import { toViewState } from './toViewState';

const project = (over: Partial<ServerProject> = {}): ServerProject => ({
  id: 'p1',
  building_key: 'basketball',
  title: 'Basketball court',
  level: 1,
  required: 5,
  progress: 0,
  stage: 'scaffolding',
  today: 0,
  ...over,
});

const queue = (today: Record<string, number>, pending: string[] = []): QueueState => ({
  serverEnergyLeft: 3,
  energyMax: 3,
  day: '2026-12-03',
  today,
  pending: pending.map((projectId, i) => ({ id: `a${i}`, projectId, sending: false })),
});

describe("today's helps on the bars (v1.60 §7.6)", () => {
  it("counts everyone's helps the server reported", () => {
    expect(todayHelps(project({ today: 2 }), null, {})).toBe(2);
    expect(todayHelps(project({ today: undefined }), null, {})).toBe(0);
  });

  it('adds my helps confirmed or waiting since the state was loaded, without counting them twice', () => {
    // at load: server today 2, of which 1 was mine; since then 1 more confirmed and 1 waiting
    expect(todayHelps(project({ today: 2 }), queue({ p1: 2 }, ['p1']), { p1: 1 })).toBe(4);
    // nothing new since the load
    expect(todayHelps(project({ today: 2 }), queue({ p1: 1 }), { p1: 1 })).toBe(2);
    // helps on another project do not count here
    expect(todayHelps(project({ today: 0 }), queue({ p2: 3 }, ['p2']), {})).toBe(0);
  });

  it('never goes below the server count (a rolled-back help after the load)', () => {
    expect(todayHelps(project({ today: 3 }), queue({}), { p1: 2 })).toBe(3);
  });

  it('is a share of the required, capped at what is still missing', () => {
    expect(todayShare(project({ required: 5, progress: 0 }), 2)).toBeCloseTo(0.4);
    expect(todayShare(project({ required: 5, progress: 4 }), 3)).toBeCloseTo(0.2);
    expect(todayShare(project({ required: 5, progress: 5 }), 3)).toBe(0);
    expect(todayShare(project({ required: 0 }), 3)).toBe(0);
  });

  it('maps every active project by building key and leaves out projects with no help today', () => {
    const server = { projects: [project({ today: 1 }), project({ id: 'p2', building_key: 'rink', required: 8 })] } as unknown as ServerCommunityState;
    expect(todayShares(server, null, {})).toEqual({ basketball: 0.2 });
  });

  it('reaches the island view only for places under construction, and not during the tutorial', () => {
    const building = (key: string, status: 'building' | 'built' | 'locked') => ({ key, name: key, track: 'community', step: 1, stage: 0, landmark_order: null, tiles: [2, 2], site: 'park', status, level: 1, progress: 0, remaining: null });
    const server = {
      me: null,
      community: { name: 'Varsity', land_stage: 1, vitality: null, mini_villagers: 3 },
      buildings: [building('basketball', 'building'), building('welcome-sign', 'built'), building('rink', 'locked')],
      today_actions: [],
      projects: [],
    } as unknown as ServerCommunityState;
    const today = { basketball: 0.4, 'welcome-sign': 0.5, rink: 0.5 };
    const v = toViewState(server, false, today);
    expect(v.buildings.map((b) => b.today)).toEqual([0.4, 0, 0]);
    const inTutorial = { ...server, me: { tutorial_project: { building_key: 'welcome-sign', progress: 1, required: 3 } } } as unknown as ServerCommunityState;
    expect(toViewState(inTutorial, false, today).buildings.map((b) => b.today ?? 0)).toEqual([0, 0, 0]);
  });
});
