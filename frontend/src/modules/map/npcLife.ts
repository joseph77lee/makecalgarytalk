/**
 * How the NPCs live (requirement.md v2.48 §4a "A living society", "Life changes with the era";
 * docs/npc-life.md): who lives with whom and what each does through the day, one table per era.
 * Data and small pure rules only; npcSim.ts walks people through it. A new era adds a roster and a
 * routine table here.
 */
import type { DayPart } from '../common';
import type { Job } from '../discovery';
import type { HouseholdKey } from './npcPlaces';

export type LifeEra = 'fort' | 'railway';
/** Work animations (§4a): what the arms and body do at a spot. */
export type Work = 'hammer' | 'chop' | 'sweep' | 'carry' | 'fish' | 'feed' | 'hang' | 'stand' | 'sit' | 'teach' | 'stir' | 'run' | 'tap' | 'fill' | 'wash' | 'stack' | 'eat' | 'shovel' | 'splash';
/** What people carry from place to place (npcWork.ts). The mail bag and the water cart stay with them; the rest is handed over or put down. */
export type Load = 'water' | 'wood' | 'basket' | 'fish' | 'washing' | 'crate' | 'boards' | 'sack' | 'mailbag' | 'letter' | 'cart' | 'log' | 'hen';
/** What someone does at a place: work, or idle about, sit down, play tag, be indoors or away. */
export type Act = Exclude<Work, 'run'> | 'idle' | 'play' | 'indoors';
export type PlaceKey =
  | 'home'
  | 'work'
  /** Beside the cook, at the fire. */
  | 'kitchen'
  | 'woodpile'
  /** The horses' trough by the paddock. */
  | 'trough'
  /** At the handles of the parked water cart. */
  | 'cart'
  /** Where the carpenter builds. */
  | 'site'
  | 'hearth'
  | 'plaza'
  | 'market'
  | 'water'
  | 'woodlot'
  | 'gate'
  | 'paddock'
  | 'hens'
  | 'bench'
  | 'lessons'
  | 'green'
  | 'smithy'
  /** Someone else's door (another one from day to day). */
  | 'visit'
  | 'platform'
  | 'store'
  | 'office'
  /** The log school's door (Railway Era). */
  | 'school'
  /** Where the rain collects on the green. */
  | 'puddle';

export interface Step {
  at: PlaceKey;
  act: Act;
  /** How long they stay, in seconds of watching, before the next step. */
  secs: number;
  /** Picked up here when the step is over. */
  take?: Load;
  /** Brought here: handed to `to` if they are about, else put down. */
  give?: Load;
  to?: Job;
  /** Hands someone a letter out of the mail bag. */
  letter?: boolean;
  /** Fills the buckets here from the water cart. */
  pour?: boolean;
  /** Done one time, then left out of the plan. */
  once?: boolean;
}
/** Steps taken in turn; or, by the day, one list or another. */
export type PartPlan = Step[] | { chance: number; then: Step[]; else: Step[] };
export type Routine = Record<DayPart, PartPlan>;
/** Usually the job; the second officer has a day of his own. */
export type RoutineKey = Job | 'nwmp_b';

const s = (at: PlaceKey, act: Act, secs = 60, more: Omit<Step, 'at' | 'act' | 'secs'> = {}): Step => ({ at, act, secs, ...more });
const HOME = [s('home', 'indoors')];
const PORCH = [s('home', 'idle')];
const DINNER = [s('hearth', 'eat')];
/** An evening on one's feet by the fire. */
const BY_FIRE = [s('hearth', 'idle')];
const FIRE = [s('hearth', 'sit')];
/** Two full buckets from the river. */
const WATER = s('water', 'fill', 9, { take: 'water' });
const some = (chance: number, then: Step[], otherwise: Step[] = HOME): PartPlan => ({ chance, then, else: otherwise });

