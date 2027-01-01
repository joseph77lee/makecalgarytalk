/**
 * NPCs of the map (requirement.md v2.48 §4a): the people of the city's era and where each works, and a
 * small state machine per NPC that walks them through their day (npcLife.ts says what they do when).
 * Pure (no three.js, no React): the map renders the states in lifeView.tsx. Client only — nothing
 * here is ever sent to the server, and no NPC represents a real resident.
 */
import type { DayPart } from '../common';
import type { Job } from '../discovery';
import { firstStep, NEWCOMERS, PEOPLE, planFor, SEATS, type Act, type HomeKey, type LifeEra, type Load, type PlaceKey, type RoutineKey, type Step, type Work } from './npcLife';
import { CABIN_HALF, CABINS, CART_TURN, COMMON_PLACES, doorway, SCHOOL, type Cabin } from './npcPlaces';
import type { SceneAct } from './npcScenes';
import { BEND, type Hand } from './npcWork';
import { seeded, type MapSeason, type Vec2 } from './scene';
import type { MapWeatherState } from './weatherLook';

export type DayPhaseName = 'day' | 'sunset' | 'night';
export type Age = 'kid' | 'adult' | 'elder';
export type Hat = 'none' | 'campaign' | 'brim' | 'bonnet' | 'toque' | 'cap';
export type Mode = 'walk' | 'work' | 'idle' | 'chat' | 'indoors' | 'react' | 'play' | 'scene';
export type { Work } from './npcLife';

export interface JobLook {
  /** Coat/shirt colour, trousers or skirt colour (summer). */
  top: string;
  bottom: string;
  hat: Hat;
  work: Work;
  age: Age;
  /** Carries a lantern on night rounds. */
  lantern?: boolean;
}

/** How each Fort Era job looks and works. Clothing is plain period work dress — no costume clichés (§4a). */
export const JOB_LOOK: Record<Job, JobLook> = {
  nwmp: { top: '#b3262a', bottom: '#2a2f3a', hat: 'campaign', work: 'stand', age: 'adult', lantern: true },
  blacksmith: { top: '#5b4a3a', bottom: '#3a3530', hat: 'none', work: 'hammer', age: 'adult' },
  carpenter: { top: '#8a6a3a', bottom: '#4a4038', hat: 'cap', work: 'chop', age: 'adult' },
  trader: { top: '#3f5a46', bottom: '#3c3a36', hat: 'brim', work: 'carry', age: 'adult' },
  cook: { top: '#e8e1d2', bottom: '#5a4a3a', hat: 'cap', work: 'stir', age: 'adult' },
  laundress: { top: '#6a7fa0', bottom: '#5a5048', hat: 'bonnet', work: 'hang', age: 'adult' },
  farmer: { top: '#a0553a', bottom: '#3d4a5a', hat: 'brim', work: 'feed', age: 'adult' },
  teacher: { top: '#4a3f5a', bottom: '#2f2a30', hat: 'none', work: 'teach', age: 'adult' },
  doctor: { top: '#2f2f33', bottom: '#2a2a2e', hat: 'brim', work: 'stand', age: 'elder', lantern: true },
  mail_rider: { top: '#6a4a2f', bottom: '#3a3530', hat: 'brim', work: 'stand', age: 'adult' },
  fisher: { top: '#5a6a3a', bottom: '#3a3a36', hat: 'brim', work: 'fish', age: 'adult' },
  kids: { top: '#c9963a', bottom: '#4a5a6a', hat: 'none', work: 'run', age: 'kid' },
  elder: { top: '#6b5a4a', bottom: '#3a3530', hat: 'brim', work: 'sit', age: 'elder' },
  // Railway Era (1883–): the railway's people in navy, the telegraph operator in shirtsleeves.
  station_master: { top: '#1f2a44', bottom: '#1f2a44', hat: 'cap', work: 'stand', age: 'adult', lantern: true },
  porter: { top: '#2f3a52', bottom: '#2a2a2e', hat: 'cap', work: 'carry', age: 'adult' },
  telegraph_operator: { top: '#e8e0cc', bottom: '#2f2a28', hat: 'none', work: 'tap', age: 'adult' },
  shopkeeper: { top: '#3f5a46', bottom: '#3c3a36', hat: 'none', work: 'sweep', age: 'adult' },
};

/** Skin tones and hair colours: people of every background live at the fort. */
const SKIN = ['#f1c9a5', '#e0ac85', '#c68b62', '#a8704a', '#8a5636', '#6b4128', '#d9a07a'];
const HAIR = ['#2b1d14', '#4a2f1d', '#6b4a2b', '#a07a4a', '#c9b27a', '#1c1c1c', '#8a8a86'];
/** Winter coats (heavier, darker) and toques. */
const WINTER_TOP = ['#5a3a2a', '#3a4a5a', '#4a3a4a', '#6a2f2a', '#3a4a3a'];

