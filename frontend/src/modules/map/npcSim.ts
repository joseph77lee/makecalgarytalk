/**
 * NPCs of the map (requirement.md v2.5 §4a): who lives at the fort, where each job works, the daily
 * schedule by the server's time of day, weather reactions, and a small state machine per NPC.
 * Pure (no three.js, no React): the map renders the states in npcView.tsx. Client only — nothing
 * here is ever sent to the server, and no NPC represents a real resident.
 */
import type { Job } from '../discovery';
import { seeded, type MapSeason, type Vec2 } from './scene';
import type { MapWeatherState } from './weatherLook';

export type DayPhaseName = 'day' | 'sunset' | 'night';
export type Age = 'kid' | 'adult' | 'elder';
export type Hat = 'none' | 'campaign' | 'brim' | 'bonnet' | 'toque' | 'cap';
export type Mode = 'walk' | 'work' | 'idle' | 'chat' | 'indoors' | 'react' | 'play';
/** Work animations (§4a): what the arms and body do at the work spot. */
export type Work = 'hammer' | 'chop' | 'sweep' | 'carry' | 'fish' | 'feed' | 'hang' | 'stand' | 'sit' | 'teach' | 'stir' | 'run' | 'tap';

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
  /** Houses of the settlement (people live there). */
  homes: Vec2[];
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
  railway?: { platform: Vec2; platformB: Vec2; office: Vec2; store: Vec2 };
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
      return near(7, -6);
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

/**
 * The fort's people: every Fort Era job at least once (two NWMP officers, three children), more
 * people as the settlement grows, and a few around each village. Always the same for the same map.
 */