/** The Fort Era: the day follows the sun, the river and the fire. */
const FORT: Partial<Record<RoutineKey, Routine>> = {
  nwmp: {
    dawn: [s('paddock', 'feed', 50), s('gate', 'stand', 40)],
    morning: [s('gate', 'stand', 120)],
    midday: [s('gate', 'stand', 120)],
    afternoon: [s('gate', 'stand', 90), s('market', 'idle', 25)],
    dusk: [s('gate', 'stand', 120)],
    evening: [s('gate', 'stand', 45), s('plaza', 'idle', 20), s('market', 'idle', 20), s('hearth', 'idle', 25)],
    night: [s('gate', 'stand', 60), s('plaza', 'idle', 25), s('market', 'idle', 25)],
  },
  nwmp_b: {
    dawn: [s('paddock', 'feed', 80)],
    morning: [s('woodlot', 'chop', 60, { take: 'wood' }), s('woodpile', 'stack', 10, { give: 'wood' }), WATER, s('trough', 'stand', 8, { give: 'water' }), s('paddock', 'feed', 40)],
    midday: DINNER,
    afternoon: [s('paddock', 'feed', 60), s('plaza', 'stand', 30), s('smithy', 'idle', 30)],
    dusk: [s('gate', 'stand', 90)],
    evening: BY_FIRE,
    night: [s('gate', 'indoors')],
  },
  cook: {
    dawn: [WATER, s('work', 'stir', 90, { give: 'water' })],
    morning: [s('work', 'stir', 100), s('hens', 'feed', 20)],
    midday: [s('work', 'stir', 120)],
    afternoon: [s('work', 'sweep', 40), s('market', 'idle', 20, { take: 'basket' }), s('work', 'stir', 80, { give: 'basket' }), WATER, s('work', 'stir', 60, { give: 'water' })],
    dusk: [s('work', 'stir', 120)],
    evening: [s('work', 'idle', 120)],
    night: HOME,
  },
  carpenter: {
    dawn: PORCH,
    morning: [s('woodlot', 'chop', 70, { take: 'wood' }), s('woodpile', 'stack', 12, { give: 'wood' }), s('work', 'chop', 45)],
    midday: DINNER,
    afternoon: [s('work', 'hammer', 70), s('work', 'chop', 50), s('market', 'idle', 20)],
    dusk: PORCH,
    evening: some(0.45, FIRE),
    night: HOME,
  },
  laundress: {
    dawn: [WATER, s('home', 'sweep', 50, { give: 'water' })],
    morning: [s('work', 'wash', 80), WATER, s('home', 'sweep', 25, { give: 'water' })],
    midday: DINNER,
    afternoon: [s('work', 'hang', 70), s('home', 'sweep', 30), s('plaza', 'idle', 20)],
    dusk: [s('work', 'hang', 15, { take: 'washing' }), s('home', 'idle', 240, { give: 'washing' })],
    evening: some(0.4, BY_FIRE),
    night: HOME,
  },
  farmer: {
    dawn: [s('hens', 'feed', 60)],
    morning: [s('work', 'feed', 120)],
    midday: DINNER,
    afternoon: [s('work', 'feed', 60, { take: 'basket' }), s('kitchen', 'idle', 15, { give: 'basket', to: 'cook' }), s('market', 'idle', 20)],
    dusk: [s('hens', 'feed', 45), s('home', 'idle', 120)],
    evening: some(0.3, BY_FIRE),
    night: HOME,
  },
  teacher: {
    dawn: [s('home', 'sweep', 60)],
    morning: [s('work', 'teach', 120)],
    midday: DINNER,
    afternoon: [s('visit', 'idle', 35), s('market', 'idle', 25), s('home', 'sweep', 40)],
    dusk: PORCH,
    evening: some(0.3, BY_FIRE),
    night: HOME,
  },
  kids: {
    dawn: [s('hens', 'feed', 60)],
    morning: [s('lessons', 'idle', 90), s('woodpile', 'stack', 30), s('green', 'play', 60)],
    midday: DINNER,
    afternoon: [s('green', 'play', 120)],
    // Out until somebody calls them in (npcScenes.ts `call`); in by themselves if nobody does.
    dusk: [s('green', 'play', 170, { once: true }), s('home', 'indoors')],
    evening: HOME,
    night: HOME,
  },
  blacksmith: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('work', 'hammer', 120)],
    midday: DINNER,
    afternoon: [s('work', 'hammer', 80), s('paddock', 'feed', 35)],
    dusk: [s('work', 'sweep', 90)],
    evening: FIRE,
    night: HOME,
  },
  elder: {
    dawn: HOME,
    morning: [s('bench', 'sit', 120)],
    midday: DINNER,
    afternoon: [s('bench', 'sit', 100), s('plaza', 'idle', 25)],
    dusk: FIRE,
    evening: FIRE,
    night: HOME,
  },
  trader: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('market', 'stack', 8, { take: 'crate' }), s('work', 'stack', 20, { give: 'crate' }), s('market', 'idle', 30)],
    midday: DINNER,
    afternoon: [s('market', 'stack', 8, { take: 'crate' }), s('work', 'stack', 20, { give: 'crate' }), s('market', 'idle', 30), s('plaza', 'idle', 25)],
    dusk: [s('work', 'sweep', 90)],
    evening: FIRE,
    night: HOME,
  },
  doctor: {
    dawn: HOME,
    morning: [s('gate', 'idle', 60), s('visit', 'stand', 40)],
    midday: DINNER,
    afternoon: [s('visit', 'stand', 40), s('home', 'idle', 40), s('visit', 'stand', 40)],
    dusk: PORCH,
    evening: some(0.6, FIRE),
    night: some(0.2, [s('visit', 'stand', 60), s('home', 'idle', 30)]),
  },
  mail_rider: {
    dawn: [s('paddock', 'feed', 60)],
    // Away on the trail (a rider travels it): in with the horses and gone.
    morning: [s('paddock', 'indoors')],
    midday: [s('paddock', 'indoors')],
    afternoon: [s('paddock', 'stand', 5, { take: 'mailbag' }), s('smithy', 'idle', 35), s('gate', 'idle', 15, { letter: true }), s('kitchen', 'idle', 12, { letter: true }), s('visit', 'stand', 15, { letter: true })],
    dusk: [s('paddock', 'feed', 60)],
    evening: some(0.5, BY_FIRE),
    night: HOME,
  },
  fisher: {
    dawn: [s('work', 'fish')],
    morning: [s('work', 'fish')],
    midday: [s('work', 'fish', 8, { take: 'fish' }), s('kitchen', 'idle', 15, { give: 'fish', to: 'cook' }), s('hearth', 'eat', 300)],
    afternoon: [s('work', 'fish', 90), s('home', 'idle', 40)],
    dusk: PORCH,
    evening: FIRE,
    night: HOME,
  },
};