export interface NpcSpec {
  id: number;
  job: Job;
  age: Age;
  home: Vec2;
  work: Vec2;
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  winterTop: string;
  hat: Hat;
  /** False: their character model wears no brimmed hat, so no gust can take one (lifeModels wearsHat). */
  hatted?: boolean;
  /** Body scale (kids small, varied adults). */
  scale: number;
  /** Walking speed, units a second. */
  speed: number;
  /** Whose dog follows them (index into the dogs), or -1. */
  seed: number;
  lantern: boolean;
  /** Elders may walk with a cane. */
  cane: boolean;
  /** Which community's area the NPC belongs to (null = the fort settlement). */
  community: string | null;
  era: LifeEra;
  /** A village's own square (its people gather there, not at the fort). */
  square?: Vec2;
  routine?: RoutineKey;
  retired?: boolean;
  /** Whose home they live in (npcLife.ts households). */
  house?: HomeKey;
  /** The character model and whether it is a woman (the fort's own people; others draw it from the seed). */
  look?: string;
}

/** Everything the NPCs need to know about the map (built once from the layout). */
export interface NpcWorld {
  /** Is this point dry land a person can stand on (not water, not inside the fort's walls)? */
  walkable: (x: number, z: number) => boolean;
  /** Does a straight walk from a to b cross water? */
  crossesWater: (a: Vec2, b: Vec2) => boolean;
  /** Waypoints from a to b around houses and other footprints (null: no way on land). */
  path?: (a: Vec2, b: Vec2) => Vec2[] | null;
  /**
   * Routes still allowed this frame (the caller refills it every frame): when everyone heads home at
   * sunset the routes are worked out over a few frames instead of all in one.
   */
  routeBudget?: { left: number; refill: () => void };
  /** Independent villages with their active residents. */
  villages: { code: string; x: number; z: number; active: number }[];
  /** Active residents of the fort settlement. */
  settlementActive: number;
  plaza: Vec2;
  gate: Vec2;
  market: Vec2;
  /** Land right by the river near the fort (fisher, laundress). */
  bank: Vec2[];
  /** Railway Era work spots: the station platform (two places), the post office and general store doors. */
  railway?: { platform: Vec2; platformB: Vec2; office: Vec2; store: Vec2; /** From the platform toward the rails (length 1). */ toTrack: Vec2 };
}

/** The nearest walkable point to `p` (spiral search), or p itself if none is near. */
export function nearestWalkable(world: NpcWorld, p: Vec2, max = 12): Vec2 {
  if (world.walkable(p[0], p[1])) return p;
  for (let r = 0.75; r <= max; r += 0.75) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const q: Vec2 = [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];
      if (world.walkable(q[0], q[1])) return q;
    }
  }
  return p;
}

/** Nominal work spots around the fort (gate faces south; the plaza is in front of it). */
function workSpot(world: NpcWorld, job: Job, k: number): Vec2 {
  const [px, pz] = world.plaza;
  const near = (x: number, z: number) => nearestWalkable(world, [x, z]);
  switch (job) {
    case 'nwmp':
      return k % 2 ? near(world.gate[0] + 1.6, world.gate[1] + 0.8) : near(world.gate[0] - 1.6, world.gate[1] + 0.8);
    case 'blacksmith':
      return near(9, 2);
    case 'carpenter':
      return near(-10, 4);
    case 'trader':
      return near(world.market[0] - 2, world.market[1] + 1);
    case 'cook':
      // The cook's fire is where everyone eats and sits in the evening.
      return near(COMMON_PLACES.fire[0], COMMON_PLACES.fire[1] - 0.75);
    case 'laundress':
      return world.bank[(k * 3 + 1) % Math.max(1, world.bank.length)] ?? near(-6, -8);
    case 'farmer':
      return near(28 + k * 6, 26 - k * 4);
    case 'teacher':
      return near(px - 6, pz + 3);
    case 'doctor':
      return near(px + 5, pz + 4);
    case 'mail_rider':
      return near(px + 3.5, pz - 2);
    case 'fisher':
      return world.bank[(k * 5) % Math.max(1, world.bank.length)] ?? near(4, -10);
    case 'kids':
      return near(px + Math.cos(k * 2.1) * 2.5, pz + Math.sin(k * 2.1) * 2.5);
    case 'elder':
      return near(px - 3.8, pz - 1.2);
    case 'station_master':
      return world.railway ? near(...world.railway.platform) : near(px, pz + 5);
    case 'porter':
      return world.railway ? near(...world.railway.platformB) : near(px - 2, pz + 5);
    case 'telegraph_operator':
      return world.railway ? near(...world.railway.office) : near(px + 6, pz - 3);
    case 'shopkeeper':
      return world.railway ? near(...world.railway.store) : near(px + 6, pz + 1);
  }
}

/** How many NPCs live around the fort for its active residents (§4a: density follows activity). */
export function settlementExtra(active: number): number {
  return Math.min(12, Math.floor(active / 4));
}
/** NPCs around an independent village for its active residents. */
export function villagePeople(active: number): number {
  return Math.min(6, Math.ceil(active / 3));
}

