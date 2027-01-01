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
export type Work = 'hammer' | 'chop' | 'sweep' | 'carry' | 'fish' | 'feed' | 'hang' | 'stand' | 'sit' | 'teach' | 'stir' | 'run' | 'tap';
/** What someone does at a place: work, or idle about, sit down, play tag, be indoors or away. */
export type Act = Exclude<Work, 'run'> | 'idle' | 'play' | 'indoors';
export type PlaceKey =
  | 'home'
  | 'work'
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
  | 'office';

export interface Step {
  at: PlaceKey;
  act: Act;
  /** How long they stay, in seconds of watching, before the next step. */
  secs: number;
}
/** Steps taken in turn; or, by the day, one list or another. */
export type PartPlan = Step[] | { chance: number; then: Step[]; else: Step[] };
export type Routine = Record<DayPart, PartPlan>;
/** Usually the job; the second officer has a day of his own. */
export type RoutineKey = Job | 'nwmp_b';

const s = (at: PlaceKey, act: Act, secs = 60): Step => ({ at, act, secs });
const HOME = [s('home', 'indoors')];
const PORCH = [s('home', 'idle')];
const DINNER = [s('hearth', 'idle')];
const FIRE = [s('hearth', 'sit')];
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
    morning: [s('woodlot', 'chop', 70), s('water', 'carry', 15), s('paddock', 'feed', 40)],
    midday: DINNER,
    afternoon: [s('paddock', 'feed', 60), s('plaza', 'stand', 30), s('smithy', 'idle', 30)],
    dusk: [s('gate', 'stand', 90)],
    evening: DINNER,
    night: [s('gate', 'indoors')],
  },
  cook: {
    dawn: [s('water', 'carry', 12), s('work', 'stir', 90)],
    morning: [s('work', 'stir', 80), s('market', 'idle', 20), s('hens', 'feed', 20)],
    midday: [s('work', 'stir', 120)],
    afternoon: [s('work', 'sweep', 45), s('market', 'idle', 25), s('water', 'carry', 12), s('work', 'stir', 60)],
    dusk: [s('work', 'stir', 120)],
    evening: [s('work', 'idle', 120)],
    night: HOME,
  },
  carpenter: {
    dawn: PORCH,
    morning: [s('woodlot', 'chop', 80), s('work', 'chop', 60)],
    midday: FIRE,
    afternoon: [s('work', 'hammer', 70), s('work', 'chop', 50), s('market', 'idle', 20)],
    dusk: PORCH,
    evening: some(0.45, FIRE),
    night: HOME,
  },
  laundress: {
    dawn: [s('water', 'carry', 12), s('home', 'sweep', 50)],
    morning: [s('work', 'stir', 80), s('water', 'carry', 12)],
    midday: DINNER,
    afternoon: [s('work', 'hang', 70), s('home', 'sweep', 30), s('plaza', 'idle', 20)],
    dusk: PORCH,
    evening: some(0.4, DINNER),
    night: HOME,
  },
  farmer: {
    dawn: [s('hens', 'feed', 60)],
    morning: [s('work', 'feed', 120)],
    midday: DINNER,
    afternoon: [s('work', 'feed', 80), s('hearth', 'carry', 15), s('market', 'idle', 20)],
    dusk: [s('hens', 'feed', 45), s('home', 'idle', 120)],
    evening: some(0.3, DINNER),
    night: HOME,
  },
  teacher: {
    dawn: [s('home', 'sweep', 60)],
    morning: [s('work', 'teach', 120)],
    midday: DINNER,
    afternoon: [s('visit', 'idle', 35), s('market', 'idle', 25), s('home', 'sweep', 40)],
    dusk: PORCH,
    evening: some(0.3, DINNER),
    night: HOME,
  },
  kids: {
    dawn: [s('hens', 'feed', 60)],
    morning: [s('lessons', 'idle', 90), s('green', 'play', 70)],
    midday: DINNER,
    afternoon: [s('green', 'play', 120)],
    dusk: HOME,
    evening: HOME,
    night: HOME,
  },
  blacksmith: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('work', 'hammer', 120)],
    midday: FIRE,
    afternoon: [s('work', 'hammer', 80), s('paddock', 'feed', 35)],
    dusk: [s('work', 'sweep', 90)],
    evening: FIRE,
    night: HOME,
  },
  elder: {
    dawn: HOME,
    morning: [s('bench', 'sit', 120)],
    midday: FIRE,
    afternoon: [s('bench', 'sit', 100), s('plaza', 'idle', 25)],
    dusk: FIRE,
    evening: FIRE,
    night: HOME,
  },
  trader: {
    dawn: [s('work', 'sweep', 60)],
    morning: [s('work', 'carry', 60), s('market', 'idle', 40)],
    midday: FIRE,
    afternoon: [s('work', 'carry', 50), s('market', 'idle', 40), s('plaza', 'idle', 25)],
    dusk: [s('work', 'sweep', 90)],
    evening: FIRE,
    night: HOME,
  },
  doctor: {
    dawn: HOME,
    morning: [s('gate', 'idle', 60), s('visit', 'stand', 40)],
    midday: FIRE,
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
    afternoon: [s('smithy', 'idle', 40), s('visit', 'stand', 20), s('gate', 'idle', 20), s('visit', 'stand', 20)],
    dusk: [s('paddock', 'feed', 60)],
    evening: some(0.5, DINNER),
    night: HOME,
  },
  fisher: {
    dawn: [s('work', 'fish')],
    morning: [s('work', 'fish')],
    midday: FIRE,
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
  carpenter: {
    ...FORT.carpenter!,
    // Boards come by train: no more felling.
    morning: [s('work', 'hammer', 90), s('platform', 'carry', 15)],
    evening: some(0.4, CHAT_AT_STORE),
  },
  cook: { ...FORT.cook!, morning: [s('work', 'stir', 80), s('store', 'idle', 25), s('hens', 'feed', 20)] },
  farmer: { ...FORT.farmer!, afternoon: [s('work', 'feed', 80), s('platform', 'carry', 15), s('store', 'idle', 25)], evening: some(0.3, CHAT_AT_STORE) },
  laundress: { ...FORT.laundress!, evening: some(0.4, CHAT_AT_STORE) },
  kids: { ...FORT.kids!, afternoon: [s('green', 'play', 90), s('platform', 'idle', 30)] },
  mail_rider: {
    dawn: [s('paddock', 'feed', 60)],
    morning: [s('platform', 'idle', 35), s('office', 'carry', 30), s('visit', 'stand', 20)],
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
    morning: [s('work', 'carry', 60), s('store', 'carry', 20)],
    midday: DINNER,
    afternoon: [s('work', 'carry', 60), s('store', 'carry', 20), s('plaza', 'idle', 20)],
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
    morning: [s('work', 'carry', 50), s('work', 'sweep', 40)],
    midday: DINNER,
    afternoon: [s('work', 'stand', 50), s('work', 'carry', 40), s('work', 'sweep', 30)],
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
  const steps = Array.isArray(plan) ? plan : roll(`${ctx.day}|${who.id}|${ctx.part}`) < plan.chance ? plan.then : plan.else;
  if (ctx.weather !== 'rain') return steps;
  // Rain: nobody sits out, plays or eats in it; work goes on under umbrellas.
  const dry = steps.filter((x) => x.act !== 'sit' && x.act !== 'play' && x.act !== 'hang' && !(x.at === 'hearth' && x.act === 'idle'));
  return dry.length ? dry : HOME;
}

/** Which step of the plan the day starts with (another one from day to day). */
export const firstStep = (who: Liver, ctx: LifeContext, count: number): number => Math.floor(roll(`${ctx.day}|${who.id}|${ctx.part}|first`) * count) % count;
