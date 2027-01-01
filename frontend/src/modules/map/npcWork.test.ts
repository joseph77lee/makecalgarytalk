import { describe, expect, it } from 'vitest';
import type { DayPart } from '../common';
import { PLAZA } from './cityData';
import { buildNpcWorld, buildObstacles } from './lifeWorld';
import { planFor, type LifeEra, type Load } from './npcLife';
import { initialState, population, react, settle, stepNpc, type NpcContext } from './npcSim';
import { newSettlement, openingStocks, stepHands, STOCK_KEYS, STOCK_MAX, stockRange, WAIT, type Settlement } from './npcWork';
import { COMMON_PLACES } from './npcPlaces';
import { railwayFootprints, railwaySpots } from './railwayLine';

const PARTS: DayPart[] = ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening', 'night'];
const ERAS: LifeEra[] = ['fort', 'railway'];
const base: NpcContext = { phase: 'day', weather: 'clear', season: 'summer', festival: false, part: 'morning', day: '2026-07-01' };
function town(era: LifeEra, start: Partial<NpcContext> = {}) {
  const obstacles = buildObstacles({ houses: [], buildings: [], halls: [], villages: [], trees: [], signposts: [], extra: era === 'railway' ? railwayFootprints() : [] });
  const world = buildNpcWorld([], [], PLAZA, obstacles, era === 'railway' ? railwaySpots() : undefined);
  const people = population(world, era);
  const states = people.map(initialState);
  const first = { ...base, ...start };
  people.forEach((p, i) => settle(p, states[i], first, world));
  const place: Settlement = newSettlement({ part: first.part, weather: first.weather, era });
  const step = (c: Partial<NpcContext>, dt = 0.1) => {
    const ctx = { ...first, ...c };
    world.routeBudget?.refill();
    people.forEach((p, i) => stepNpc(p, states[i], ctx, world, dt));
    stepHands(people, states, place, { part: ctx.part, weather: ctx.weather, era }, dt);
  };
  return { world, people, states, place, step };
}

describe.each(ERAS)('work that connects in the %s era', (era) => {
  it('never delivers what was not picked up first', () => {
    const { people } = town(era);
    for (const p of people)
      for (const part of PARTS)
        for (const weather of ['clear', 'rain', 'snow'] as const) {
          const plan = planFor(p, { ...base, part, weather });
          plan.forEach((s, i) => s.give && expect(plan[(i + plan.length - 1) % plan.length].take, `${p.job} ${part} ${weather}`).toBe(s.give));
        }
  });
  it('keeps every item in one pair of hands, and hands things from one person to another', () => {
    const t = town(era);
    const handed = new Set<string>();
    const carried = new Set<Load>();
    let before = t.states.map((s) => s.load);
    for (const part of PARTS) {
      for (let n = 0; n < 3000; n++) {
        t.step({ part });
        const now = t.states.map((s) => s.load);
        now.forEach((load, i) => {
          if (load) carried.add(load);
          if (!load || load === before[i]) return;
          const h = t.states[i].hand;
          if (h?.role !== 'get') return;
          // Given by someone who held it a moment ago (a letter comes out of the bag) and no longer does.
          const from = h.other!;
          expect(before[from], `${t.people[from].job} gives ${load}`).toBe(load === 'letter' ? 'mailbag' : load);
          if (load !== 'letter') expect(now[from]).toBeNull();
          handed.add(`${load}:${t.people[i].job}`);
        });
        // Nobody waits for something that is not coming.
        t.states.forEach((s) => s.hand?.role === 'get' && s.load === null && expect(t.states[s.hand.other!].hand?.other).toBe(t.states.indexOf(s)));
        before = now;
      }
    }
    for (const load of era === 'fort' ? ['wood', 'water', 'basket', 'fish', 'washing', 'crate', 'mailbag'] : ['water', 'crate', 'boards', 'sack', 'mailbag', 'cart']) expect(carried, load).toContain(load);
    const met = [...handed].map((x) => x.split(':')[0]);
    for (const load of era === 'fort' ? ['basket', 'letter'] : ['crate', 'boards', 'letter']) expect(met, `${load} handed over`).toContain(load);
  }, 60_000);
  it('leaves nobody with full hands at home or at night', () => {
    const t = town(era, { part: 'afternoon' });
    for (const part of ['afternoon', 'dusk', 'evening', 'night'] as const)
      for (let n = 0; n < 1800; n++) {
        t.step({ part });
        t.states.forEach((s, i) => s.mode === 'indoors' && expect(s.load, t.people[i].job).toBeNull());
      }
    expect(t.states.filter((s) => s.load).length).toBe(0);
  }, 60_000);
  it('drops everything for a storm', () => {
    const t = town(era);
    for (let n = 0; n < 1500; n++) t.step({});
    for (let n = 0; n < 2400; n++) t.step({ weather: 'storm' });
    expect(t.states.flatMap((s, i) => (s.mode === 'indoors' && !s.load && !s.hand ? [] : [`${t.people[i].job} ${s.mode} ${s.load} ${s.x.toFixed(1)},${s.z.toFixed(1)}`]))).toEqual([]);
  }, 60_000);
});

