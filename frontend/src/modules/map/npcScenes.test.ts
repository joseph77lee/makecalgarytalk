import { describe, expect, it } from 'vitest';
import type { DayPart } from '../common';
import { PLAZA } from './cityData';
import { buildAnimalWorld, buildNpcWorld, buildObstacles } from './lifeWorld';
import type { LifeEra } from './npcLife';
import { initialState, population, react, settle, stepNpc, stepPlay, type NpcContext } from './npcSim';
import { chessSeat, LOG_GAP, newStagehand, SCENE_KINDS, sceneOf, stepScenes, type SceneKind } from './npcScenes';
import { newSettlement, stepHands } from './npcWork';
import { animals, stepAnimal } from './lifeSim';
import { wearsHat } from './lifeModels';
import { railwayFootprints, railwaySpots, TRAIN, trainFront, trainTimes } from './railwayLine';
import { seeded, type Vec2 } from './scene';

const base: NpcContext = { phase: 'day', weather: 'clear', season: 'summer', festival: false, part: 'morning', day: '2026-07-01' };
/** Where the map opens: the fort's gate and the green. */
const VIEW: Vec2 = [0, 8];

function town(era: LifeEra, start: Partial<NpcContext> = {}, active = 0) {
  const obstacles = buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [], extra: era === 'railway' ? railwayFootprints() : [] });
  const world = { ...buildNpcWorld([], [], PLAZA, obstacles, era === 'railway' ? railwaySpots() : undefined), settlementActive: active };
  const people = population(world, era).map((p) => ({ ...p, hatted: wearsHat(p, era) }));
  const states = people.map(initialState);
  const first = { ...base, ...start };
  people.forEach((p, i) => settle(p, states[i], first, world));
  const place = newSettlement({ part: first.part, weather: first.weather, era });
  const hand = newStagehand();
  const aw = buildAnimalWorld(PLAZA, obstacles);
  const herd = animals(aw, people.filter((p) => p.job === 'elder' || p.job === 'kids').slice(0, 2).map((p) => p.id));
  const rnd = seeded(3);
  for (const a of herd) stepAnimal(a, 0.01, aw, rnd, null, first);
  const said: string[] = [];
  let clock = 0;
  const step = (c: Partial<NpcContext> = {}, dt = 0.1, view = VIEW) => {
    const ctx = { ...first, ...c };
    clock += dt;
    world.routeBudget?.refill();
    people.forEach((p, i) => stepNpc(p, states[i], ctx, world, dt));
    stepHands(people, states, place, { part: ctx.part, weather: ctx.weather, era }, dt);
    for (const a of herd) stepAnimal(a, dt, aw, rnd, null, ctx);
    stepScenes(hand, { specs: people, states, world, ctx, herd, train: era === 'railway' ? trainTimes(clock) : undefined }, view, dt, (_, text) => said.push(text));
    const kids = people.flatMap((spec, i) => (states[i].mode === 'play' && spec.community === null ? [{ spec, s: states[i] }] : []));
    if (kids.length) stepPlay(kids, kids[0].s.goal!.at, world, dt, clock);
  };
  return { world, obstacles, people, states, hand, said, step, herd, now: () => clock };
}
const CASES: [SceneKind, LifeEra, DayPart, Partial<NpcContext>?][] = [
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
  ['hen', 'fort', 'afternoon'],
  ['hen', 'railway', 'afternoon'],
  ['shoe', 'fort', 'afternoon'],
  ['shoe', 'railway', 'morning'],
  ['flag', 'fort', 'dusk'],
  ['flag', 'railway', 'dusk'],
  ['train', 'railway', 'morning'],
  ['train', 'railway', 'afternoon'],
  ['train', 'railway', 'evening'],
  ['wire', 'railway', 'morning'],
  ['hat', 'fort', 'afternoon', { weather: 'chinook', season: 'winter' }],
  ['hat', 'railway', 'afternoon', { weather: 'chinook', season: 'winter' }],
  ['snowball', 'fort', 'afternoon', { weather: 'snow', season: 'winter' }],
];
const DAYS = Array.from({ length: 8 }, (_, i) => `2026-07-0${i + 1}`);