/** In front of a cabin's door; those who live together stand side by side. */
export function cabinDoor(c: Cabin, k = 0): Vec2 {
  const out = CABIN_HALF + 0.35 + 0.35 * (k % 2);
  const side = ((k % 4) - 1.5) * 0.5;
  return [c.at[0] + Math.sin(c.rotation) * out + Math.cos(c.rotation) * side, c.at[1] + Math.cos(c.rotation) * out - Math.sin(c.rotation) * side];
}

/**
 * The people of an era (npcLife.ts PEOPLE) in their own cabins, more as the settlement grows, and a
 * few around each village. Always the same for the same map.
 */
export function population(world: NpcWorld, era: LifeEra): NpcSpec[] {
  const rnd = seeded(1875);
  const out: NpcSpec[] = [];
  const counts = new Map<Job, number>();
  const living = new Map<HomeKey, number>();
  const add = (job: Job, home: Vec2, work: Vec2, community: string | null, more: Partial<NpcSpec> = {}) => {
    const look = JOB_LOOK[job];
    const old = rnd();
    // The fort's own people have a set age; newcomers and villagers may be elderly.
    const age: Age = job === 'kids' ? 'kid' : more.retired ? 'elder' : more.look ? (job === 'doctor' ? 'adult' : look.age) : old < 0.12 ? 'elder' : look.age;
    const scale = age === 'kid' ? 0.62 + rnd() * 0.08 : 0.92 + rnd() * 0.16;
    out.push({
      id: out.length,
      job,
      age,
      home,
      work,
      skin: SKIN[Math.floor(rnd() * SKIN.length)],
      hair: age === 'elder' ? '#c9c6bf' : HAIR[Math.floor(rnd() * HAIR.length)],
      top: look.top,
      bottom: look.bottom,
      winterTop: job === 'nwmp' ? '#7a1f22' : WINTER_TOP[Math.floor(rnd() * WINTER_TOP.length)],
      hat: look.hat,
      scale,
      // Matched to the character models' walk and run clips, so their feet do not slide (kids run).
      speed: age === 'kid' ? 2.4 : age === 'elder' ? 0.5 : 0.8 + rnd() * 0.15,
      seed: rnd(),
      lantern: !!look.lantern,
      cane: age === 'elder' && rnd() < 0.6,
      community,
      era,
      ...more,
    });
    counts.set(job, (counts.get(job) ?? 0) + 1);
  };
  const homeAt = (home: HomeKey): Vec2 => {
    const k = living.get(home) ?? 0;
    living.set(home, k + 1);
    if (home === 'fort') return nearestWalkable(world, [world.gate[0] + (k % 2 ? 0.5 : -0.5), world.gate[1]]);
    if (home === 'station') return nearestWalkable(world, world.railway?.platform ?? world.plaza);
    return nearestWalkable(world, cabinDoor(CABINS[home], k));
  };
  for (const m of PEOPLE[era]) add(m.job, homeAt(m.home), workSpot(world, m.job, counts.get(m.job) ?? 0), null, { routine: m.routine, retired: m.retired, look: m.look, house: m.home });
  for (let i = 0; i < settlementExtra(world.settlementActive); i++) {
    const m = NEWCOMERS[i % NEWCOMERS.length];
    add(m.job, homeAt(m.home), workSpot(world, m.job, counts.get(m.job) ?? 0), null, { house: m.home });
  }
  const villageJobs: Job[] = ['farmer', 'kids', 'elder', 'carpenter', 'laundress', 'trader'];
  for (const v of world.villages) {
    const square = nearestWalkable(world, [v.x + Math.cos(1.45) * 3.5, v.z + Math.sin(1.45) * 3.5]);
    for (let i = 0; i < villagePeople(v.active); i++) {
      const job = villageJobs[i % villageJobs.length];
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const home = nearestWalkable(world, [v.x + Math.cos(a) * 9, v.z + Math.sin(a) * 9]);
      const work = job === 'farmer' ? nearestWalkable(world, [v.x + Math.cos(a) * 16, v.z + Math.sin(a) * 16]) : nearestWalkable(world, [v.x + Math.cos(a) * 3.5, v.z + Math.sin(a) * 3.5]);
      add(job, home, work, v.code, { square });
    }
  }
  return out;
}

// --- the daily schedule and weather ---------------------------------------------------------------

export interface NpcContext {
  phase: DayPhaseName;
  weather: MapWeatherState;
  season: MapSeason;
  festival: boolean;
  /** The part of the day and the Calgary date (npcLife.ts); `phase` is only the light. */
  part: DayPart;
  day: string;
}

export interface Goal {
  at: Vec2;
  /** What the NPC does once there. */
  mode: Mode;
  act: Act;
  /** Where they look while there (the fire, the teacher). */
  face?: Vec2;
  /** On a seat by the fire. */
  seated?: boolean;
}