describe('a round', () => {
  it('starts with the mail bag, and hands out letters while the bag stays with the rider', () => {
    const t = town('fort', { part: 'afternoon' });
    const i = t.people.findIndex((p) => p.job === 'mail_rider');
    let letters = 0;
    let had = false;
    for (let n = 0; n < 3000; n++) {
      const before = t.states[i].hand;
      t.step({});
      if (t.states[i].load === 'mailbag') had = true;
      else if (had) expect.fail(`the bag was lost at ${n}`);
      if (before?.role === 'give' && !t.states[i].hand) letters++;
    }
    expect(had).toBe(true);
    expect(letters).toBeGreaterThan(1);
  }, 30_000);
  it('brings the water cart back to its place', () => {
    const t = town('railway');
    const i = t.people.findIndex((p) => p.routine === 'nwmp_b');
    for (let n = 0; n < 600; n++) t.step({});
    expect(t.states[i].load).toBe('cart');
    let left: [number, number] | null = null;
    for (let n = 0; n < 1500 && !left; n++) {
      t.step({ part: 'midday' });
      if (!t.states[i].load) left = [t.states[i].x, t.states[i].z];
    }
    expect(Math.hypot(left![0] - COMMON_PLACES.cart[0], left![1] - COMMON_PLACES.cart[1])).toBeLessThan(0.3);
  }, 30_000);
});

describe('a hand-over', () => {
  const meet = () => {
    const t = town('fort', { part: 'afternoon' });
    const farmer = t.people.findIndex((p) => p.job === 'farmer');
    const cook = t.people.findIndex((p) => p.job === 'cook');
    const f = t.states[farmer];
    const plan = planFor(t.people[farmer], { ...base, part: 'afternoon' });
    // The farmer stands by the cook with a basket.
    f.step = plan.findIndex((s) => s.give === 'basket');
    f.load = 'basket';
    f.gave = false;
    f.dwell = 0;
    f.goal = f.want = { ...f.want!, at: [f.x, f.z], mode: 'idle', act: 'idle' };
    f.mode = 'idle';
    const c = t.states[cook];
    c.x = f.x + 1;
    c.z = f.z;
    c.mode = 'work';
    c.load = null;
    c.hand = null;
    c.bend = 0;
    const only = (dt: number) => stepHands([t.people[farmer], t.people[cook]], [f, c], t.place, { part: 'afternoon', weather: 'clear', era: 'fort' }, dt);
    return { f, c, t, only };
  };
  it('passes the basket across, then the cook sets it on the table', () => {
    const { f, c, t, only } = meet();
    t.place.stocks.food = 1;
    only(0.1);
    expect(f.hand?.role).toBe('give');
    expect(c.hand?.role).toBe('get');
    expect([f.load, c.load]).toEqual(['basket', null]);
    for (let i = 0; i < 13; i++) only(0.1);
    expect([f.load, c.load]).toEqual([null, 'basket']);
    expect(t.place.stocks.food).toBe(1);
    for (let i = 0; i < 30; i++) only(0.1);
    expect([f.load, c.load, c.hand]).toEqual([null, null, null]);
    expect(t.place.stocks.food).toBe(2);
  });
  it('waits while one of them answers a tap', () => {
    const { f, c, only } = meet();
    only(0.1);
    react(f, 'wave', 0);
    for (let i = 0; i < 30; i++) only(0.1);
    expect([f.load, c.load]).toEqual(['basket', null]);
    f.mode = 'idle';
    for (let i = 0; i < 13; i++) only(0.1);
    expect([f.load, c.load]).toEqual([null, 'basket']);
  });
  it('puts it down when the other is not there', () => {
    const { f, c, t, only } = meet();
    c.x += 10;
    only(0.1);
    expect(f.hand).toBeNull();
    f.dwell = WAIT;
    t.place.stocks.food = 1;
    for (let i = 0; i < 14; i++) only(0.1);
    expect([f.load, c.load, f.hand]).toEqual([null, null, null]);
    expect(t.place.stocks.food).toBe(2);
  });
});

describe('what the day leaves behind', () => {
  it('is there when the map opens, grows by day and is used up by night', () => {
    const at = (part: DayPart) => openingStocks({ part, weather: 'clear', era: 'fort' });
    expect(at('afternoon').wood).toBeGreaterThan(at('morning').wood);
    expect(at('evening').wood).toBeLessThan(at('dusk').wood);
    expect(at('afternoon').washing).toBeGreaterThan(at('morning').washing);
    expect(at('night').washing).toBe(0);
    expect(at('midday').boards).toBe(0);
    expect(openingStocks({ part: 'midday', weather: 'clear', era: 'railway' }).boards).toBeGreaterThan(0);
  });
  it('stays within what can be drawn, and returns to the day’s range one piece at a time', () => {
    const t = town('railway', { part: 'dusk' });
    for (const part of [...PARTS, 'dusk', 'morning'] as DayPart[]) {
      let last = { ...t.place.stocks };
      for (let n = 0; n < 900; n++) {
        t.step({ part });
        for (const k of STOCK_KEYS) {
          expect(t.place.stocks[k]).toBeGreaterThanOrEqual(0);
          expect(t.place.stocks[k]).toBeLessThanOrEqual(STOCK_MAX[k]);
          expect(Math.abs(t.place.stocks[k] - last[k])).toBeLessThanOrEqual(3);
        }
        last = { ...t.place.stocks };
      }
    }
  }, 60_000);
  it('keeps the washing off the line in rain and snow', () => {
    for (const weather of ['rain', 'snow', 'storm']) expect(stockRange('washing', { part: 'afternoon', weather, era: 'fort' })).toEqual([0, 0]);
  });
});
