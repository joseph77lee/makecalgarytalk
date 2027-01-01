/**
 * Work that connects (requirement.md v2.48 §4a, docs/npc-life.md §5): what people carry from one
 * place to another, handing it to each other, and what their work leaves behind through the day (the
 * woodpile, full buckets by the doors, washing on the line...). An item is only ever in one pair of
 * hands. Pure and client-only: nothing here reaches the server or counts for anything.
 */
import type { DayPart } from '../common';
import type { Load, LifeEra } from './npcLife';
import type { NpcSpec, NpcState } from './npcSim';

// --- what the day leaves behind ------------------------------------------------------------------------

export type StockKey = 'wood' | 'water' | 'food' | 'washing' | 'goods' | 'boards';
export type Stocks = Record<StockKey, number>;
type Range = [number, number];
type Day = Record<DayPart, Range>;

/** How much there is in each part of the day: at least, and at most. People's work moves it in between. */
const DAY_STOCK: Record<StockKey, Day> = {
  // Cut and stacked by day, burnt in the evening.
  wood: { dawn: [3, 3], morning: [3, 7], midday: [5, 7], afternoon: [6, 10], dusk: [8, 12], evening: [3, 4], night: [3, 3] },
  // Full buckets by the five doors.
  water: { dawn: [0, 2], morning: [2, 4], midday: [3, 4], afternoon: [3, 5], dusk: [3, 5], evening: [2, 3], night: [1, 1] },
  // Baskets on the table by the fire.
  food: { dawn: [0, 0], morning: [1, 2], midday: [2, 4], afternoon: [1, 3], dusk: [2, 3], evening: [1, 1], night: [0, 0] },
  // Hung out through the afternoon, taken in at dusk.
  washing: { dawn: [0, 0], morning: [0, 1], midday: [1, 2], afternoon: [2, 6], dusk: [0, 2], evening: [0, 0], night: [0, 0] },
  // The trader's (later the shopkeeper's) crates.
  goods: { dawn: [1, 1], morning: [1, 4], midday: [3, 4], afternoon: [3, 6], dusk: [3, 5], evening: [2, 2], night: [1, 1] },
  // Sawn boards off the train, used up as the carpenter builds.
  boards: { dawn: [1, 1], morning: [1, 5], midday: [3, 5], afternoon: [2, 5], dusk: [2, 3], evening: [2, 2], night: [1, 1] },
};
export const STOCK_KEYS = Object.keys(DAY_STOCK) as StockKey[];
/** The most of each there can ever be (how many the map has to draw). */
export const STOCK_MAX: Stocks = Object.fromEntries(STOCK_KEYS.map((k) => [k, Math.max(...Object.values(DAY_STOCK[k]).map((r) => r[1]))])) as Stocks;

export interface StockContext {
  part: DayPart;
  weather: string;
  era: LifeEra;
}
export function stockRange(k: StockKey, c: StockContext): Range {
  if (k === 'boards' && c.era === 'fort') return [0, 0];
  if (k === 'washing' && (c.weather === 'rain' || c.weather === 'storm' || c.weather === 'snow')) return [0, 0];
  const [lo, hi] = DAY_STOCK[k][c.part];
  // Buckets put out in the rain fill by themselves; more wood for the cold; a chinook dries sheets in no time.
  if (k === 'water' && c.weather === 'rain') return [Math.min(5, lo + 2), 5];
  if (k === 'wood' && c.weather === 'snow') return [Math.min(hi, lo + 2), Math.min(12, hi + 2)];
  if (k === 'washing' && c.weather === 'chinook' && (c.part === 'morning' || c.part === 'midday')) return [2, 5];
  return [lo, hi];
}
/** What is already there when the map opens at this time of day. */
export const openingStocks = (c: StockContext): Stocks => Object.fromEntries(STOCK_KEYS.map((k) => { const [lo, hi] = stockRange(k, c); return [k, Math.floor((lo + hi) / 2)]; })) as Stocks;

/** Where a load goes when it is put down. */
const STOCK_OF: Partial<Record<Load, StockKey>> = { wood: 'wood', log: 'wood', water: 'water', basket: 'food', fish: 'food', crate: 'goods', boards: 'boards' };
/** Seconds between one piece and the next when the amount has to come back into the day's range. */
const DRIFT = 9;
/** Seconds to hang one sheet. */
const HANG = 9;

export interface Settlement {
  stocks: Stocks;
  /** Seconds since the last drift and the last sheet. */
  drift: number;
  hang: number;
}
export const newSettlement = (c: StockContext): Settlement => ({ stocks: openingStocks(c), drift: 0, hang: 0 });

const add = (s: Stocks, k: StockKey, c: StockContext) => {
  if (s[k] < stockRange(k, c)[1]) s[k]++;
};

// --- hands ----------------------------------------------------------------------------------------------