/** The seats round the fire (drawn in npcHomes.tsx), and room behind them for everyone else. */
export const SEAT_RADIUS = 1.35;
const spread = (centre: Vec2, n: number, of: number, r: number, turn = 0): Vec2 => {
  const a = (n / of) * Math.PI * 2 + turn;
  return [centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r];
};
export const fireSeat = (i: number): Vec2 => spread(COMMON_PLACES.fire, i, SEATS, SEAT_RADIUS);
function firePlace(id: number): Vec2 {
  if (id < SEATS) return fireSeat(id);
  const k = id - SEATS;
  return k < 10 ? spread(COMMON_PLACES.fire, k, 10, 2.1, 0.3) : spread(COMMON_PLACES.fire, k - 10, 14, 2.8, 0.1);
}

/** Where a place is for this person (people sharing a place stand a little apart). */
export function placeAt(world: NpcWorld, spec: NpcSpec, key: PlaceKey, pick = 0): Vec2 {
  const near = (p: Vec2) => nearestWalkable(world, p);
  const apart = (p: Vec2, r: number) => near(spread(p, (spec.id * 0.382) % 1, 1, r));
  const plaza = spec.square ?? world.plaza;
  switch (key) {
    case 'home':
      return spec.home;
    case 'work':
      return spec.work;
    case 'hearth':
      return near(firePlace(spec.id));
    case 'kitchen':
      return near([COMMON_PLACES.fire[0] + 0.9, COMMON_PLACES.fire[1] - 1.9]);
    case 'woodpile':
      return apart([COMMON_PLACES.woodpile[0] + 0.2, COMMON_PLACES.woodpile[1] - 0.9], 0.45);
    case 'trough':
      return near([COMMON_PLACES.trough[0], COMMON_PLACES.trough[1] - 0.8]);
    case 'cart':
      return near(COMMON_PLACES.cart);
    case 'site': {
      const [x, z] = workSpot(world, 'carpenter', 0);
      return near([x - 1.3, z - 0.4]);
    }
    case 'plaza':
      return apart(plaza, spec.square ? 1.6 : 2.6);
    case 'green':
      // One spot for all the children, so they play together.
      return near(plaza);
    case 'market':
      return apart(world.market, 0.9);
    case 'water':
      return apart(COMMON_PLACES.water, 0.7);
    case 'woodlot':
      return apart(COMMON_PLACES.woodlot, 1);
    case 'gate':
      return apart(world.gate, 1);
    case 'paddock':
      return apart([-13, -1], 1.2);
    case 'hens':
      return apart(HEN_YARD, 0.9);
    case 'bench':
      return near(spec.job === 'elder' ? spec.work : [world.plaza[0] - 3.8, world.plaza[1] - 0.2]);
    case 'lessons':
      return near(spread(lessonSpot(world), spec.id % 5, 5, 1.1, 0.6));
    case 'smithy':
      return apart(workSpot(world, 'blacksmith', 0), 1.1);
    case 'visit': {
      const doors = Object.values(CABINS);
      return near(cabinDoor(doors[(spec.id + Math.floor(pick * 97)) % doors.length], spec.id));
    }
    case 'platform':
      return world.railway ? apart(world.railway.platformB, 0.9) : spec.work;
    case 'store':
      return world.railway ? apart(world.railway.store, 1) : apart(world.market, 0.9);
    case 'office':
      return world.railway ? apart(world.railway.office, 0.7) : spec.work;
    case 'school':
      // The teacher at the door, the children just before it.
      return near(doorway(SCHOOL, spec.job === 'teacher' ? 0.45 : 0.8 + (spec.id % 3) * 0.3));
    case 'puddle':
      return apart(PUDDLE(world), 0.9);
  }
}
/** The puddle on the green (npcTraces.tsx draws it in the rain). */
export const PUDDLE = (world: Pick<NpcWorld, 'plaza'>): Vec2 => [world.plaza[0] - 1.6, world.plaza[1] - 1.8];
/** The hens' yard, beside the cabins. */
export const HEN_YARD: Vec2 = [10.4, -8];
const lessonSpot = (world: NpcWorld): Vec2 => workSpot(world, 'teacher', 0);

const modeOf = (act: Act): Mode => (act === 'indoors' || act === 'play' ? act : act === 'idle' || act === 'sit' || act === 'eat' ? 'idle' : 'work');

/** Where a step of the day takes someone, and what they do there. */
export function goalFor(spec: NpcSpec, step: Step, world: NpcWorld, pick = 0): Goal {
  const toward: Partial<Record<PlaceKey, Vec2>> = { woodpile: COMMON_PLACES.woodpile, trough: COMMON_PLACES.trough, kitchen: COMMON_PLACES.fire, cart: [COMMON_PLACES.cart[0] + Math.sin(CART_TURN), COMMON_PLACES.cart[1] + Math.cos(CART_TURN)] };
  const face = toward[step.at] ?? (step.at === 'hearth' || (step.at === 'work' && spec.job === 'cook') ? COMMON_PLACES.fire : step.at === 'lessons' ? lessonSpot(world) : undefined);
  // Only those with a seat by the fire sit down there.
  const act: Act = step.act === 'sit' && step.at === 'hearth' && spec.id >= SEATS ? 'idle' : step.act;
  return { at: placeAt(world, spec, step.at, pick), mode: modeOf(act), act, face, seated: act === 'sit' || (act === 'eat' && step.at === 'hearth' && spec.id < SEATS) };
}

