import { describe, expect, it } from 'vitest';
import type { DayPart } from '../common';
import { jobsOfEra } from '../discovery';
import { PLAZA } from './cityData';
import { fireLit, PEOPLE, planFor, SEATS, type LifeEra } from './npcLife';
import { CABINS, COMMON_PLACES } from './npcPlaces';
import { goalFor, initialState, population, settle, stepNpc, stepPlay, type NpcContext } from './npcSim';
import { buildNpcWorld, buildObstacles } from './lifeWorld';
import { railwayFootprints, railwaySpots } from './railwayLine';

const PARTS: DayPart[] = ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening', 'night'];
const ERAS: LifeEra[] = ['fort', 'railway'];
const DAYS = Array.from({ length: 30 }, (_, i) => `2026-07-${String(i + 1).padStart(2, '0')}`);
const ctx: NpcContext = { phase: 'day', weather: 'clear', season: 'summer', festival: false, part: 'morning', day: DAYS[0] };
const worldOf = (era: LifeEra) => {
  const obstacles = buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [], extra: era === 'railway' ? railwayFootprints() : [] });
  return { obstacles, world: buildNpcWorld([], [], PLAZA, obstacles, era === 'railway' ? railwaySpots() : undefined) };
};

describe.each(ERAS)('the life table of the %s era', (era) => {
  const { world, obstacles } = worldOf(era);
  const people = population(world, era);
  const named = (job: string) => people.find((p) => p.job === job)!;

  it('has every job of the era, and nobody lives in a resident’s house', () => {
    expect(new Set(PEOPLE[era].map((m) => m.job))).toEqual(new Set(jobsOfEra(era)));
    for (const m of PEOPLE[era]) expect([...Object.keys(CABINS), 'fort', 'station']).toContain(m.home);
  });
  it('gives every person something to do in every part of the day, at a spot they can stand on', () => {
    for (const p of people)
      for (const part of PARTS)
        for (const weather of ['clear', 'rain', 'snow', 'storm', 'chinook'] as const) {
          const plan = planFor(p, { ...ctx, part, weather });
          expect(plan.length, `${p.job} ${part}`).toBeGreaterThan(0);
          for (const step of plan) {
            const g = goalFor(p, step, world, 0.3);
            expect(obstacles.open(...g.at), `${p.job} ${part} ${step.at}`).toBe(true);
          }
        }
  });
  it('keeps people about on a clear evening, every day, and sends the children home', () => {
    for (const day of DAYS) {
      const c = { ...ctx, part: 'evening' as const, day };
      const out = people.filter((p) => planFor(p, c)[0].act !== 'indoors');
      expect(out.length, day).toBeGreaterThanOrEqual(7);
      expect(out.some((p) => p.job === 'kids')).toBe(false);
      expect(out.filter((p) => planFor(p, c).some((s) => s.at === 'hearth' || (p.job === 'cook' && s.at === 'work'))).length, day).toBeGreaterThanOrEqual(4);
    }
  });
  it('is a little different from day to day, and the same for everyone on one day', () => {
    const evening = (day: string) => people.map((p) => JSON.stringify(planFor(p, { ...ctx, part: 'evening', day }))).join();
    expect(evening(DAYS[0])).toBe(evening(DAYS[0]));
    expect(new Set(DAYS.map(evening)).size).toBeGreaterThan(10);
  });
  it('gathers the settlement to eat at noon', () => {
    const at = people.filter((p) => planFor(p, { ...ctx, part: 'midday' }).some((s) => s.at === 'hearth'));
    expect(at.length).toBeGreaterThan(people.length / 2);
  });
  it('seats one person on each seat by the fire', () => {
    const seats = people.slice(0, SEATS).map((p) => goalFor(p, { at: 'hearth', act: 'sit', secs: 1 }, world));
    expect(seats.every((g) => g.act === 'sit')).toBe(true);
    for (const a of seats) for (const b of seats) if (a !== b) expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])).toBeGreaterThan(0.8);
    expect(goalFor(people[SEATS], { at: 'hearth', act: 'sit', secs: 1 }, world).act).toBe('idle');
  });
  it('lets the children really play together', () => {
    const kids = people.filter((p) => p.job === 'kids');
    expect(new Set(kids.map((k) => `${goalFor(k, { at: 'green', act: 'play', secs: 1 }, world).at}`)).size).toBe(1);
  });
  it('walks everyone through a whole day without entering a building or getting stuck', () => {
    const states = people.map(initialState);
    people.forEach((p, i) => settle(p, states[i], { ...ctx, part: 'dawn' }, world));
    const inside: string[] = [];
    // More than a few centimetres in (a waypoint counts as reached within 5 cm, so a corner can be brushed).
    const deep = (x: number, z: number) => [-0.06, 0.06].every((dx) => [-0.06, 0.06].every((dz) => obstacles.covered(x + dx, z + dz)));
    for (const part of PARTS) {
      for (let t = 0; t < 900; t++) {
        world.routeBudget?.refill();
        people.forEach((p, i) => stepNpc(p, states[i], { ...ctx, part }, world, 0.1));
        const kids = people.flatMap((spec, i) => (states[i].mode === 'play' ? [{ spec, s: states[i] }] : []));
        if (kids.length) stepPlay(kids, kids[0].s.goal!.at, world, 0.1, t * 0.1);
        people.forEach((p, i) => deep(states[i].x, states[i].z) && inside.push(`${p.job} ${part}`));
      }
      // After 90 seconds nearly everyone is where the plan says (a few have a long way to go).
      const there = states.filter((s) => s.mode !== 'walk').length;
      expect(there, part).toBeGreaterThan(people.length * 0.6);
    }
    expect([...new Set(inside)]).toEqual([]);
    expect(Math.hypot(states[named('cook').id].x - named('cook').home[0], states[named('cook').id].z - named('cook').home[1])).toBeLessThan(0.1);
  }, 30_000);
});