/** Seconds of bending to pick something up or put it down. */
export const BEND = 0.9;
/** Seconds of holding out a load before the other takes it, and of holding it before putting it down. */
export const GIVE = 1.1;
export const HOLD = 2.4;
/** People this close can hand something to each other. */
export const REACH = 2.4;
/** Seconds someone waits with a load for the person it is for. */
export const WAIT = 10;

export interface Hand {
  role: 'give' | 'get';
  /** The other person (index), or null when it is only put down. */
  other: number | null;
  t: number;
  /** What changes hands. */
  item: Load;
}

const free = (s: NpcState) => s.scene === null && s.load === null && s.hand === null && s.bend <= 0 && (s.mode === 'work' || s.mode === 'idle');
const turnTo = (a: NpcState, b: NpcState) => {
  a.heading = Math.atan2(b.x - a.x, b.z - a.z);
};
/** Has this person reached the place of the step they are on? */
export const arrived = (s: NpcState): boolean => s.mode !== 'walk' && s.mode !== 'react' && !!s.goal && !!s.want && s.goal.at[0] === s.want.at[0] && s.goal.at[1] === s.want.at[1] && s.path.length === 0;

/** Puts down what someone holds: it joins the settlement's stock. */
function putDown(s: NpcState, item: Load, place: Settlement, c: StockContext): void {
  const k = STOCK_OF[item];
  if (k) {
    add(place.stocks, k, c);
    s.bend = BEND;
  }
}

/**
 * One step of everyone's hands (mutates people and the stocks): whoever arrives with something for
 * someone holds it out; the other takes it, holds it a moment and puts it down. With nobody there it
 * is put down by the one who brought it.
 */
export function stepHands(people: readonly NpcSpec[], states: readonly NpcState[], place: Settlement, c: StockContext, dt: number): void {
  let hanging = 0;
  const due = new Set<string>();
  states.forEach((s) => {
    const step = s.plan[s.step];
    if (step?.to && step.give && s.load === step.give) due.add(step.to);
  });
  states.forEach((s, i) => {
    s.awaited = people[i].community === null && due.has(people[i].job);
  });
  for (let i = 0; i < states.length; i++) {
    const s = states[i];
    if (people[i].community !== null || s.mode === 'react' || s.scene === 'on') continue;
    if (s.mode === 'work' && s.goal?.act === 'hang') hanging++;
    const h = s.hand;
    if (h?.role === 'get') {
      // Waiting for it, or holding it.
      if (s.load !== h.item) continue;
      h.t += dt;
      if (h.t < HOLD) continue;
      s.load = null;
      s.hand = null;
      putDown(s, h.item, place, c);
      continue;
    }
    if (h) {
      h.t += dt;
      if (h.t < GIVE) continue;
      s.hand = null;
      if (s.load === h.item) s.load = null;
      if (h.other === null) putDown(s, h.item, place, c);
      else states[h.other].load = h.item;
      continue;
    }
    const step = s.plan[s.step];
    if (!step || s.gave || !arrived(s)) continue;
    if (step.pour) {
      // The water cart fills the buckets by this door.
      s.gave = true;
      if (s.load === 'cart') add(place.stocks, 'water', c);
      continue;
    }
    // A letter out of the mail bag, or the whole load.
    const item: Load | null = step.letter && s.load === 'mailbag' ? 'letter' : step.give && s.load === step.give ? step.give : null;
    if (!item) continue;
    let other: number | null = null;
    let near = REACH;
    for (let j = 0; j < states.length; j++) {
      const o = states[j];
      if (j === i || people[j].community !== null || people[j].age === 'kid' || !free(o)) continue;
      if (step.to && people[j].job !== step.to) continue;
      if (!step.to && !step.letter) continue;
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      if (d < near) {
        near = d;
        other = j;
      }
    }
    // The cook has just gone for water: wait a little for her.
    if (other === null && step.to && s.dwell < WAIT) continue;
    s.gave = true;
    // Nobody at the door: the letter stays in the bag.
    if (item === 'letter' && other === null) continue;
    s.hand = { role: 'give', other, t: 0, item };
    if (other !== null) {
      const o = states[other];
      o.hand = { role: 'get', other: i, t: 0, item };
      turnTo(s, o);
      turnTo(o, s);
    }
  }
  place.hang += hanging ? dt : 0;
  if (place.hang >= HANG) {
    place.hang = 0;
    add(place.stocks, 'washing', c);
  }
  // What people out of sight do: the amounts come back into the day's range one piece at a time.
  place.drift += dt;
  if (place.drift < DRIFT) return;
  place.drift = 0;
  for (const k of STOCK_KEYS) {
    const [lo, hi] = stockRange(k, c);
    if (place.stocks[k] < lo) place.stocks[k]++;
    else if (place.stocks[k] > hi) place.stocks[k]--;
  }
}