/** Runs until this kind of scene has started and ended; null if the day has none. */
function playOut(kind: SceneKind, era: LifeEra, part: DayPart, watch: (t: ReturnType<typeof town>) => void = () => {}, more: Partial<NpcContext> = {}) {
  for (const day of DAYS) {
    const t = town(era, { part, day, ...more });
    t.hand.ask = kind;
    let cast: number[] | null = null;
    for (let n = 0; n < 4000; n++) {
      t.step();
      const scene = t.hand.scenes.find((x) => x.kind === kind);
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
  it.each(CASES)('%s plays from start to end (%s, %s)', (kind, era, part, more) => {
    let last: Vec2[] | null = null;
    const inside: string[] = [];
    const end = playOut(kind, era, part, (t) => {
      const now = t.states.map((s): Vec2 => [s.x, s.z]);
      // Nobody jumps from one place to another.
      now.forEach((p, i) => last && expect(Math.hypot(p[0] - last[i][0], p[1] - last[i][1]), t.people[i].job).toBeLessThan(0.45));
      last = now;
      for (const id of t.hand.scenes.find((x) => x.kind === kind)?.cast ?? []) {
        const s = t.states[id];
        if ([-0.06, 0.06].every((dx) => [-0.06, 0.06].every((dz) => t.obstacles.covered(s.x + dx, s.z + dz)))) inside.push(`${t.people[id].job} ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
      }
    }, more);
    expect(end, kind).not.toBeNull();
    expect([...new Set(inside)]).toEqual([]);
    expect(end!.cast.length).toBeGreaterThan(1);
    for (const a of end!.herd) expect([a.scene, a.held], a.kind).toEqual([false, null]);
    expect(end!.said.length).toBeGreaterThan(0);
    // Everyone is given back to their day, hands as they should be.
    for (const id of end!.cast) {
      const s = end!.states[id];
      expect([s.scene, s.cue, s.down, s.load === 'log' || s.load === 'hen', s.hatOff]).toEqual([null, null, false, false, null]);
    }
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
  it('carries the hen home in someone’s arms, and the dog runs after her before that', () => {
    let held = 0;
    let chased = 0;
    playOut('hen', 'fort', 'afternoon', (t) => {
      const scene = t.hand.scenes.find((x) => x.kind === 'hen');
      if (!scene) return;
      const [bird, dog] = scene.pets.map((i) => t.herd[i]);
      if (bird.held !== null) {
        held++;
        expect(t.people[bird.held].age).not.toBe('kid');
        expect(Math.hypot(bird.x - t.states[bird.held].x, bird.z - t.states[bird.held].z)).toBeLessThan(0.2);
      } else if (dog && scene.stage >= 2 && scene.stage <= 4 && Math.hypot(bird.x - dog.x, bird.z - dog.z) < 2.5) chased++;
    });
    expect(held).toBeGreaterThan(50);
    expect(chased).toBeGreaterThan(0);
  }, 30_000);
  it('leads the horse round to the smithy and back, never far behind', () => {
    let close = 0;
    const end = playOut('shoe', 'fort', 'afternoon', (t) => {
      const scene = t.hand.scenes.find((x) => x.kind === 'shoe');
      if (!scene) return;
      const horse = t.herd[scene.pets[0]];
      const holder = t.states[scene.cast[0]];
      if (scene.stage === 1 && scene.t > 2) expect(Math.hypot(horse.x - holder.x, horse.z - holder.z)).toBeLessThan(3);
      if (scene.stage === 4) {
        const smith = t.states[scene.cast[1]];
        expect(Math.hypot(horse.x - smith.x, horse.z - smith.z)).toBeLessThan(1.3);
        close++;
      }
    });
    expect(close).toBeGreaterThan(40);
    expect(end!.herd.filter((a) => a.kind === 'horse').every((a) => Math.hypot(a.x + 14, a.z + 2) < 8)).toBe(true);
  }, 30_000);
  it('brings the flag down once an evening, before the children are called', () => {
    const t = town('fort', { part: 'dusk' });
    const order: SceneKind[] = [];
    for (let n = 0; n < 2400; n++) {
      const before = t.hand.scenes.length;
      t.step();
      if (t.hand.scenes.length > before) order.push(t.hand.scenes[t.hand.scenes.length - 1].kind);
    }
    expect(order.filter((k) => k === 'flag')).toHaveLength(1);
    expect(order.indexOf('flag')).toBeLessThan(order.indexOf('call'));
    expect(t.hand.lowered).toBe(true);
    t.step({ part: 'evening' });
    expect(t.hand.lowered).toBe(false);
  }, 30_000);
  it('tells who is in which scene', () => {
    const t = town('fort', { part: 'afternoon' });
    for (let n = 0; n < 1200 && !t.hand.scenes.length; n++) t.step();
    const scene = t.hand.scenes[0];
    expect(sceneOf(t.hand, scene.cast[0])).toBe(scene.kind);
    expect(t.people.some((p) => sceneOf(t.hand, p.id) === null)).toBe(true);
  });
});

describe('the trains', () => {
  it('runs people by the same timetable as the train on the map', () => {
    for (let t = 0; t < 400; t += 0.25) {
      const { till } = trainTimes(t);
      expect(trainFront(0, t).moving, `${t}`).toBe(!(till <= 0 && till > -TRAIN.stop));
      if (till > 0 && till < 15) expect(trainFront(0, t).s).toBeLessThan(0);
    }
  });
  it('has the staff meet every train by day, with at most three others, a different few each time', () => {
    const t = town('railway', { part: 'afternoon' });
    const met = new Map<number, number[]>();
    for (let n = 0; n < 9000; n++) {
      t.step();
      const scene = t.hand.scenes.find((x) => x.kind === 'train');
      if (scene) met.set(t.hand.train, scene.cast);
    }
    const trains = trainTimes(t.now()).n;
    expect(met.size).toBeGreaterThanOrEqual(trains - 1);
    const others = [...met.values()].map((cast) => cast.filter((id) => !['station_master', 'porter'].includes(t.people[id].job)));
    for (const [n, cast] of met) expect(cast.some((id) => t.people[id].job === 'station_master'), `train ${n}`).toBe(true);
    expect(Math.max(...others.map((o) => o.length))).toBeLessThanOrEqual(3);
    expect(new Set(others.map((o) => [...o].sort().join())).size).toBeGreaterThan(2);
  }, 30_000);
  it('has everybody in place before the train stops, and the trunk goes to the store', () => {
    let late = 0;
    let trunk = false;
    playOut('train', 'railway', 'afternoon', (t) => {
      const scene = t.hand.scenes.find((x) => x.kind === 'train');
      const { till } = trainTimes(t.now());
      if (scene?.stage === 0 && till < -1) late++;
      if (t.states.some((s, i) => t.people[i].job === 'porter' && s.load === 'crate')) trunk = true;
    });
    expect(late).toBeLessThan(25);
    expect(trunk).toBe(true);
  }, 30_000);
  it('nobody meets a train at night or in a storm, and there are none in the Fort Era', () => {
    for (const c of [{ part: 'night' }, { weather: 'storm' }] as Partial<NpcContext>[]) {
      const t = town('railway', c);
      for (let n = 0; n < 1500; n++) t.step();
      expect(t.hand.train).toBe(-1);
    }
    const t = town('fort');
    for (let n = 0; n < 1500; n++) t.step();
    expect(t.hand.train).toBe(-1);
  }, 30_000);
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
    // Four mornings: how many meet on the way differs from day to day.
    let greetings = 0;
    for (const day of DAYS.slice(0, 4)) {
      const t = town('fort', { part: 'morning', day });
      let before = t.states.map((s) => s.greet);
      for (let n = 0; n < 3000; n++) {
        t.step();
        t.states.forEach((s, i) => {
          if (s.greet > before[i]) greetings++;
        });
        before = t.states.map((s) => s.greet);
      }
    }
    expect(greetings).toBeGreaterThan(12);
    expect(greetings).toBeLessThan(800);
  }, 30_000);
});