/** How weather changes walking (§4a): rain → hurrying under umbrellas. */
export function walkFactor(weather: MapWeatherState): number {
  return weather === 'rain' || weather === 'storm' ? 1.35 : weather === 'snow' ? 0.85 : 1;
}
export const usesUmbrella = (spec: NpcSpec, weather: MapWeatherState) => weather === 'rain' && spec.age !== 'kid';
/** Winter coats and toques (or the NWMP's buffalo-coat brown) once it is cold; chinook → coats come off. */
export function dressFor(spec: NpcSpec, season: MapSeason, weather: MapWeatherState): { top: string; hat: Hat } {
  const cold = season === 'winter' && weather !== 'chinook';
  return { top: cold ? spec.winterTop : spec.top, hat: cold && spec.hat !== 'campaign' && spec.hat !== 'bonnet' ? 'toque' : spec.hat };
}

// --- the state machine ----------------------------------------------------------------------------

export interface NpcState {
  x: number;
  z: number;
  heading: number;
  mode: Mode;
  /** Waypoints still to walk (the last one is the goal). */
  path: Vec2[];
  goal: Goal | null;
  /** The plan of this part of the day (npcLife.ts), the step they are on and where it takes them. */
  plan: Step[];
  planKey: string | null;
  step: number;
  want: Goal | null;
  /** Seconds spent on this step, and seconds until a change of plan is acted on (not all at once). */
  dwell: number;
  lag: number | null;
  /** What they carry, seconds left of bending for it, and a hand-over under way (npcWork.ts). */
  load: Load | null;
  bend: number;
  hand: Hand | null;
  /** This step's load, letter or water has been handed over. */
  gave: boolean;
  /** Someone is on the way here with something for them: they stay until it comes. */
  awaited: boolean;
  /** Seconds in the current mode (work cycles, reactions). */
  t: number;
  /** Walk-cycle phase (radians). */
  stride: number;
  /** A tapped NPC reacts (wave, jump, bow, tip hat, laugh) for a moment. */
  reaction: Reaction | null;
  /** How long this reaction lasts, and which way they looked before it. */
  reactFor: number;
  back: number;
  /** Seconds left of a greeting given in passing (they keep walking). */
  greet: number;
  /** In a small scene (npcScenes.ts): `on` it moves them, `hold` they carry on but do not go off. */
  scene: 'on' | 'hold' | null;
  cue: { act: SceneAct; seated: boolean; aim?: Vec2 } | null;
  /** What they carry stands on the ground beside them. */
  down: boolean;
  /** Chinook: a hat blown off (seconds since; null = on the head), and who has picked it up. */
  hatOff: number | null;
  hatWith: number | null;
  /** Where it was blown off: x, z and the way they faced. */
  hatFrom: [number, number, number];
  /** Children at play (stepPlay): where they are heading, how fast, how long they wait, who is "it". */
  play: { to: [number, number] | null; speed: number; wait: number; it: boolean; moving: boolean };
}

export type Reaction = 'wave' | 'jump' | 'bow' | 'tip' | 'laugh' | 'look' | 'shush' | 'beckon' | 'waveoff' | 'pat' | 'wipe' | 'lift' | 'glance';
export const REACTIONS: Reaction[] = ['wave', 'jump', 'bow', 'tip', 'laugh', 'look', 'shush', 'beckon', 'waveoff', 'pat', 'wipe', 'lift', 'glance'];
export const REACT_SECONDS = 2.6;

export function initialState(spec: NpcSpec): NpcState {
  return { x: spec.home[0], z: spec.home[1], heading: spec.seed * 6.28, mode: 'idle', path: [], goal: null, plan: [], planKey: null, step: 0, want: null, dwell: 0, lag: null, load: null, bend: 0, hand: null, gave: false, awaited: false, t: 0, stride: spec.seed * 10, reaction: null, reactFor: REACT_SECONDS, back: 0, greet: 0, scene: null, cue: null, down: false, hatOff: null, hatWith: null, hatFrom: [0, 0, 0], play: { to: null, speed: 0, wait: spec.seed * 2, it: false, moving: false } };
}

const planKey = (ctx: NpcContext) => `${ctx.day}|${ctx.part}|${ctx.festival}|${ctx.weather === 'storm' || ctx.weather === 'rain' || ctx.weather === 'snow' || ctx.weather === 'chinook' ? ctx.weather : ''}`;

/** Does this plan still use what someone carries (a bag of letters, the cart, something to deliver)? */
const uses = (plan: Step[], load: Load) => plan.some((x) => x.give === load || (load === 'mailbag' && x.letter) || (load === 'cart' && x.pour));
/** On the way with something for someone: that comes before a new part of the day. */
const delivering = (s: NpcState) => s.load !== null && s.plan[s.step]?.give === s.load;