export function population(world: NpcWorld, jobs: readonly Job[]): NpcSpec[] {
  const rnd = seeded(1875);
  const out: NpcSpec[] = [];
  const counts = new Map<Job, number>();
  const add = (job: Job, home: Vec2, work: Vec2, community: string | null) => {
    const look = JOB_LOOK[job];
    const age = job === 'kids' ? 'kid' : job === 'elder' || (job === 'doctor' && rnd() < 0.5) ? 'elder' : rnd() < 0.12 ? 'elder' : look.age;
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
    });
    counts.set(job, (counts.get(job) ?? 0) + 1);
  };
  const homeFor = (i: number): Vec2 => (world.homes.length ? world.homes[(i * 7) % world.homes.length] : nearestWalkable(world, [world.plaza[0] + 8 * Math.cos(i), world.plaza[1] + 8 * Math.sin(i)]));
  const base: Job[] = [...jobs, 'nwmp', 'kids', 'kids'];
  base.forEach((job, i) => add(job, homeFor(i), workSpot(world, job, counts.get(job) ?? 0), null));
  const extraJobs: Job[] = ['farmer', 'kids', 'carpenter', 'laundress', 'trader', 'elder', 'kids', 'cook'];
  for (let i = 0; i < settlementExtra(world.settlementActive); i++) {
    const job = extraJobs[i % extraJobs.length];
    add(job, homeFor(base.length + i), workSpot(world, job, counts.get(job) ?? 0), null);
  }
  const villageJobs: Job[] = ['farmer', 'kids', 'elder', 'carpenter', 'laundress', 'trader'];
  for (const v of world.villages) {
    for (let i = 0; i < villagePeople(v.active); i++) {
      const job = villageJobs[i % villageJobs.length];
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const home = nearestWalkable(world, [v.x + Math.cos(a) * 9, v.z + Math.sin(a) * 9]);
      const work = job === 'farmer' ? nearestWalkable(world, [v.x + Math.cos(a) * 16, v.z + Math.sin(a) * 16]) : nearestWalkable(world, [v.x + Math.cos(a) * 3.5, v.z + Math.sin(a) * 3.5]);
      add(job, home, work, v.code);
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
}

export interface Goal {
  at: Vec2;
  /** What the NPC does once there. */
  mode: Mode;
}

/**
 * Where an NPC wants to be (§4a): day → at work (kids play at the plaza); sunset → home, a few at the
 * plaza; night → indoors except the lantern carriers on their rounds; storm → everyone indoors;
 * snow → children play at the plaza (snowmen and snowballs); festival evenings → carollers at the plaza.
 */
export function goalFor(spec: NpcSpec, ctx: NpcContext, world: NpcWorld): Goal {
  const plazaSpot = (r: number): Vec2 => nearestWalkable(world, [world.plaza[0] + Math.cos(spec.seed * 6.28) * r, world.plaza[1] + Math.sin(spec.seed * 6.28) * r]);
  if (ctx.weather === 'storm') return { at: spec.home, mode: 'indoors' };
  if (ctx.festival && ctx.phase !== 'day' && spec.community === null && (spec.id % 4 === 1 || spec.job === 'kids')) return { at: plazaSpot(2.6), mode: 'idle' };
  if (ctx.phase === 'night') {
    if (spec.lantern && spec.community === null) return { at: spec.id % 2 ? world.gate : plazaSpot(3.5), mode: 'idle' };
    return { at: spec.home, mode: 'indoors' };
  }
  if (spec.job === 'kids') return { at: ctx.weather === 'snow' || ctx.phase === 'day' ? spec.work : spec.home, mode: ctx.phase === 'day' || ctx.weather === 'snow' ? 'play' : 'idle' };
  if (ctx.phase === 'sunset') return spec.id % 3 === 0 ? { at: plazaSpot(3.2), mode: 'idle' } : { at: spec.home, mode: 'idle' };
  return { at: spec.work, mode: JOB_LOOK[spec.job].work === 'sit' ? 'idle' : 'work' };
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
  /** Seconds in the current mode (work cycles, reactions). */
  t: number;
  /** Walk-cycle phase (radians). */
  stride: number;
  /** Seconds until the next errand or change of work spot. */
  next: number;
  /** A tapped NPC reacts (wave, jump, bow, tip hat, laugh) for a moment. */
  reaction: Reaction | null;
  /** Chinook: a hat blown off (seconds since; null = on the head). */
  hatOff: number | null;
  /** Children at play (stepPlay): where they are heading, how fast, how long they wait, who is "it". */
  play: { to: [number, number] | null; speed: number; wait: number; it: boolean; moving: boolean };
}

export type Reaction = 'wave' | 'jump' | 'bow' | 'tip' | 'laugh';
export const REACTIONS: Reaction[] = ['wave', 'jump', 'bow', 'tip', 'laugh'];
export const REACT_SECONDS = 2.6;

export function initialState(spec: NpcSpec): NpcState {
  return { x: spec.home[0], z: spec.home[1], heading: spec.seed * 6.28, mode: 'idle', path: [], goal: null, t: 0, stride: spec.seed * 10, next: 2 + spec.seed * 8, reaction: null, hatOff: null, play: { to: null, speed: 0, wait: spec.seed * 2, it: false, moving: false } };
}

/** Puts an NPC straight at its current goal (when the map opens, so people are already about). */
export function settle(spec: NpcSpec, s: NpcState, ctx: NpcContext, world: NpcWorld): void {
  const goal = goalFor(spec, ctx, world);
  s.x = goal.at[0];
  s.z = goal.at[1];
  s.goal = goal;
  s.path = [];
  s.mode = goal.mode;
  s.t = spec.seed * 5;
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

const same = (a: Goal | null, b: Goal) => !!a && a.mode === b.mode && a.at[0] === b.at[0] && a.at[1] === b.at[1];

/**
 * One step of an NPC (mutates `s`): picks its goal from the schedule, walks there along its route,
 * then works, plays, idles or goes indoors; a reaction interrupts everything for REACT_SECONDS.
 */
export function stepNpc(spec: NpcSpec, s: NpcState, ctx: NpcContext, world: NpcWorld, dt: number): void {
  s.t += dt;
  if (s.hatOff !== null) {
    s.hatOff += dt;
    if (s.hatOff > 6) s.hatOff = null;
  } else if (ctx.weather === 'chinook' && spec.hat !== 'none' && s.mode === 'walk' && ((spec.seed * 997 + s.t) % 23) < dt) {
    // A gust takes the hat now and then.
    s.hatOff = 0;
  }
  if (s.reaction) {
    if (s.t >= REACT_SECONDS) {
      s.reaction = null;
      s.t = 0;
      s.mode = 'idle';
    }
    return;
  }
  s.next -= dt;
  let goal = goalFor(spec, ctx, world);
  // Errands: during the day adults now and then walk to the plaza or the market and back.
  if (ctx.phase === 'day' && goal.mode === 'work' && s.next < 0 && spec.community === null) {
    if (s.next < -14) s.next = 25 + spec.seed * 30;
    else goal = { at: spec.id % 2 ? world.market : world.plaza, mode: 'idle' };
  }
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
      s.mode = goal.mode;
      s.t = 0;
      return;
    }
    const dx = target[0] - s.x;
    const dz = target[1] - s.z;
    const d = Math.hypot(dx, dz);
    const speed = spec.speed * walkFactor(ctx.weather);
    if (d < 0.05) {
      s.path.shift();
      if (!s.path.length) {
        s.mode = goal.mode;
        s.t = 0;
      }
      return;
    }
    const step = Math.min(d, speed * dt);
    s.x += (dx / d) * step;
    s.z += (dz / d) * step;
    s.heading = Math.atan2(dx, dz);
    s.stride += step * (spec.age === 'kid' ? 5.5 : 4.2);
  }
}

/** Starts a tap reaction (turns toward the camera's heading `face`). */
export function react(s: NpcState, reaction: Reaction, face: number): void {
  s.reaction = reaction;
  s.t = 0;
  s.mode = 'react';
  s.heading = face;
}

// --- children at play: tag ---------------------------------------------------------------------------

/** How far children roam from their play spot, and their paces. */
export const PLAY_RADIUS = 4.5;
const PLAY_WALK = 0.6;
const PLAY_JOG = 1.3;
const PLAY_RUN = 2.3;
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