const CHAT_AT_STORE = [s('store', 'idle', 80), s('plaza', 'idle', 30)];
/** The Railway Era: what changes once the trains come (the rest lives on as before). */
const RAILWAY: Partial<Record<RoutineKey, Routine>> = {
  ...FORT,
  // Water comes by cart now: a round of the doors in the morning.
  nwmp_b: { ...FORT.nwmp_b!, morning: [s('cart', 'fill', 15, { take: 'cart' }), ...[1, 2, 3].map(() => s('visit', 'stand', 10, { pour: true })), s('trough', 'stand', 8, { pour: true })] },
  carpenter: {
    ...FORT.carpenter!,
    // Boards come by train: no more felling.
    morning: [s('work', 'hammer', 120)],
    evening: some(0.4, CHAT_AT_STORE),
  },
  cook: { ...FORT.cook!, morning: [s('store', 'idle', 20, { take: 'basket' }), s('work', 'stir', 90, { give: 'basket' }), s('hens', 'feed', 20)] },
  farmer: { ...FORT.farmer!, afternoon: [s('work', 'feed', 60, { take: 'sack' }), s('platform', 'stand', 15, { give: 'sack', to: 'porter' }), s('store', 'idle', 25)], evening: some(0.3, CHAT_AT_STORE) },
  laundress: { ...FORT.laundress!, evening: some(0.4, CHAT_AT_STORE) },
  // Lessons under a roof now, and after them the train (npcScenes.ts `train`).
  teacher: { ...FORT.teacher!, morning: [s('school', 'stand', 25), s('school', 'indoors', 90)] },
  kids: { ...FORT.kids!, morning: [s('school', 'indoors', 75), s('woodpile', 'stack', 30), s('green', 'play', 75)], afternoon: [s('green', 'play', 90), s('platform', 'idle', 30)] },
  mail_rider: {
    dawn: [s('paddock', 'feed', 60)],
    morning: [s('platform', 'idle', 30, { take: 'mailbag' }), s('office', 'stand', 20), s('store', 'idle', 12, { letter: true }), s('visit', 'stand', 15, { letter: true })],
    midday: DINNER,
    afternoon: [s('paddock', 'indoors')],
    dusk: [s('paddock', 'feed', 60)],
    evening: some(0.5, CHAT_AT_STORE),
    night: HOME,
  },
  // Retired: about in the day, with stories of how it was.
  trader: { ...FORT.trader!, dawn: HOME, morning: [s('store', 'idle', 60), s('bench', 'idle', 60)], afternoon: [s('plaza', 'idle', 50), s('store', 'idle', 50)], dusk: PORCH },
  station_master: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('work', 'stand', 120)],
    midday: [s('work', 'stand', 120)],
    afternoon: [s('work', 'stand', 90), s('office', 'idle', 20)],
    dusk: [s('work', 'sweep', 60), s('work', 'stand', 60)],
    evening: [s('work', 'stand', 120)],
    night: HOME,
  },
  porter: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('work', 'stack', 25, { take: 'crate' }), s('store', 'stand', 15, { give: 'crate', to: 'shopkeeper' }), s('work', 'stack', 25, { take: 'boards' }), s('site', 'stand', 15, { give: 'boards', to: 'carpenter' })],
    midday: DINNER,
    afternoon: [s('work', 'stack', 30, { take: 'crate' }), s('store', 'stand', 15, { give: 'crate', to: 'shopkeeper' }), s('plaza', 'idle', 20)],
    dusk: [s('work', 'sweep', 90)],
    evening: some(0.6, CHAT_AT_STORE),
    night: HOME,
  },
  telegraph_operator: {
    dawn: PORCH,
    morning: [s('work', 'tap', 90), s('visit', 'idle', 20)],
    midday: DINNER,
    afternoon: [s('work', 'tap', 90), s('platform', 'idle', 20)],
    dusk: [s('work', 'tap', 90)],
    evening: some(0.6, CHAT_AT_STORE),
    night: HOME,
  },
  shopkeeper: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('work', 'stack', 50), s('work', 'sweep', 40)],
    midday: DINNER,
    afternoon: [s('work', 'stand', 50), s('work', 'stack', 40), s('work', 'sweep', 30)],
    dusk: [s('work', 'sweep', 90)],
    evening: CHAT_AT_STORE,
    night: HOME,
  },
};
const TABLES: Record<LifeEra, Partial<Record<RoutineKey, Routine>>> = { fort: FORT, railway: RAILWAY };

