import { describe, expect, it } from 'vitest';
import type { DayPart } from '../common';
import { PLAZA } from './cityData';
import { buildNpcWorld, buildObstacles } from './lifeWorld';
import type { LifeEra } from './npcLife';
import { initialState, population, react, settle, stepNpc, stepPlay, type NpcContext } from './npcSim';
import { chessSeat, LOG_GAP, newStagehand, SCENE_KINDS, sceneOf, stepScenes, type SceneKind } from './npcScenes';
import { newSettlement, stepHands } from './npcWork';
import { railwayFootprints, railwaySpots } from './railwayLine';
import type { Vec2 } from './scene';

const base: NpcContext = { phase: 'day', weather: 'clear', season: 'summer', festival: false, part: 'morning', day: '2026-07-01' };
/** Where the map opens: the fort's gate and the green. */
const VIEW: Vec2 = [0, 8];

function town(era: LifeEra, start: Partial<NpcContext> = {}, active = 0) {
  const obstacles = buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [], extra: era === 'railway' ? railwayFootprints() : [] });
  const world = { ...buildNpcWorld([], [], PLAZA, obstacles, era === 'railway' ? railwaySpots() : undefined), settlementActive: active };
  const people = population(world, era);
  const states = people.map(initialState);
  const first = { ...base, ...start };
  people.forEach((p, i) => settle(p, states[i], first, world));
  const place = newSettlement({ part: first.part, weather: first.weather, era });
  const hand = newStagehand();
  const said: string[] = [];
  let clock = 0;
  const step = (c: Partial<NpcContext> = {}, dt = 0.1, view = VIEW) => {
    const ctx = { ...first, ...c };
    clock += dt;
    world.routeBudget?.refill();
    people.forEach((p, i) => stepNpc(p, states[i], ctx, world, dt));
    stepHands(people, states, place, { part: ctx.part, weather: ctx.weather, era }, dt);
    stepScenes(hand, { specs: people, states, world, ctx }, view, dt, (_, text) => said.push(text));
    const kids = people.flatMap((spec, i) => (states[i].mode === 'play' && spec.community === null ? [{ spec, s: states[i] }] : []));
    if (kids.length) stepPlay(kids, kids[0].s.goal!.at, world, dt, clock);
  };
  return { world, obstacles, people, states, hand, said, step };
}
const CASES: [SceneKind, LifeEra, DayPart][] = [
  ['call', 'fort', 'dusk'],
  ['call', 'railway', 'dusk'],
  ['race', 'fort', 'afternoon'],
  ['race', 'railway', 'afternoon'],
  ['talk', 'fort', 'morning'],
  ['talk', 'railway', 'afternoon'],
  ['dinner', 'fort', 'midday'],
  ['dinner', 'railway', 'midday'],
  ['log', 'fort', 'morning'],
  ['story', 'fort', 'evening'],
  ['story', 'railway', 'evening'],
  ['tale', 'fort', 'afternoon'],
  ['chess', 'fort', 'evening'],
];
const DAYS = Array.from({ length: 8 }, (_, i) => `2026-07-0${i + 1}`);

/** Runs until this kind of scene has started and ended; null if the day has none. */
function playOut(kind: SceneKind, era: LifeEra, part: DayPart, watch: (t: ReturnType<typeof town>) => void = () => {}) {
  for (const day of DAYS) {
    const t = town(era, { part, day });
    t.hand.ask = kind;
    let cast: number[] | null = null;
    for (let n = 0; n < 4000; n++) {
      t.step();
      const scene = t.hand.scenes[0];
      if (scene && !cast) cast = [...scene.cast];
      if (cast) watch(t);
      if (cast && !scene) return { ...t, cast };
    }
    expect(cast, `${kind} got stuck on ${day}`).toBeNull();
  }
  return null;
}