describe('life changes with the era', () => {
  const fort = population(worldOf('fort').world, 'fort');
  const rail = population(worldOf('railway').world, 'railway');
  it('ends the felling and sends people to the station and the store', () => {
    const places = (list: typeof fort) => new Set(list.flatMap((p) => PARTS.flatMap((part) => planFor(p, { ...ctx, part }).map((s) => `${p.job}:${s.at}`))));
    expect(places(fort)).toContain('carpenter:woodlot');
    expect(places(rail)).not.toContain('carpenter:woodlot');
    expect(places(rail)).toContain('mail_rider:platform');
    expect([...places(rail)].filter((x) => x.endsWith(':store')).length).toBeGreaterThan(5);
  });
  it('lets the retired be met on some days, so the journal can still be finished', () => {
    for (const job of ['trader', 'fisher']) {
      const p = rail.find((x) => x.job === job)!;
      expect(p.retired).toBe(true);
      expect(p.age).toBe('elder');
      const out = DAYS.filter((day) => planFor(p, { ...ctx, day })[0].act !== 'indoors').length;
      expect(out, job).toBeGreaterThan(8);
      expect(out, job).toBeLessThan(28);
    }
  });
});

describe('the weather changes what people do', () => {
  const steps = (era: LifeEra, weather: string, parts: DayPart[] = PARTS) => {
    const people = population(worldOf(era).world, era).filter((p) => p.community === null);
    return people.flatMap((p) => DAYS.slice(0, 6).flatMap((day) => parts.flatMap((part) => planFor(p, { ...ctx, part, day, weather: weather as never }).map((s) => ({ job: p.job, part, ...s })))));
  };
  it.each(ERAS)('rain: nobody works wet wood, cooks, washes or sits outside; children splash (%s)', (era) => {
    const rain = steps(era, 'rain');
    for (const act of ['chop', 'wash', 'stir', 'teach', 'sit', 'play', 'eat']) expect(rain.filter((x) => x.act === act), act).toEqual([]);
    expect(rain.some((x) => x.job === 'kids' && x.act === 'splash')).toBe(true);
    // People are still about.
    expect(new Set(rain.filter((x) => x.part === 'morning' && x.act !== 'indoors').map((x) => x.job)).size).toBeGreaterThan(5);
    // The washing comes in.
    expect(rain.some((x) => x.job === 'laundress' && x.take === 'washing')).toBe(true);
  });
  it('snow: shovels instead of brooms, and more people at the fire', () => {
    const snow = steps('fort', 'snow');
    expect(snow.some((x) => x.act === 'sweep')).toBe(false);
    expect(new Set(snow.filter((x) => x.act === 'shovel').map((x) => x.job)).size).toBeGreaterThan(4);
    const fire = (w: string) => steps('fort', w, ['evening']).filter((x) => x.at === 'hearth').length;
    expect(fire('snow')).toBeGreaterThan(fire('clear'));
    expect(fire('chinook')).toBeGreaterThan(fire('clear'));
  });
  it('storm: everyone stays in', () => {
    expect(new Set(steps('railway', 'storm').map((x) => x.act))).toEqual(new Set(['indoors']));
  });
});

describe('the school', () => {
  it('has the lessons under its roof in the Railway Era only', () => {
    const at = (era: LifeEra, job: string) => new Set(planFor(population(worldOf(era).world, era).find((p) => p.job === job)!, ctx).map((s) => s.at));
    expect(at('railway', 'teacher')).toEqual(new Set(['school']));
    expect(at('railway', 'kids')).toContain('school');
    expect([...at('fort', 'teacher'), ...at('fort', 'kids')]).not.toContain('school');
  });
});

describe('the fire', () => {
  it('burns from dawn to the end of the evening, not in rain or storm', () => {
    expect(PARTS.filter((p) => fireLit(p, 'clear'))).toEqual(PARTS.filter((p) => p !== 'night'));
    expect(PARTS.some((p) => fireLit(p, 'rain') || fireLit(p, 'storm'))).toBe(false);
    expect(Math.hypot(COMMON_PLACES.fire[0] - PLAZA[0], COMMON_PLACES.fire[1] - PLAZA[1])).toBeLessThan(10);
  });
});