/** Independent villages have a simpler day around their square (the `plaza` of the village). */
const VILLAGE: Routine = {
  dawn: PORCH,
  morning: [s('work', 'stand', 120)],
  midday: [s('plaza', 'idle', 90), s('home', 'idle', 30)],
  afternoon: [s('work', 'stand', 90), s('plaza', 'idle', 30)],
  dusk: PORCH,
  evening: some(0.45, [s('plaza', 'idle', 120)]),
  night: HOME,
};
const VILLAGE_KIDS: Routine = { ...VILLAGE, morning: [s('green', 'play', 120)], afternoon: [s('green', 'play', 120)], dusk: HOME, evening: HOME };

// --- who lives here -----------------------------------------------------------------------------------

/** Where someone lives: one of the NPCs' cabins, inside the fort, or at the station. */
export type HomeKey = HouseholdKey | 'fort' | 'station';
export interface Member {
  job: Job;
  home: HomeKey;
  woman: boolean;
  routine?: RoutineKey;
  /** The character model in the Fort Era (lifeModels personKey dresses it for later eras). */
  look: string;
  /** Gave up this job when the era changed: out only on some days. */
  retired?: boolean;
}

/** The first SEATS people have a seat by the fire, so those who like to sit come first. */
export const SEATS = 6;
const FORT_PEOPLE: Member[] = [
  { job: 'elder', home: 'blacksmith', woman: false, look: 'person.elder' },
  { job: 'blacksmith', home: 'blacksmith', woman: false, look: 'person.man' },
  { job: 'trader', home: 'store', woman: false, look: 'person.settler' },
  { job: 'fisher', home: 'bunkhouse', woman: false, look: 'person.settler' },
  { job: 'doctor', home: 'bunkhouse', woman: false, look: 'person.elder' },
  { job: 'carpenter', home: 'carpenter', woman: false, look: 'person.man' },
  { job: 'laundress', home: 'carpenter', woman: true, look: 'person.settler.f' },
  { job: 'kids', home: 'carpenter', woman: false, look: 'person.child' },
  { job: 'farmer', home: 'farmer', woman: false, look: 'person.farmer' },
  { job: 'teacher', home: 'farmer', woman: true, look: 'person.townwoman' },
  { job: 'kids', home: 'farmer', woman: true, look: 'person.child.f' },
  { job: 'kids', home: 'farmer', woman: false, look: 'person.child' },
  { job: 'cook', home: 'store', woman: true, look: 'person.woman' },
  { job: 'mail_rider', home: 'bunkhouse', woman: false, look: 'person.settler' },
  { job: 'nwmp', home: 'fort', woman: false, look: 'person.officer' },
  { job: 'nwmp', home: 'fort', woman: false, look: 'person.officer', routine: 'nwmp_b' },
];
/** About ten years on: two children have grown into the railway's jobs, two people have retired. */
const RAILWAY_PEOPLE: Member[] = [
  ...FORT_PEOPLE.filter((m) => m.job !== 'kids').map((m) => (m.job === 'trader' || m.job === 'fisher' ? { ...m, look: 'person.elder', retired: true } : m)),
  { job: 'kids', home: 'farmer', woman: true, look: 'person.child.f' },
  { job: 'kids', home: 'station', woman: false, look: 'person.child' },
  { job: 'kids', home: 'station', woman: true, look: 'person.child.f' },
  { job: 'station_master', home: 'station', woman: false, look: 'person.man' },
  { job: 'porter', home: 'farmer', woman: false, look: 'person.man' },
  { job: 'telegraph_operator', home: 'carpenter', woman: false, look: 'person.man' },
  { job: 'shopkeeper', home: 'store', woman: false, look: 'person.man' },
];
export const PEOPLE: Record<LifeEra, Member[]> = { fort: FORT_PEOPLE, railway: RAILWAY_PEOPLE };

