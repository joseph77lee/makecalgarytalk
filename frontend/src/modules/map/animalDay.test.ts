import { describe, expect, it } from 'vitest';
import type { DayPart } from '../common';
import { PLAZA } from './cityData';
import { animals, stepAnimal, stepTraveller, tapAnimal, travellers, type Animal, type AnimalContext } from './lifeSim';
import { buildAnimalWorld, buildObstacles } from './lifeWorld';
import { COMMON_PLACES } from './npcPlaces';
import { seeded } from './scene';

const obstacles = buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [] });
const world = buildAnimalWorld(PLAZA, obstacles);
const PARTS: DayPart[] = ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening', 'night'];
/** The herd after `secs` of each context in turn. */
function days(...seq: [Partial<AnimalContext>, number][]) {
  const herd = animals(world, []);
  const rnd = seeded(4);
  let worst = 0;
  for (const [c, secs] of seq)
    for (let t = 0; t < secs * 10; t++)
      for (const a of herd) {
        const [x, z] = [a.x, a.z];
        const was = a.inside;
        stepAnimal(a, 0.1, world, rnd, null, { part: 'morning', weather: 'clear', ...c });
        if (a.kind !== 'bird' && a.key && t > 0 && !was) worst = Math.max(worst, Math.hypot(a.x - x, a.z - z));
      }
  return { herd, worst, of: (k: Animal['kind']) => herd.filter((a) => a.kind === k) };
}

describe('the animals’ day', () => {
  it('opens at night with no two of a kind lying on each other', () => {
    for (const part of ['night', 'afternoon'] as const) {
      const { of } = days([{ part }, 0.1]);
      for (const kind of ['bison', 'deer'] as const) {
        const list = of(kind);
        expect(list.length).toBeGreaterThan(1);
        list.forEach((a, i) => list.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z), `${kind} ${part}`).toBeGreaterThan(1.3)));
      }
    }
  });
  it('waters the horses at dawn, lets them graze, and stables them at dusk', () => {
    const t = COMMON_PLACES.trough;
    for (const a of days([{ part: 'dawn' }, 2]).of('horse')) expect(Math.hypot(a.x - t[0], a.z - t[1])).toBeLessThan(1.6);
    for (const a of days([{ part: 'dawn' }, 2], [{ part: 'morning' }, 60]).of('horse')) expect(Math.hypot(a.x - world.paddock[0], a.z - world.paddock[1])).toBeLessThan(6);
    const end = days([{ part: 'afternoon' }, 10], [{ part: 'dusk' }, 60]);
    expect(end.of('horse').every((a) => a.inside)).toBe(true);
    expect(end.worst).toBeLessThan(0.4);
  });
  it('shuts the hens in at dusk and lets them out in the morning', () => {
    const end = days([{ part: 'afternoon' }, 5], [{ part: 'dusk' }, 40]);
    expect(end.of('chicken').every((a) => a.inside)).toBe(true);
    const next = days([{ part: 'night' }, 3], [{ part: 'dawn' }, 40]);
    expect(next.of('chicken').some((a) => a.inside)).toBe(false);
  });
  it('lays the dog by the fire, the bison down on the prairie, and takes the birds from the sky', () => {
    const { of } = days([{ part: 'dusk' }, 5], [{ part: 'evening' }, 60]);
    for (const a of of('dog')) expect([a.lying, Math.hypot(a.x - COMMON_PLACES.fire[0], a.z - COMMON_PLACES.fire[1]) < 2.2]).toEqual([1, true]);
    expect(of('bison').every((a) => a.lying === 1)).toBe(true);
    expect(of('bird').every((a) => a.inside)).toBe(true);
    expect(days([{ part: 'night' }, 2], [{ part: 'morning' }, 30]).of('bird').some((a) => a.inside)).toBe(false);
  });
  it('brings deer nearer the fort when it is quiet, and back to the woods by day', () => {
    const far = (l: Animal[]) => l.reduce((sum, a) => sum + Math.hypot(a.x, a.z), 0) / l.length;
    const day = days([{ part: 'afternoon' }, 5]);
    const night = days([{ part: 'dusk' }, 5], [{ part: 'evening' }, 120]);
    expect(far(night.of('deer'))).toBeLessThan(far(day.of('deer')) - 8);
  });
  it('has every tame animal under a roof in a storm, quickly', () => {
    const { herd } = days([{ part: 'afternoon' }, 5], [{ part: 'afternoon', weather: 'storm' }, 30]);
    for (const a of herd.filter((x) => ['horse', 'chicken', 'dog', 'bird'].includes(x.kind))) expect(a.inside, a.kind).toBe(true);
  });
  it('never leaves one inside a building or the water, or stuck at a door', () => {
    for (const weather of ['clear', 'rain', 'snow', 'storm'])
      for (const a of days(...PARTS.map((part): [Partial<AnimalContext>, number] => [{ part, weather }, 70])).herd)
        if (a.kind !== 'bird' && !a.inside) expect(obstacles.covered(a.x, a.z), `${a.kind} ${weather}`).toBe(false);
  });
});

describe('a tapped animal', () => {
  const tapped = (kind: Animal['kind']) => {
    const { herd, of } = days([{ part: 'afternoon' }, 3]);
    void herd;
    const a = of(kind)[0];
    a.path = [];
    const from = [a.x, a.z];
    tapAnimal(a, 0, world);
    const rnd = seeded(9);
    const first = [a.tapped, a.flap];
    for (let t = 0; t < 25; t++) stepAnimal(a, 0.1, world, rnd, null, { part: 'afternoon', weather: 'clear' });
    return { a, moved: Math.hypot(a.x - from[0], a.z - from[1]), south: a.z - from[1], first };
  };
  it('a hen flaps off and a deer bolts, away from whoever tapped; a dog comes nearer', () => {
    expect(tapped('chicken').moved).toBeGreaterThan(1);
    expect(tapped('chicken').first[1]).toBeGreaterThan(0);
    expect(tapped('chicken').south).toBeLessThan(0.1);
    expect(tapped('deer').moved).toBeGreaterThan(3);
    expect(tapped('dog').south).toBeGreaterThan(0.5);
  });
  it('a horse and a bison stay where they are', () => {
    for (const k of ['horse', 'bison'] as const) expect(tapped(k).moved, k).toBeLessThan(0.6);
  });
});

it('riders and carts wait out a storm at the end of their trail', () => {
  const r = travellers([[[0, 0], [10, 0]]])[0];
  for (let i = 0; i < 400; i++) stepTraveller(r, 0.1, true);
  expect(r.away).toBe(true);
  for (let i = 0; i < 60; i++) stepTraveller(r, 0.1);
  expect([r.away, r.rest <= 0]).toEqual([false, true]);
});