/** Someone reached the place of their step: what the plan has no use for is put down. */
function arrive(s: NpcState): void {
  s.mode = s.goal!.mode;
  s.t = 0;
  faceGoal(s);
  if (!s.load || uses(s.plan, s.load)) return;
  s.load = null;
  if (s.mode !== 'indoors') s.bend = BEND;
}

/** Takes up the plan for this part of the day. */
function adopt(spec: NpcSpec, s: NpcState, ctx: NpcContext, world: NpcWorld): void {
  s.planKey = planKey(ctx);
  s.lag = null;
  s.plan = planFor(spec, ctx);
  s.step = firstStep(spec, ctx, s.plan.length);
  // Nothing comes from nowhere: a delivery starts where the load is picked up.
  for (let k = 0; k < s.plan.length && s.load === null && needsLoad(s.plan[s.step]); k++) s.step = (s.step + s.plan.length - 1) % s.plan.length;
  // A round (the mail, the water cart) starts where the bag or the cart is.
  const round = s.plan.findIndex((x) => x.take === 'mailbag' || x.take === 'cart');
  if (round >= 0 && s.load === null) s.step = round;
  // The water cart goes back to its place by the river first.
  if (s.load === 'cart' && !uses(s.plan, 'cart') && ctx.weather !== 'storm') {
    s.plan = [{ at: 'cart', act: 'stand', secs: 3, once: true }, ...s.plan];
    s.step = 0;
  }
  s.gave = false;
  s.dwell = 0;
  s.want = goalFor(spec, s.plan[s.step], world, spec.seed);
}

const needsLoad = (x: Step) => !!(x.give || x.letter || x.pour);

/** Puts an NPC straight at its current goal (when the map opens, so people are already about). */
export function settle(spec: NpcSpec, s: NpcState, ctx: NpcContext, world: NpcWorld): void {
  s.load = null;
  s.hand = null;
  s.scene = null;
  s.cue = null;
  s.down = false;
  s.bend = 0;
  adopt(spec, s, ctx, world);
  const goal = s.want!;
  // Part of the way through their step, so they do not all move on together.
  s.dwell = s.plan[s.step].once ? 0 : spec.seed * s.plan[s.step].secs;
  s.x = goal.at[0];
  s.z = goal.at[1];
  s.goal = goal;
  s.path = [];
  s.mode = goal.mode;
  s.t = spec.seed * 5;
  faceGoal(s);
}

/** Turns someone who has arrived toward what they came for (the fire, the teacher). */
function faceGoal(s: NpcState): void {
  const f = s.goal?.face;
  if (f) s.heading = Math.atan2(f[0] - s.x, f[1] - s.z);
}

/**
 * A route from a to b: around houses and other footprints when the world knows them; otherwise (or
 * when there is no way on land) straight, or by way of the plaza when the straight walk would cross water.
 */
export function route(world: NpcWorld, a: Vec2, b: Vec2): Vec2[] {
  const around = world.path?.(a, b);
  if (around) return around;
  if (!world.crossesWater(a, b)) return [b];
  // No way on land: by way of the plaza (the ford), around houses on whichever side has them.
  const toPlaza = world.path?.(a, world.plaza) ?? [world.plaza];
  const onward = world.path?.(world.plaza, b) ?? [b];
  return [...toPlaza, ...onward];
}

const same = (a: Goal | null, b: Goal) => !!a && a.act === b.act && a.at[0] === b.at[0] && a.at[1] === b.at[1];

/**
 * One step of an NPC (mutates `s`): takes up the plan of this part of the day, walks to each step's
 * place along its route and works, plays, idles or goes indoors there, then goes on to the next step;
 * a reaction interrupts everything for REACT_SECONDS.
 */