/** Relatives and lodgers who join the cabins as the settlement grows. */
export const NEWCOMERS: { job: Job; home: HouseholdKey }[] = [
  { job: 'farmer', home: 'farmer' },
  { job: 'kids', home: 'blacksmith' },
  { job: 'carpenter', home: 'carpenter' },
  { job: 'laundress', home: 'carpenter' },
  { job: 'blacksmith', home: 'blacksmith' },
  { job: 'elder', home: 'store' },
  { job: 'kids', home: 'store' },
  { job: 'cook', home: 'bunkhouse' },
];

// --- choosing ------------------------------------------------------------------------------------------

/** A steady number 0..1 from a text (the same for everyone who watches on the same Calgary day). */
export function roll(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export interface Liver {
  id: number;
  job: Job;
  routine?: RoutineKey;
  retired?: boolean;
  community: string | null;
  era: LifeEra;
}
export interface LifeContext {
  part: DayPart;
  weather: string;
  festival: boolean;
  /** The server's Calgary date: makes each day a little different. */
  day: string;
}

/** Is the fire lit? The cook cooks on it by day; rain and storm put it out. */
export const fireLit = (part: DayPart, weather: string): boolean => part !== 'night' && weather !== 'rain' && weather !== 'storm';

/** What someone does in this part of the day, in order (docs/npc-life.md §6). */
export function planFor(who: Liver, ctx: LifeContext): Step[] {
  if (ctx.weather === 'storm') return HOME;
  const kid = who.job === 'kids';
  const evening = ctx.part === 'evening';
  if (ctx.festival && evening && who.community === null && (who.id % 4 === 1 || kid)) return [s('plaza', 'idle', 120)];
  const table: Routine = who.community !== null ? (kid ? VILLAGE_KIDS : VILLAGE) : (TABLES[who.era][who.routine ?? who.job] ?? VILLAGE);
  if (who.retired && roll(`${ctx.day}|${who.job}|out`) < 0.4) return HOME;
  // Fresh snow: children stay out to play until it is dark.
  if (kid && ctx.weather === 'snow' && ctx.part === 'dusk') return [s('green', 'play', 120)];
  const plan = table[ctx.part];
  // On snowy evenings and while a chinook blows more people come to the fire, and stay.
  const chance = (c: number) => (evening && (ctx.weather === 'snow' || ctx.weather === 'chinook') ? c + 0.3 : c);
  const steps = Array.isArray(plan) ? plan : roll(`${ctx.day}|${who.id}|${ctx.part}`) < chance(plan.chance) ? plan.then : plan.else;
  if (ctx.weather === 'snow') return inSnow(who, steps, ctx.part);
  // A warm wind: the washing goes out straight away.
  if (ctx.weather === 'chinook' && who.job === 'laundress' && who.community === null && ctx.part === 'morning') return [s('work', 'hang', 60), ...steps];
  return ctx.weather === 'rain' ? inRain(who, steps, ctx) : steps;
}

/** Work that moves under a roof when it rains. */
const INDOORS_IN_RAIN = new Set<Act>(['chop', 'wash', 'stir', 'teach']);
/** Rain: indoor jobs; nobody sits out, plays or eats in it; the rest goes on under umbrellas. */
function inRain(who: Liver, steps: Step[], ctx: LifeContext): Step[] {
  const light = ctx.part === 'morning' || ctx.part === 'afternoon';
  // Under the eaves, then out into the puddles, and back.
  if (who.job === 'kids' && light) return [s('home', 'idle', 35), s('puddle', 'splash', 25)];
  // The washing comes in before anything else.
  if (who.job === 'laundress' && who.community === null && ctx.part === 'afternoon') return [s('work', 'hang', 8, { take: 'washing', once: true }), s('home', 'idle', 30, { give: 'washing' }), s('home', 'sweep', 40)];
  const dry: Step[] = [];
  for (const x of steps) {
    if (x.act === 'sit' || x.act === 'play' || x.act === 'hang' || x.act === 'eat' || (x.at === 'hearth' && x.act === 'idle')) continue;
    if (!INDOORS_IN_RAIN.has(x.act)) dry.push(x);
    else if (!dry.some((y) => y.act === 'indoors')) dry.push(s('home', 'indoors', x.secs));
  }
  // In the evening some watch the rain from the step.
  if (!dry.length) return ctx.part === 'evening' && who.job !== 'kids' && roll(`${ctx.day}|${who.id}|porch`) < 0.5 ? PORCH : HOME;
  // What was left out cannot be brought along either.
  return dry.map((x, i) => (x.give && dry[(i + dry.length - 1) % dry.length].take !== x.give ? { ...x, give: undefined } : x));
}
/** Who clears the snow from their own door first. */
const SHOVELLERS = new Set<Job>(['carpenter', 'farmer', 'trader', 'blacksmith', 'porter', 'shopkeeper']);
/** Snow: shovels instead of brooms, and paths cleared before the day's work. */
function inSnow(who: Liver, steps: Step[], part: DayPart): Step[] {
  const swept = steps.map((x): Step => (x.act === 'sweep' ? { ...x, act: 'shovel' } : x));
  const clears = (part === 'morning' || part === 'afternoon') && SHOVELLERS.has(who.job) && !who.retired && !swept.some((x) => x.act === 'shovel');
  return clears ? [s('home', 'shovel', 45), ...swept] : swept;
}

/** Which step of the plan the day starts with (another one from day to day). */
export const firstStep = (who: Liver, ctx: LifeContext, count: number): number => who.job === 'kids' && ctx.part === 'dusk' ? 0 : Math.floor(roll(`${ctx.day}|${who.id}|${ctx.part}|first`) * count) % count;