describe('small scenes', () => {
  it('has a case here for every kind', () => {
    expect(new Set(CASES.map((c) => c[0]))).toEqual(new Set(SCENE_KINDS));
  });
  it.each(CASES)('%s plays from start to end (%s, %s)', (kind, era, part) => {
    let last: Vec2[] | null = null;
    const inside: string[] = [];
    const end = playOut(kind, era, part, (t) => {
      const now = t.states.map((s): Vec2 => [s.x, s.z]);
      // Nobody jumps from one place to another.
      now.forEach((p, i) => last && expect(Math.hypot(p[0] - last[i][0], p[1] - last[i][1]), t.people[i].job).toBeLessThan(0.45));
      last = now;
      for (const id of t.hand.scenes[0]?.cast ?? []) {
        const s = t.states[id];
        if ([-0.06, 0.06].every((dx) => [-0.06, 0.06].every((dz) => t.obstacles.covered(s.x + dx, s.z + dz)))) inside.push(`${t.people[id].job} ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
      }
    });
    expect(end, kind).not.toBeNull();
    expect([...new Set(inside)]).toEqual([]);
    expect(end!.cast.length).toBeGreaterThan(1);
    expect(end!.said.length).toBeGreaterThan(0);
    // Everyone is given back to their day, hands as they should be.
    for (const s of end!.states) expect([s.scene, s.cue, s.down, s.load === 'log']).toEqual([null, null, false, false]);
    for (let n = 0; n < 900; n++) end!.step({ weather: 'storm' });
    for (const id of end!.cast) expect(end!.states[id].mode, end!.people[id].job).toBe('indoors');
  }, 30_000);

  it('the children who were called stay in, and the next home’s are called after them', () => {
    const t = town('fort', { part: 'dusk' });
    const kids = t.people.filter((p) => p.job === 'kids');
    expect(kids.every((k) => t.states[k.id].mode === 'play')).toBe(true);
    const callers = new Set<string>();
    for (let n = 0; n < 2600; n++) {
      t.step();
      for (const x of t.hand.scenes) if (x.kind === 'call') callers.add(t.people[x.cast[0]].job);
    }
    expect(callers).toEqual(new Set(['laundress', 'teacher']));
    expect(kids.every((k) => t.states[k.id].mode === 'indoors')).toBe(true);
  }, 30_000);
  it('keeps the log between the two who carry it', () => {
    const gaps: number[] = [];
    playOut('log', 'fort', 'morning', (t) => {
      const scene = t.hand.scenes[0];
      if (!scene || t.states[scene.cast[0]].load !== 'log' || scene.t < 2) return;
      const [a, b] = scene.cast.map((id) => t.states[id]);
      gaps.push(Math.hypot(a.x - b.x, a.z - b.z));
    });
    expect(gaps.length).toBeGreaterThan(100);
    expect(Math.min(...gaps)).toBeGreaterThan(LOG_GAP * 0.7);
    expect(Math.max(...gaps)).toBeLessThan(LOG_GAP * 1.15);
  }, 30_000);
  it('waits while one of them answers a tap', () => {
    const t = town('fort', { part: 'evening' });
    t.hand.ask = 'story';
    for (let n = 0; n < 600 && !t.hand.scenes.length; n++) t.step();
    const scene = t.hand.scenes[0];
    const s = t.states[scene.cast[0]];
    for (let n = 0; n < 62; n++) t.step();
    const before = scene.stage;
    react(s, 'laugh', null, 1.5);
    for (let n = 0; n < 12; n++) t.step();
    expect([scene.stage, s.mode]).toEqual([before, 'react']);
    for (let n = 0; n < 15; n++) t.step();
    expect(s.mode).toBe('scene');
  });
  it('ends at once in a storm', () => {
    const t = town('fort', { part: 'afternoon' });
    for (let n = 0; n < 1200 && !t.hand.scenes.length; n++) t.step();
    expect(t.hand.scenes.length).toBeGreaterThan(0);
    t.step({ weather: 'storm' });
    expect(t.hand.scenes).toEqual([]);
    expect(t.states.every((s) => s.scene === null)).toBe(true);
  });
  it('sets the chess players on open ground', () => {
    const { world } = town('fort');
    for (const i of [0, 1] as const) expect(world.walkable(...chessSeat(i))).toBe(true);
  });
  it('tells who is in which scene', () => {
    const t = town('fort', { part: 'afternoon' });
    for (let n = 0; n < 1200 && !t.hand.scenes.length; n++) t.step();
    const scene = t.hand.scenes[0];
    expect(sceneOf(t.hand, scene.cast[0])).toBe(scene.kind);
    expect(t.people.some((p) => sceneOf(t.hand, p.id) === null)).toBe(true);
  });
});

describe('a living day', () => {
  const PARTS: DayPart[] = ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening'];
  it.each(['fort', 'railway'] as const)('shows a scene near the gate within two minutes, all day long (%s)', (era) => {
    const quiet: string[] = [];
    const kinds = new Set<SceneKind>();
    for (const day of DAYS.slice(0, 4))
      for (const part of PARTS) {
        const t = town(era, { part, day });
        let none = 0;
        let worst = 0;
        for (let n = 0; n < 3600; n++) {
          t.step();
          const near = t.hand.scenes.filter((s) => s.near);
          near.forEach((s) => kinds.add(s.kind));
          none = near.length ? 0 : none + 0.1;
          worst = Math.max(worst, none);
        }
        if (worst > 120) quiet.push(`${part} ${day} ${Math.round(worst)}s`);
      }
    expect(quiet).toEqual([]);
    expect(kinds.size).toBeGreaterThanOrEqual(era === 'fort' ? 6 : 5);
  }, 120_000);
  it('is the same for everyone on one day and different on another', () => {
    const run = (day: string) => {
      const t = town('fort', { part: 'evening', day });
      const seen: string[] = [];
      for (let n = 0; n < 3000; n++) {
        t.step();
        for (const s of t.hand.scenes) if (s.stage === 0 && s.t <= 0.11) seen.push(s.kind);
      }
      return seen.join();
    };
    expect(run(DAYS[0])).toBe(run(DAYS[0]));
    expect(new Set(DAYS.map(run)).size).toBeGreaterThan(2);
  }, 30_000);
  it('has people greet each other in passing, without stopping, and not again straight away', () => {
    const t = town('fort', { part: 'morning' });
    let greetings = 0;
    let before = t.states.map((s) => s.greet);
    for (let n = 0; n < 3000; n++) {
      t.step();
      t.states.forEach((s, i) => {
        if (s.greet > before[i]) greetings++;
      });
      before = t.states.map((s) => s.greet);
    }
    expect(greetings).toBeGreaterThan(3);
    expect(greetings).toBeLessThan(200);
  }, 30_000);
});