export function stepNpc(spec: NpcSpec, s: NpcState, ctx: NpcContext, world: NpcWorld, dt: number): void {
  s.t += dt;
  if (s.hatOff !== null) {
    s.hatOff += dt;
    // In a scene somebody is bringing it back.
    if (s.hatOff > 6 && s.scene !== 'on') s.hatOff = null;
  } else if (ctx.weather === 'chinook' && spec.hat !== 'none' && spec.hatted !== false && s.mode === 'walk' && ((spec.seed * 997 + s.t) % 23) < dt) {
    // A gust takes the hat now and then.
    loseHat(s);
  }
  if (s.reaction) {
    if (s.t >= s.reactFor) {
      // Back to what they were doing.
      s.reaction = null;
      s.t = 0;
      s.mode = s.path.length ? 'walk' : (s.goal?.mode ?? 'idle');
      if (!s.path.length) {
        s.heading = s.back;
        faceGoal(s);
      }
    }
    return;
  }
  if (s.bend > 0) {
    s.bend -= dt;
    return;
  }
  // Handing something over (npcWork.ts stepHands ends it), or in a scene that moves them (npcScenes.ts).
  if (s.hand || s.scene === 'on') return;
  const held = s.scene === 'hold';
  if (s.planKey === null) adopt(spec, s, ctx, world);
  else if (!held && s.planKey !== planKey(ctx) && !(delivering(s) && ctx.weather !== 'storm')) {
    // People do not all drop their work at the same moment (but a storm hurries them).
    s.lag = (s.lag ?? spec.seed * (ctx.weather === 'storm' ? 2 : 10)) - dt;
    if (s.lag <= 0) adopt(spec, s, ctx, world);
  } else if (!held && s.plan.length > 1 && s.mode !== 'walk' && s.goal !== null && same(s.goal, s.want!)) {
    s.dwell += dt;
    if (s.dwell > s.plan[s.step].secs && !s.awaited) {
      s.dwell = 0;
      const { take, once } = s.plan[s.step];
      if (take && s.load === null) {
        s.load = take;
        s.bend = BEND;
      }
      s.gave = false;
      if (once) s.plan = s.plan.filter((_, i) => i !== s.step);
      else s.step = s.step + 1;
      s.step %= s.plan.length;
      s.want = goalFor(spec, s.plan[s.step], world, (spec.seed * 7 + s.step * 0.37) % 1);
    }
  }
  const goal = s.want!;
  if (!same(s.goal, goal)) {
    // Out of routes this frame: keep doing what it was doing and try again next frame.
    if (world.routeBudget) {
      if (world.routeBudget.left <= 0) return;
      world.routeBudget.left--;
    }
    s.goal = goal;
    s.path = route(world, [s.x, s.z], goal.at);
    if (s.mode !== 'indoors' || goal.mode !== 'indoors') s.mode = 'walk';
    s.t = 0;
  }
  if (s.mode === 'walk') {
    const target = s.path[0];
    if (!target) {
      arrive(s);
      return;
    }
    const dx = target[0] - s.x;
    const dz = target[1] - s.z;
    const d = Math.hypot(dx, dz);
    const speed = spec.speed * walkFactor(ctx.weather) * (s.load ? LOADED : 1);
    if (d < 0.05) {
      s.path.shift();
      if (!s.path.length) arrive(s);
      return;
    }
    const step = Math.min(d, speed * dt);
    s.x += (dx / d) * step;
    s.z += (dz / d) * step;
    s.heading = Math.atan2(dx, dz);
    s.stride += step * (spec.age === 'kid' ? 5.5 : 4.2);
  }
}

/** How much room a person takes. */
export const roomOf = (spec: NpcSpec): number => (spec.age === 'kid' ? 0.16 : 0.2);
/**
 * Whoever works keeps their spot and others step round them, unless someone was given (nearly) the
 * same spot: then the later one gives way until there is room for both.
 */
export function holdsSpot(specs: NpcSpec[], states: NpcState[], i: number): boolean {
  const s = states[i];
  if (s.scene === 'on') return true;
  if (s.mode !== 'work') return false;
  for (let j = 0; j < i; j++) {
    const o = states[j];
    if (o.mode === 'work' && Math.hypot(o.x - s.x, o.z - s.z) < (roomOf(specs[i]) + roomOf(specs[j])) * 0.97) return false;
  }
  return true;
}

/** Seconds a hat is in the air, and how far it goes to their left and ahead (for a body of scale 1). */
export const HAT_FLIGHT = 4.5;
export const HAT_DRIFT: Vec2 = [1.1, 0.4];
export function loseHat(s: NpcState): void {
  s.hatOff = 0;
  s.hatWith = null;
  s.hatFrom = [s.x, s.z, s.heading];
}
/** Where a hat blown off here would come down (`size`: the drawn size of the body). */
export function hatLands(s: Pick<NpcState, 'x' | 'z' | 'heading'>, size: number): Vec2 {
  const [lx, lz] = [HAT_DRIFT[0] * HAT_FLIGHT * size, HAT_DRIFT[1] * HAT_FLIGHT * size];
  return [s.x + lx * Math.cos(s.heading) + lz * Math.sin(s.heading), s.z - lx * Math.sin(s.heading) + lz * Math.cos(s.heading)];
}

/** People with their hands full walk a little slower. */
const LOADED = 0.85;

/** Sends someone home for the rest of this part of the day (children who were called in). */
export function sendHome(spec: NpcSpec, s: NpcState, world: NpcWorld): void {
  s.plan = [{ at: 'home', act: 'indoors', secs: 60 }];
  s.step = 0;
  s.dwell = 0;
  s.want = goalFor(spec, s.plan[0], world, spec.seed);
}

/** Goes on with what they hold: to the place it is for, or put down here. */
export function deliver(spec: NpcSpec, s: NpcState, world: NpcWorld): void {
  const k = s.plan.findIndex((x) => x.give === s.load);
  if (k < 0) {
    s.load = null;
    s.bend = BEND;
    return;
  }
  s.step = k;
  s.gave = false;
  s.dwell = 0;
  s.want = goalFor(spec, s.plan[k], world, spec.seed);
}

/** Starts a tap reaction (turns toward the camera's heading `face`; null: stays as they sit). */
export function react(s: NpcState, reaction: Reaction, face: number | null, secs = REACT_SECONDS): void {
  // Tapped again before it was over: they still go back to where they first looked.
  if (!s.reaction) s.back = s.heading;
  s.reaction = reaction;
  s.reactFor = secs;
  s.t = 0;
  s.mode = 'react';
  if (face !== null) s.heading = face;
}

// --- children at play: tag ---------------------------------------------------------------------------

/** How far children roam from their play spot, and their paces. */
export const PLAY_RADIUS = 4.5;
const PLAY_WALK = 0.6;
const PLAY_JOG = 1.3;
export const PLAY_RUN = 2.3;
/** Caught within this distance; chased children notice "it" within FLEE. */
const TAG = 0.45;
const FLEE = 2.6;

/** A small deterministic random number from a few integers (no shared random state). */
const hash = (...n: number[]) => {
  let h = 2166136261;
  for (const v of n) h = Math.imul(h ^ Math.floor(v * 1000), 16777619);
  return ((h >>> 0) % 100000) / 100000;
};

/**
 * One step of the children playing at their spot (mutates them): a game of tag. One child is "it" and
 * runs after the nearest other child; a tagged child becomes "it" after a short pause; children near
 * "it" run away; the rest wander about, now walking, now jogging, pausing in between. Everyone stays
 * within PLAY_RADIUS of the spot and on open ground. `time` only seeds choices (deterministic).
 */
export function stepPlay(kids: { spec: NpcSpec; s: NpcState }[], spot: Vec2, world: NpcWorld, dt: number, time: number): void {
  if (!kids.length) return;
  if (!kids.some((k) => k.s.play.it)) kids[Math.floor(hash(time / 30, kids.length) * kids.length) % kids.length].s.play.it = true;
  const it = kids.find((k) => k.s.play.it)!;
  for (const k of kids) {
    const { spec, s } = k;
    const p = s.play;
    p.moving = false;
    if (p.wait > 0) {
      p.wait -= dt;
      continue;
    }
    let target: Vec2 | null = null;
    let speed = 0;
    if (k === it) {
      // Chase the nearest other child.
      let best: NpcState | null = null;
      let bd = Infinity;
      for (const o of kids) {
        if (o === k) continue;
        const d = Math.hypot(o.s.x - s.x, o.s.z - s.z);
        if (d < bd) {
          bd = d;
          best = o.s;
        }
      }
      if (best && bd < TAG) {
        // Tagged: they are "it" now, and get a moment before giving chase.
        p.it = false;
        best.play.it = true;
        best.play.wait = 1.2;
        best.play.to = null;
        p.wait = 0.4;
        p.to = null;
        continue;
      }
      if (best) {
        target = [best.x, best.z];
        speed = PLAY_RUN;
      }
    } else {
      const d = Math.hypot(it.s.x - s.x, it.s.z - s.z);
      if (d < FLEE && !it.s.play.wait) {
        // Run away from "it", toward open ground away from it, inside the play area.
        const ax = (s.x - it.s.x) / (d || 1);
        const az = (s.z - it.s.z) / (d || 1);
        target = [s.x + ax * 2, s.z + az * 2];
        speed = PLAY_RUN * 0.95;
        p.to = null;
      } else {
        if (!p.to || Math.hypot(p.to[0] - s.x, p.to[1] - s.z) < 0.15) {
          if (p.to) {
            // Reached a spot: pause, then off again.
            p.to = null;
            p.wait = 0.4 + hash(spec.id, time, 1) * 1.8;
            continue;
          }
          const a = hash(spec.id, time, 2) * Math.PI * 2;
          const r = Math.sqrt(hash(spec.id, time, 3)) * PLAY_RADIUS * 0.9;
          p.to = [spot[0] + Math.cos(a) * r, spot[1] + Math.sin(a) * r];
          p.speed = hash(spec.id, time, 4) < 0.45 ? PLAY_JOG : PLAY_WALK;
        }
        target = p.to;
        speed = p.speed;
      }
    }
    if (!target) continue;
    // Keep inside the play area.
    const ox = target[0] - spot[0];
    const oz = target[1] - spot[1];
    const od = Math.hypot(ox, oz);
    if (od > PLAY_RADIUS) target = [spot[0] + (ox / od) * PLAY_RADIUS, spot[1] + (oz / od) * PLAY_RADIUS];
    const dx = target[0] - s.x;
    const dz = target[1] - s.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) continue;
    const step = Math.min(d, speed * dt);
    const nx = s.x + (dx / d) * step;
    const nz = s.z + (dz / d) * step;
    if (!world.walkable(nx, nz)) {
      // Something in the way: choose another spot.
      p.to = null;
      p.wait = 0.3;
      continue;
    }
    s.x = nx;
    s.z = nz;
    s.heading = Math.atan2(dx, dz);
    s.stride += step * 5.5;
    p.moving = true;
  }
}
