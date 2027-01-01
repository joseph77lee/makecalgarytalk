/**
 * Small scenes between people (requirement.md v2.48 §4a "Time together", docs/npc-life.md §7): a
 * mother calls the children home, children race, two carry one log, the elder tells a story...
 * A scene is a list of stages; in each stage every actor has one cue, and the next stage begins when
 * all are done. While it lasts the scene moves its actors; then they go back to their day. Which
 * scene comes next follows the Calgary day, and one that fits starts near the view after a minute or
 * so. Pure and client-only: nothing here reaches the server.
 */
import { roll, type Load } from './npcLife';
import { COMMON_PLACES, COOP, doorway } from './npcPlaces';
import { DASH, HELD_TURN, walkPath, type Animal } from './lifeSim';
import { deliver, hatLands, HEN_YARD, loseHat, nearestWalkable, route, sendHome, type NpcContext, type NpcSpec, type NpcState, type NpcWorld } from './npcSim';
import type { Vec2 } from './scene';

export type SceneKind = 'call' | 'race' | 'talk' | 'dinner' | 'log' | 'story' | 'tale' | 'chess' | 'hen' | 'shoe' | 'flag' | 'train' | 'wire' | 'hat' | 'snowball';
/** What an actor does in a cue (personPose.ts scenePose). */
export type SceneAct = 'stand' | 'call' | 'wave' | 'beckon' | 'chat' | 'listen' | 'laugh' | 'jump' | 'ready' | 'pant' | 'bend' | 'tell' | 'ponder' | 'move' | 'shoulder' | 'offer' | 'eat' | 'tip' | 'salute' | 'hoof' | 'nail' | 'watch' | 'signal' | 'read' | 'scoop' | 'throw' | 'grab';

export interface Cue {
  /** Goes here first (on foot, or running). */
  to?: Vec2;
  run?: boolean;
  /** By way of this point (straight runs over open ground). */
  via?: Vec2;
  /** Share of the running pace. */
  pace?: number;
  act: SceneAct;
  /** Seconds of it, once there. */
  secs: number;
  /** Looks at another actor (by place in the cast) or at a point. */
  face?: number | Vec2;
  seated?: boolean;
  /** Hands empty, or full, from here on. */
  load?: Load | null;
  /** What was carried stands on the ground beside them. */
  down?: boolean;
  /** Walks behind this actor, holding the other end. */
  behind?: number;
  /** Said aloud as the cue begins (on the way: once there). */
  say?: string;
  /** Called out as they set off. */
  shout?: string;
  /** Goes on until the train stopped this many seconds ago (negative: before it stops). */
  until?: number;
  /** Throws at this actor. */
  aim?: number;
  /** The flag starts down the pole. */
  lowers?: boolean;
  /** Their hat: blown off, picked up by this actor, or back on. */
  hat?: 'off' | 'on' | number;
}
/** What an animal does in a stage (null: waits). */
export interface PetCue {
  to?: Vec2;
  run?: boolean;
  /** Runs after another animal of the scene, or comes along behind an actor. */
  chase?: number;
  behind?: number;
  /** In this actor's arms. */
  held?: number;
  face?: Vec2;
  /** Tosses its head, or flutters. */
  stir?: boolean;
}
/** One cue per actor; null: carries on as they were (but does not go off). */
export type Stage = (Cue | null)[];

export interface Scene {
  kind: SceneKind;
  /** Ids of the people in it. */
  cast: number[];
  stages: Stage[];
  /** Animals in it (places in the herd), and what each does in every stage. */
  pets: number[];
  petStages: (PetCue | null)[][];
  /** Where it happens, when that is not where it begins. */
  spot?: Vec2;
  stage: number;
  /** Per actor: seconds of this cue done, and whether its walk has begun. */
  done: number[];
  started: boolean[];
  /** Where the leader of a pair has walked. */
  trail: Vec2[];
  /** Seconds of this stage (a scene that gets stuck is given up). */
  t: number;
  /** Started where the visitor is looking. */
  near: boolean;
  /** Which of the three lanes it runs in: one scene near the view, one elsewhere, and whoever meets the train. */
  lane: Lane;
}
type Lane = 'near' | 'far' | 'train';

export interface Stagehand {
  scenes: Scene[];
  /** Seconds until the next scene near the view may start, the same for one elsewhere, and how many have started. */
  wait: number;
  far: number;
  count: number;
  last: SceneKind | null;
  /** Children already called in this part of the day. */
  called: Set<number>;
  key: string;
  /** The flag has come down this evening; the last train that was met. */
  lowered: boolean;
  train: number;
  /** Recent greetings between two people, and seconds until the next look round. */
  greeted: Map<string, number>;
  look: number;
  clock: number;
  /** Development only: the one scene wanted next. */
  ask: SceneKind | null;
}
export const newStagehand = (): Stagehand => ({ scenes: [], wait: FIRST, far: FAR / 2, count: 0, last: null, called: new Set(), key: '', lowered: false, train: -1, greeted: new Map(), look: 0, clock: 0, ask: null });

/** The first scene soon after the map opens; then a pause of this long between two (always under 90 s). */
const FIRST = 8;
export const PAUSE: [number, number] = [18, 50];
/** Seconds between two scenes out of view (looking around then finds something going on). */
const FAR = 40;
/** Looks again after this long when nothing fits. */
const RETRY = 3;
/** A scene this far from the middle of the view can be seen. */
export const IN_VIEW = 14;
/** A stage that takes longer than this is given up. */
const STUCK = 75;
const RUN = 2.3;
/** Between two people with one log. */
export const LOG_GAP = 1.55;
/** People this close talk; this close greet each other in passing. */
const TALK_REACH = 7;
const STROLL = 16;
const GREET_REACH = 2.2;
/** Seconds of a greeting, and before the same two greet again. */
export const GREET_SECONDS = 1.3;
const GREET_AGAIN = 90;

interface Stagework {
  specs: readonly NpcSpec[];
  states: readonly NpcState[];
  world: NpcWorld;
  ctx: NpcContext;
  /** The fort's animals (lifeSim.ts). */
  herd?: readonly Animal[];
  /** Railway Era: which train comes next or stands here, and the seconds until it stops (railwayLine.ts trainTimes). */
  train?: { n: number; till: number };
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (s: NpcState): Vec2 => [s.x, s.z];

/** Can this person be drawn into a scene now? Not in the middle of handing over, answering, or on a delivery to someone. */
function free(s: NpcState): boolean {
  return !s.scene && !s.hand && !s.reaction && s.bend <= 0 && !s.awaited && s.mode !== 'indoors' && !(s.load && s.plan[s.step]?.to);
}

/** Who calls whom home: the children of a home, and the grown-up who lives there. */
const CALLER: Partial<Record<string, string>> = { carpenter: 'laundress', farmer: 'teacher', station: 'station_master' };

type Draft = { cast: number[]; stages: Stage[]; pets?: number[]; petStages?: (PetCue | null)[][]; spot?: Vec2 } | null;
type Writer = (w: Stagework, turn: number, hand: Stagehand) => Draft;

/** A parent comes to the corner of the fort and calls; the children stop, run over and go home with them. */
const call: Writer = ({ specs, states, world }, _turn, hand) => {
  for (const [home, job] of Object.entries(CALLER)) {
    const parent = specs.find((p) => p.job === job && p.house === home && p.look && free(states[p.id]) && !states[p.id].load);
    const kids = specs.filter((p) => p.job === 'kids' && p.house === home && p.look && states[p.id].mode === 'play' && free(states[p.id]) && !hand.called.has(p.id));
    if (!parent || !kids.length) continue;
    const spot = nearestWalkable(world, [world.plaza[0] + 5.4, world.plaza[1] - 4.6]);
    const beside = kids.map((_, i) => nearestWalkable(world, [spot[0] - 0.9 + i * 0.3, spot[1] + 0.8 + i * 0.45]));
    const words = ['Supper! Come on home!', 'Time to come in, you two!', 'Home now, it’s getting dark!'];
    const line = words[kids.length > 1 ? 1 : Math.floor(roll(`${home}|words`) * 2) * 2];
    return {
      cast: [parent.id, ...kids.map((k) => k.id)],
      stages: [
        [{ to: spot, act: 'stand', secs: 0.3, face: world.plaza }, ...kids.map(() => null)],
        [{ act: 'call', secs: 3, face: world.plaza, say: line }, ...kids.map((_, i): Cue => ({ act: 'stand', secs: 1.6 + i * 0.4, face: 0 }))],
        [{ act: 'beckon', secs: 2, face: 1 }, ...kids.map((_, i): Cue => (i === 0 ? { act: 'wave', secs: 1.4, face: world.plaza } : { to: beside[i], run: true, act: 'stand', secs: 0.5, face: 0 }))],
        [{ act: 'stand', secs: 1, face: 1 }, ...kids.map((_, i): Cue => ({ to: beside[i], run: true, act: 'stand', secs: 0.6, face: 0 }))],
        [{ to: parent.home, act: 'stand', secs: 0.5 }, ...kids.map((k): Cue => ({ to: k.home, run: true, act: 'wave', secs: 1.5, face: 0 }))],
      ],
    };
  }
  return null;
};

/** A straight run over open ground from the green, or null. */
function course(world: NpcWorld, day: string, turn: number): { from: Vec2; to: Vec2; dir: Vec2 } | null {
  const first = Math.floor(roll(`${day}|course|${turn}`) * 16);
  for (let i = 0; i < 16; i++) {
    const a = ((first + i * 5) % 16) * (Math.PI / 8);
    const dir: Vec2 = [Math.sin(a), Math.cos(a)];
    const from: Vec2 = [world.plaza[0] - dir[0] * 3, world.plaza[1] - dir[1] * 3];
    const to: Vec2 = [world.plaza[0] + dir[0] * 5, world.plaza[1] + dir[1] * 5];
    let open = true;
    // Wide enough for three side by side.
    for (let d = 0; d <= 8 && open; d += 0.4) for (const side of [-0.8, 0, 0.8]) if (!world.walkable(from[0] + dir[0] * d + dir[1] * side, from[1] + dir[1] * d - dir[0] * side)) open = false;
    if (open) return { from, to, dir };
  }
  return null;
}

/** Children line up, race across the green and back to the start; the winner jumps. */
const race: Writer = ({ specs, states, world, ctx }, turn) => {
  const kids = specs.filter((p) => p.job === 'kids' && p.community === null && states[p.id].mode === 'play' && free(states[p.id])).slice(0, 4);
  const c = kids.length > 1 ? course(world, ctx.day, turn) : null;
  if (!c) return null;
  const lane = (p: Vec2, i: number): Vec2 => {
    const side = (i - (kids.length - 1) / 2) * 0.5;
    return [p[0] + c.dir[1] * side, p[1] - c.dir[0] * side];
  };
  const winner = Math.floor(roll(`${ctx.day}|${turn}|winner`) * kids.length);
  return {
    cast: kids.map((k) => k.id),
    stages: [
      kids.map((_, i) => ({ to: lane(c.from, i), run: true, act: 'stand', secs: 0.4, face: lane(c.to, i) })),
      kids.map((_, i) => ({ act: 'ready', secs: 1.8, face: lane(c.to, i), ...(i === 0 ? { say: 'Ready… steady… go!' } : {}) })),
      kids.map((_, i) => ({ via: lane(c.to, i), to: lane(c.from, i), run: true, pace: i === winner ? 1.06 : 0.9 + 0.04 * i, act: i === winner ? 'jump' : 'pant', secs: i === winner ? 2.2 : 1, face: lane(c.to, i), ...(i === winner ? { say: 'I won! Again!' } : {}) })),
      kids.map((_, i) => ({ act: i === winner ? 'laugh' : 'pant', secs: 1.5, face: i === winner ? (i ? 0 : 1) : winner })),
    ],
  };
};

const CHATS = [
  ['How’s that roof of yours?', 'Dry, so far!'],
  ['Long day?', 'They’re all long.'],
  ['Did you hear the coyotes last night?', 'Half the fort did!'],
  ['Smells like stew.', 'It’s always stew.'],
];
/** Nobody meets on the way: someone with time strolls over to a neighbour at their door or their post. */
const dropBy: Writer = ({ specs, states, world, ctx }, turn, hand) => {
  const here = specs.filter((p) => p.age !== 'kid' && p.community === null && free(states[p.id]) && !states[p.id].load && !states[p.id].path.length);
  const idle = here.filter((p) => states[p.id].mode === 'idle' && states[p.id].goal?.act === 'idle');
  const hosts = here.filter((p) => idle.includes(p) || (states[p.id].mode === 'work' && ['stand', 'sweep'].includes(states[p.id].goal?.act ?? '')));
  const pairs = idle.flatMap((a) => hosts.filter((b) => b !== a && dist(states[a.id], states[b.id]) > 1.5 && dist(states[a.id], states[b.id]) < STROLL).map((b) => [a, b] as const));
  if (!pairs.length) return null;
  const [a, b] = pairs[(Math.floor(roll(`${ctx.day}|${turn}|visit`) * pairs.length) + Math.floor(hand.clock / RETRY)) % pairs.length];
  const s = states[b.id];
  // In front of them, where they look.
  const to = nearestWalkable(world, [s.x + Math.sin(s.heading) * 0.95, s.z + Math.cos(s.heading) * 0.95]);
  const words = CHATS[Math.floor(roll(`${ctx.day}|${turn}|chat`) * CHATS.length)];
  return {
    cast: [a.id, b.id],
    stages: [
      [{ to, act: 'stand', secs: 0.2, face: 1 }, null],
      [{ act: 'tip', secs: 1.2, face: 1 }, { act: 'wave', secs: 1.2, face: 0 }],
      [{ act: 'chat', secs: 4, face: 1, say: words[0] }, { act: 'stand', secs: 4, face: 0 }],
      [{ act: 'laugh', secs: 3.2, face: 1 }, { act: 'chat', secs: 3.2, face: 0, say: words[1] }],
      [{ act: 'wave', secs: 1.2, face: 1 }, { act: 'tip', secs: 1.2, face: 0 }],
    ],
  };
};
/** Two who meet stop for a word; full buckets are set down meanwhile. */
const talk: Writer = (w, turn, hand) => {
  const { specs, states, ctx } = w;
  const able = specs.filter((p) => p.age !== 'kid' && free(states[p.id]) && (states[p.id].mode === 'walk' || states[p.id].load === 'water') && states[p.id].load !== 'cart');
  let pair: [number, number] | null = null;
  let best = TALK_REACH;
  for (const a of able)
    for (const b of specs) {
      const o = states[b.id];
      if (b.id === a.id || b.age === 'kid' || b.community !== a.community || !free(o) || o.load === 'cart') continue;
      if (o.mode !== 'walk' && !(o.mode === 'idle' && o.goal?.act === 'idle')) continue;
      // Whoever has buckets is the best company for this.
      const d = dist(states[a.id], o) - (states[a.id].load === 'water' || o.load === 'water' ? 3 : 0);
      if (d < best) {
        best = d;
        pair = [a.id, b.id];
      }
    }
  if (!pair) return dropBy(w, turn, hand);
  const [a, b] = pair.map((i) => states[i]);
  const mid: Vec2 = [(a.x + b.x) / 2, (a.z + b.z) / 2];
  const gap = Math.max(0.01, dist(a, b));
  const stand = (s: NpcState): Vec2 => (gap < 1.1 ? at(s) : [mid[0] + ((s.x - mid[0]) / gap) * 0.95, mid[1] + ((s.z - mid[1]) / gap) * 0.95]);
  const words = CHATS[Math.floor(roll(`${ctx.day}|${turn}|chat`) * CHATS.length)];
  const both = (cue: (i: number) => Cue): Stage => pair!.map((_, i) => ({ face: 1 - i, ...cue(i) }));
  const water = pair.map((i) => states[i].load === 'water');
  const bendFor = (i: number): SceneAct => (water[i] ? 'bend' : 'stand');
  return {
    cast: pair,
    stages: [
      both((i) => ({ to: stand(i ? b : a), act: 'stand', secs: 0.2 })),
      both((i) => ({ act: bendFor(i), secs: water.some(Boolean) ? 0.9 : 0.1 })),
      both((i) => ({ act: 'chat', secs: 4, down: water[i], ...(i === 0 ? { say: words[0] } : {}) })),
      both((i) => ({ act: i ? 'chat' : 'laugh', secs: 3.2, down: water[i], ...(i === 1 ? { say: words[1] } : {}) })),
      both((i) => ({ act: bendFor(i), secs: water.some(Boolean) ? 0.9 : 0.1 })),
      both((i) => ({ act: i ? 'wave' : 'tip', secs: 1.1 })),
    ],
  };
};

/** The cook calls the one still on duty to eat something. */
const dinner: Writer = ({ specs, states, world }) => {
  const cook = specs.find((p) => p.job === 'cook' && p.look && free(states[p.id]) && states[p.id].mode === 'work');
  const guest = specs.find((p) => p.job === 'nwmp' && !p.routine && free(states[p.id]) && states[p.id].mode === 'work');
  if (!cook || !guest || states[guest.id].load) return null;
  const near = nearestWalkable(world, [cook.work[0] + 1, cook.work[1] - 0.5]);
  const post = at(states[guest.id]);
  return {
    cast: [cook.id, guest.id],
    stages: [
      [{ act: 'call', secs: 2.6, face: 1, say: 'Dinner! You too, officer!' }, null],
      [{ act: 'stand', secs: 1, face: 1 }, { act: 'wave', secs: 1.4, face: 0 }],
      [{ act: 'stand', secs: 0.4, face: 1 }, { to: near, act: 'stand', secs: 0.4, face: 0 }],
      [{ act: 'offer', secs: 1.4, face: 1 }, { act: 'offer', secs: 1.4, face: 0 }],
      [{ act: 'chat', secs: 6, face: 1 }, { act: 'eat', secs: 7, face: COMMON_PLACES.fire }],
      [{ act: 'laugh', secs: 1.6, face: 1 }, { act: 'tip', secs: 1.6, face: 0, say: 'Best stew west of Winnipeg.' }],
      [null, { to: post, act: 'stand', secs: 0.1 }],
    ],
  };
};

/** Two at the woodlot carry one long log to the woodpile between them. */
const log: Writer = ({ specs, states, world, ctx }) => {
  if (specs[0]?.era !== 'fort') return null;
  const there = specs.filter((p) => p.community === null && p.age === 'adult' && free(states[p.id]) && !states[p.id].load && Math.hypot(states[p.id].x - COMMON_PLACES.woodlot[0], states[p.id].z - COMMON_PLACES.woodlot[1]) < 9);
  const first = there.find((p) => states[p.id].mode === 'work');
  const second = there.find((p) => p !== first);
  if (!first || !second || ctx.part === 'evening') return null;
  const [x, z] = COMMON_PLACES.woodlot;
  const a = nearestWalkable(world, [x + 1.4, z + 0.6]);
  const b = nearestWalkable(world, [x + 1.4 - LOG_GAP, z + 0.4]);
  const end = nearestWalkable(world, [COMMON_PLACES.woodpile[0] + 0.3, COMMON_PLACES.woodpile[1] - 1]);
  return {
    cast: [first.id, second.id],
    stages: [
      [{ to: a, act: 'beckon', secs: 1.6, face: 1, say: 'Take the other end, would you?' }, { to: b, act: 'stand', secs: 0.4, face: 0 }],
      [{ act: 'bend', secs: 1, face: end }, { act: 'bend', secs: 1, face: 0 }],
      [{ to: end, act: 'shoulder', secs: 0.4, load: 'log' }, { behind: 0, act: 'shoulder', secs: 0.4 }],
      [{ act: 'bend', secs: 1, load: null }, { act: 'bend', secs: 1, face: 0 }],
      [{ act: 'pant', secs: 2, face: 1, say: 'That one’ll burn all evening.' }, { act: 'tip', secs: 2, face: 0 }],
    ],
  };
};

const STORIES = [
  ['…and the whole ferry went round and round like a leaf!', 'You tell it better every time.'],
  ['…so there I was, nose to nose with the biggest moose in the West.', 'Last week it was a bear!'],
  ['…and that’s why nobody lends me a canoe.', 'I would have liked to see that!'],
];
/** Listeners lean in, then everyone laughs (round the fire, staying where they sit or stand). */
const story: Writer = ({ specs, states, ctx }, turn) => {
  const here = specs.filter((p) => {
    const s = states[p.id];
    return p.community === null && free(s) && !s.load && s.mode === 'idle' && s.goal?.face === COMMON_PLACES.fire && s.path.length === 0;
  });
  const teller = here.find((p) => p.job === 'elder') ?? here.find((p) => p.age === 'elder') ?? here.find((p) => p.job === 'trader');
  if (!teller || here.length < 3) return null;
  const cast = [teller, ...here.filter((p) => p !== teller)];
  const words = STORIES[Math.floor(roll(`${ctx.day}|${turn}|story`) * STORIES.length)];
  const all = (cue: (i: number) => Omit<Cue, 'face' | 'seated'>): Stage => cast.map((p, i) => ({ face: i ? 0 : COMMON_PLACES.fire, seated: !!states[p.id].goal?.seated, ...cue(i) }));
  return {
    cast: cast.map((p) => p.id),
    stages: [
      all((i) => ({ act: i ? 'listen' : 'tell', secs: 6.5, ...(i ? {} : { say: 'Did I ever tell you about the river in flood?' }) })),
      all((i) => ({ act: i ? 'listen' : 'tell', secs: 5, ...(i ? {} : { say: words[0] }) })),
      all((i) => ({ act: 'laugh', secs: 2 + (i % 3) * 0.5 })),
      all((i) => ({ act: i === 1 ? 'chat' : 'stand', secs: 2.6, ...(i === 1 ? { say: words[1] } : {}) })),
    ],
  };
};

/** The elder on the bench waves the children over for a short one. */
const tale: Writer = ({ specs, states, world }) => {
  const elder = specs.find((p) => p.job === 'elder' && p.look && free(states[p.id]) && states[p.id].goal?.act === 'sit' && states[p.id].mode === 'idle');
  const kids = specs.filter((p) => p.job === 'kids' && p.community === null && states[p.id].mode === 'play' && free(states[p.id])).slice(0, 4);
  if (!elder || !kids.length) return null;
  const s = states[elder.id];
  const spots = kids.map((_, i): Vec2 => {
    const a = (i - (kids.length - 1) / 2) * 0.6;
    return nearestWalkable(world, [s.x + Math.sin(a) * 1.25, s.z + Math.cos(a) * 1.25]);
  });
  const front: Vec2 = [s.x, s.z + 3];
  const kidsDo = (cue: (i: number) => Cue): Stage => kids.map((_, i) => ({ face: 0, ...cue(i) }));
  return {
    cast: [elder.id, ...kids.map((k) => k.id)],
    stages: [
      [{ act: 'beckon', secs: 2.2, face: front, seated: true, say: 'Come here, I’ll tell you a secret.' }, ...kids.map(() => null)],
      [{ act: 'beckon', secs: 1, face: front, seated: true }, ...kidsDo((i) => ({ to: spots[i], run: true, act: 'stand', secs: 0.3 }))],
      [{ act: 'tell', secs: 7, face: front, seated: true }, ...kidsDo(() => ({ act: 'listen', secs: 7 }))],
      [{ act: 'laugh', secs: 2, face: front, seated: true }, ...kidsDo((i) => ({ act: i % 2 ? 'laugh' : 'jump', secs: 2, ...(i === 0 ? { say: 'No! Really?' } : {}) }))],
    ],
  };
};

/** Seats on both sides of the chess board. */
export const chessSeat = (i: 0 | 1): Vec2 => [COMMON_PLACES.chess[0] + (i ? 0.62 : -0.62), COMMON_PLACES.chess[1]];
/** The doctor and an officer over the chess board. */
const chess: Writer = ({ specs, states }) => {
  const doctor = specs.find((p) => p.job === 'doctor' && p.look && free(states[p.id]) && !states[p.id].load);
  const officer = specs.find((p) => p.routine === 'nwmp_b' && free(states[p.id]) && !states[p.id].load);
  if (!doctor || !officer) return null;
  const sit = (act: SceneAct, secs: number, say?: string): Cue => ({ act, secs, face: COMMON_PLACES.chess, seated: true, ...(say ? { say } : {}) });
  return {
    cast: [doctor.id, officer.id],
    stages: [
      [{ ...sit('stand', 1), to: chessSeat(0) }, { ...sit('stand', 1), to: chessSeat(1) }],
      [sit('move', 1.8), sit('stand', 1.8)],
      [sit('stand', 6), sit('ponder', 6, 'Hmm. Hold on, hold on…')],
      [sit('stand', 1.8), sit('move', 1.8)],
      [sit('ponder', 4.5), sit('stand', 4.5)],
      [sit('move', 1.8, 'Check, my friend.'), sit('stand', 1.8)],
      [sit('laugh', 2.2), sit('ponder', 5)],
      [{ act: 'tip', secs: 1.4, face: 1 }, { act: 'tip', secs: 1.4, face: 0 }],
    ],
  };
};

// --- with the animals ------------------------------------------------------------------------------------

const out = (a: Animal) => !a.inside && !a.scene && !a.held && a.tapped <= 0;
/** A hen gets away to the green; a child chases her round it, the dog joins in, and whoever is nearest picks her up and takes her back. */
const hen: Writer = ({ specs, states, world, ctx, herd }, turn) => {
  const bird = herd?.findIndex((a) => a.kind === 'chicken' && out(a) && a.plan?.act === 'roam') ?? -1;
  if (!herd || bird < 0) return null;
  const kids = specs.filter((p) => p.job === 'kids' && p.community === null && states[p.id].mode === 'play' && free(states[p.id]));
  if (!kids.length) return null;
  const green = world.plaza;
  const catcher = specs
    .filter((p) => p.age !== 'kid' && p.community === null && free(states[p.id]) && !states[p.id].load && dist(states[p.id], { x: green[0], z: green[1] }) < 18 && ['cook', 'farmer', 'teacher', 'laundress', 'doctor', 'trader', 'shopkeeper', 'carpenter', 'blacksmith'].includes(p.job))
    .sort((a, b) => (a.job === 'farmer' ? -9 : 0) + dist(states[a.id], { x: green[0], z: green[1] }) - ((b.job === 'farmer' ? -9 : 0) + dist(states[b.id], { x: green[0], z: green[1] })))[0];
  if (!catcher) return null;
  // Round the green, a third of the way each time.
  const first = roll(`${ctx.day}|${turn}|hen`) * 6.28;
  const spots = [0, 1, 2, 3].map((i): Vec2 => nearestWalkable(world, [green[0] + Math.cos(first + i * 2.2) * 2.6, green[1] + Math.sin(first + i * 2.2) * 2.6]));
  const near = (p: Vec2, d: number): Vec2 => nearestWalkable(world, [p[0] + d, p[1] + 0.3]);
  const dog = herd.findIndex((a) => a.kind === 'dog' && out(a) && Math.hypot(a.x - green[0], a.z - green[1]) < 10);
  const home = nearestWalkable(world, doorway(COOP, 0.9));
  const [kid, friend] = kids;
  const two = friend ? [friend] : [];
  const cheer = (cue: Cue): Stage => two.map(() => cue);
  const pets = dog < 0 ? [bird] : [bird, dog];
  const withDog = (cue: PetCue | null) => (dog < 0 ? [] : [cue]);
  return {
    cast: [kid.id, catcher.id, ...two.map((f) => f.id)],
    spot: green,
    pets,
    stages: [
      [null, null, ...two.map(() => null)],
      [{ act: 'jump', secs: 1.2, face: spots[0], say: 'The hen’s out! Catch her!' }, null, ...cheer({ act: 'laugh', secs: 1.2, face: spots[0] })],
      [{ to: spots[0], run: true, act: 'grab', secs: 0.8, face: spots[1] }, null, ...cheer({ act: 'jump', secs: 1.5, face: spots[1] })],
      [{ to: spots[1], run: true, act: 'grab', secs: 0.8, face: spots[2] }, { to: near(spots[3], 0.9), act: 'stand', secs: 0.1, face: spots[3] }, ...cheer({ act: 'laugh', secs: 1.5, face: spots[2] })],
      [{ to: spots[2], run: true, act: 'pant', secs: 1, face: spots[3] }, { act: 'grab', secs: 0.9, face: spots[3] }, ...cheer({ act: 'jump', secs: 1, face: spots[3] })],
      [{ act: 'laugh', secs: 2, face: 1 }, { act: 'stand', secs: 2, face: 0, load: 'hen', say: 'Got you. Home you go.' }, ...cheer({ act: 'laugh', secs: 2, face: 1 })],
      [null, { to: home, act: 'bend', secs: 0.9 }, ...two.map(() => null)],
      [null, { act: 'stand', secs: 0.6, load: null, face: HEN_YARD }, ...two.map(() => null)],
    ],
    petStages: [
      [{ to: spots[0], run: true }, ...withDog(null)],
      [{ stir: true, face: spots[1] }, ...withDog(null)],
      [{ to: spots[1], run: true, stir: true }, ...withDog({ chase: 0 })],
      [{ to: spots[2], run: true, stir: true }, ...withDog({ chase: 0 })],
      [{ to: spots[3], run: true }, ...withDog({ chase: 0 })],
      [{ held: 1 }, ...withDog(null)],
      [{ held: 1 }, ...withDog(null)],
      [{ to: home }, ...withDog(null)],
    ],
  };
};

/** The mail rider (or an officer) brings a horse round to the smithy and holds it while the smith sees to a hoof. */
const shoe: Writer = ({ specs, states, world, herd }, turn) => {
  const smith = specs.find((p) => p.job === 'blacksmith' && p.look && free(states[p.id]) && states[p.id].mode === 'work' && !states[p.id].load);
  const holder = ['mail_rider', 'nwmp_b'].map((k) => specs.find((p) => (p.routine ?? p.job) === k && p.look && free(states[p.id]) && !states[p.id].load)).find(Boolean);
  const grazing = herd?.flatMap((a, i) => (a.kind === 'horse' && out(a) && a.plan?.act === 'roam' ? [i] : [])) ?? [];
  if (!herd || !smith || !holder || !grazing.length) return null;
  const mine = grazing[turn % grazing.length];
  const at = herd[mine];
  const [wx, wz] = smith.work;
  const stand = nearestWalkable(world, [wx - 0.5, wz + 1.5]);
  const head = nearestWalkable(world, [stand[0] - 1.35, stand[1]]);
  const hind = nearestWalkable(world, [stand[0] + 0.5, stand[1] - 0.62]);
  const beside = nearestWalkable(world, [at.x + 0.9, at.z + 0.3]);
  return {
    cast: [holder.id, smith.id],
    spot: stand,
    pets: [mine],
    stages: [
      [{ to: beside, act: 'stand', secs: 1, face: [at.x, at.z] }, null],
      [{ to: head, pace: 0.72, act: 'stand', secs: 0.5, face: stand }, null],
      [{ act: 'stand', secs: 0.5, face: stand }, { to: hind, act: 'stand', secs: 0.4, face: stand, say: 'Let’s see that shoe.' }],
      [{ act: 'stand', secs: 3.5, face: stand }, { act: 'hoof', secs: 3.5, face: [stand[0] + 0.5, stand[1]] }],
      [{ act: 'stand', secs: 5, face: stand, say: 'Easy, girl. Easy.' }, { act: 'nail', secs: 5, face: [stand[0] + 0.5, stand[1]] }],
      [{ act: 'tip', secs: 1.8, face: 1 }, { act: 'stand', secs: 1.8, face: 0, say: 'There. Good for another hundred miles.' }],
      [{ to: beside, pace: 0.72, act: 'stand', secs: 0.5 }, null],
    ],
    petStages: [[null], [{ behind: 0 }], [{ to: stand, face: head }], [{ face: head }], [{ face: head, stir: true }], [{ face: head }], [{ behind: 0 }]],
  };
};

/** The fort's flagpole (upgradedLandmarks.tsx). */
const POLE: Vec2 = [0.55, 1.35];
/** The flag comes down for the night; whoever is near the gate stops and looks up. */
const flag: Writer = ({ specs, states, world }, _turn, hand) => {
  if (hand.lowered) return null;
  const guard = specs.filter((p) => p.job === 'nwmp' && p.community === null && free(states[p.id]) && !states[p.id].load && dist(states[p.id], { x: world.gate[0], z: world.gate[1] }) < 5);
  if (!guard.length) return null;
  const near = specs
    .filter((p) => p.job !== 'nwmp' && p.community === null && free(states[p.id]) && states[p.id].load === null && states[p.id].goal?.act !== 'sit' && dist(states[p.id], { x: world.gate[0], z: world.gate[1] }) < 11)
    .sort((a, b) => dist(states[a.id], { x: world.gate[0], z: world.gate[1] }) - dist(states[b.id], { x: world.gate[0], z: world.gate[1] }))
    .slice(0, 6);
  const all = (own: (i: number) => Cue, others: Cue | null): Stage => [...guard.map((_, i) => own(i)), ...near.map(() => others)];
  return {
    cast: [...guard, ...near].map((p) => p.id),
    stages: [
      all((i) => ({ act: 'stand', secs: 1.4, face: POLE, ...(i ? {} : { say: 'Flag’s coming down!' }) }), null),
      all((i) => ({ act: 'salute', secs: 7, face: POLE, lowers: i === 0 }), { act: 'stand', secs: 6.5, face: POLE }),
      all((i) => ({ act: 'stand', secs: 1.5, face: world.plaza, ...(i ? {} : { say: 'That’s the day done. Good evening, all.' }) }), null),
    ],
  };
};

// --- with the railway -------------------------------------------------------------------------------------

/** People start for the platform this long before the train stops. */
const WHISTLE = 15;
/** The staff meet every train; of the others at most three come to look, a different few each time. */
const train: Writer = ({ specs, states, world, ctx, train: due }) => {
  const r = world.railway;
  if (!r || !due || due.till > WHISTLE || due.till < 5) return null;
  const staff = (['station_master', 'porter'] as const).flatMap((job) => specs.filter((p) => p.job === job && free(states[p.id]) && !states[p.id].load));
  if (!staff.length) return null;
  const along: Vec2 = [r.platformB[0] - r.platform[0], r.platformB[1] - r.platform[1]];
  const len = Math.hypot(...along);
  const [ax, az] = [along[0] / len, along[1] / len];
  const mid: Vec2 = [(r.platform[0] + r.platformB[0]) / 2, (r.platform[1] + r.platformB[1]) / 2];
  const line: Vec2 = [mid[0] + r.toTrack[0] * 4, mid[1] + r.toTrack[1] * 4];
  const look = (p: Vec2): Vec2 => [p[0] + (line[0] - mid[0]), p[1] + (line[1] - mid[1])];
  const spot = (k: number): Vec2 => nearestWalkable(world, [mid[0] + ax * k, mid[1] + az * k]);
  const evening = ctx.part === 'evening';
  const others = evening
    ? []
    : specs
        .filter((p) => !staff.includes(p) && p.community === null && free(states[p.id]) && !states[p.id].load && ['idle', 'play', 'walk'].includes(states[p.id].mode) && states[p.id].goal?.act !== 'sit' && dist(states[p.id], { x: mid[0], z: mid[1] }) < (p.age === 'kid' ? 26 : p.speed * 11))
        .sort((a, b) => roll(`${ctx.day}|${due.n}|${a.id}|platform`) - roll(`${ctx.day}|${due.n}|${b.id}|platform`))
        .slice(0, 3);
  // At the platform's ends, clear of the staff.
  const places = others.map((_, i) => spot([-3.5, 3.4, -4.2][i]));
  const talker = others.findIndex((p) => p.age === 'kid');
  const posts = staff.map((p) => (p.job === 'porter' ? spot(1.6) : spot(-1.2)));
  const cart = spot(0.5);
  const all = (own: (p: NpcSpec, i: number) => Cue | null, their: (p: NpcSpec, i: number) => Cue | null): Stage => [...staff.map(own), ...others.map(their)];
  return {
    cast: [...staff, ...others].map((p) => p.id),
    spot: mid,
    stages: [
      all(
        (p, i) => ({ to: posts[i], run: dist(states[p.id], { x: posts[i][0], z: posts[i][1] }) > 7, act: p.job === 'porter' ? 'stand' : 'watch', secs: 0.5, until: 0, face: look(posts[i]), ...(p.job === 'station_master' ? { say: 'Stand back, please. Here she comes!' } : {}) }),
        (p, i) => ({ to: places[i], run: p.age === 'kid', act: p.age === 'kid' ? 'jump' : 'stand', secs: 0.5, until: 0, face: look(places[i]), ...(i === talker ? { shout: 'Did you hear the whistle? Come on!' } : {}) }),
      ),
      all((p, i) => ({ act: p.job === 'porter' ? 'bend' : 'watch', secs: 1, face: look(posts[i]) }), (_, i) => ({ act: 'wave', secs: 2.5, face: look(places[i]) })),
      // The porter takes a trunk off; the others wait for her to go.
      all((p, i) => (p.job === 'porter' ? { to: cart, act: 'stand', secs: 1, load: 'crate', face: look(cart) } : { act: 'watch', secs: 1, until: 11, face: look(posts[i]) }), (p, i) => ({ act: p.age === 'kid' ? 'jump' : 'stand', secs: 2, until: 11.5, face: look(places[i]) })),
      all((p, i) => (p.job === 'porter' ? null : { act: 'signal', secs: 1, until: 17, face: look(posts[i]), say: 'All clear. Away she goes!' }), (_, i) => ({ act: 'wave', secs: 1, until: 16, face: look(places[i]) })),
    ],
  };
};

const NEWS = ['My sister’s on the next train!', 'It’s a boy! I’m an uncle!', 'The new stove’s on its way at last!', 'They’ve found my hat. In Regina!'];
/** A message comes down the wire: the operator runs to find whose it is. */
const wire: Writer = ({ specs, states, world, ctx }, turn) => {
  const op = specs.find((p) => p.job === 'telegraph_operator' && free(states[p.id]) && !states[p.id].load && states[p.id].goal?.act === 'tap' && states[p.id].mode === 'work');
  if (!op) return null;
  const able = specs.filter((p) => p.id !== op.id && p.age !== 'kid' && p.community === null && free(states[p.id]) && !states[p.id].load && ['work', 'idle'].includes(states[p.id].mode) && !states[p.id].path.length && states[p.id].goal?.act !== 'sit' && dist(states[p.id], states[op.id]) > 3 && dist(states[p.id], states[op.id]) < 22);
  if (!able.length) return null;
  const who = able[Math.floor(roll(`${ctx.day}|${turn}|wire`) * able.length)];
  const s = states[who.id];
  const to = nearestWalkable(world, [s.x + Math.sin(s.heading) * 0.95, s.z + Math.cos(s.heading) * 0.95]);
  return {
    cast: [op.id, who.id],
    spot: at(s),
    stages: [
      [{ act: 'read', secs: 2, load: 'letter', say: 'A message! I’d better run.' }, null],
      [{ to, run: true, act: 'pant', secs: 1.4, face: 1, say: 'Message for you! It’s just come down the wire.' }, null],
      [{ act: 'offer', secs: 1.3, face: 1 }, { act: 'offer', secs: 1.3, face: 0 }],
      [{ act: 'pant', secs: 3.2, face: 1, load: null }, { act: 'read', secs: 3.2, face: 0, load: 'letter' }],
      [{ act: 'laugh', secs: 2.6, face: 1 }, { act: 'jump', secs: 2.6, face: 0, load: null, say: NEWS[Math.floor(roll(`${ctx.day}|${turn}|news`) * NEWS.length)] }],
      [{ act: 'tip', secs: 1.3, face: 1 }, { act: 'wave', secs: 1.3, face: 0 }],
    ],
  };
};

// --- with the weather -------------------------------------------------------------------------------------

/** The chinook takes a hat; a child runs after it and brings it back. */
const hat: Writer = ({ specs, states, world, ctx }) => {
  if (ctx.weather !== 'chinook') return null;
  const kids = specs.filter((p) => p.job === 'kids' && p.community === null && states[p.id].mode === 'play' && free(states[p.id]));
  const owners = specs.filter((p) => p.age !== 'kid' && p.community === null && (p.hat === 'campaign' || p.hat === 'brim') && p.hatted !== false && free(states[p.id]) && !states[p.id].load && states[p.id].hatOff === null && states[p.id].goal?.act !== 'sit');
  for (const o of owners) {
    const s = states[o.id];
    const spot = hatLands(s, HAT_SIZE * o.scale);
    if (!world.walkable(...spot)) continue;
    const kid = kids.filter((k) => dist(states[k.id], { x: spot[0], z: spot[1] }) < 14).sort((a, b) => dist(states[a.id], s) - dist(states[b.id], s))[0];
    if (!kid) continue;
    const back = nearestWalkable(world, [s.x + Math.sin(s.heading) * 0.85, s.z + Math.cos(s.heading) * 0.85]);
    return {
      cast: [o.id, kid.id],
      stages: [
        [{ act: 'beckon', secs: 1.6, hat: 'off', face: 1, say: 'My hat! Catch it!' }, null],
        [{ act: 'stand', secs: 1, face: spot }, { to: spot, run: true, act: 'bend', secs: 0.9 }],
        [{ act: 'stand', secs: 0.5, face: 1, hat: 1 }, { to: back, run: true, act: 'offer', secs: 1, face: 0, say: 'Here! It nearly got to the river!' }],
        [{ act: 'tip', secs: 1.8, face: 1, hat: 'on', say: 'Much obliged. I’ll hold on to it.' }, { act: 'laugh', secs: 1.8, face: 0 }],
      ],
    };
  }
  return null;
};
/** How large people are drawn (personProps.ts PERSON_SCALE). */
const HAT_SIZE = 1.45;

/** Snowballs across the green. */
const snowball: Writer = ({ specs, states, world, ctx }, turn) => {
  if (ctx.season !== 'winter' || ctx.weather === 'chinook') return null;
  const kids = specs.filter((p) => p.job === 'kids' && p.community === null && states[p.id].mode === 'play' && free(states[p.id])).slice(0, 4);
  const c = kids.length > 1 ? course(world, ctx.day, turn) : null;
  if (!c) return null;
  // Two sides, facing each other.
  const place = (i: number): Vec2 => {
    const side = (Math.floor(i / 2) - 0.25) * 1.1;
    const p = i % 2 ? 3.1 : 0;
    return nearestWalkable(world, [world.plaza[0] + c.dir[0] * p + c.dir[1] * side, world.plaza[1] + c.dir[1] * p - c.dir[0] * side]);
  };
  const foe = (i: number) => (i % 2 ? i - 1 : Math.min(i + 1, kids.length - 1) === i ? 1 : i + 1);
  const all = (cue: (i: number) => Cue): Stage => kids.map((_, i) => ({ face: foe(i), ...cue(i) }));
  const volley = (k: number): Stage[] => [
    all((i) => (i % 2 === k ? { act: 'scoop', secs: 1 } : { act: 'jump', secs: 1 })),
    all((i) => (i % 2 === k ? { act: 'throw', secs: 1.1, aim: foe(i) } : { act: 'stand', secs: 1.1 })),
  ];
  return {
    cast: kids.map((k) => k.id),
    stages: [
      all((i) => ({ to: place(i), run: true, act: 'stand', secs: 0.3, ...(i ? {} : { shout: 'Snowball fight!' }) })),
      ...volley(0),
      ...volley(1),
      ...volley(0),
      all((i) => ({ act: i % 2 ? 'pant' : 'laugh', secs: 2, ...(i === 1 ? { say: 'All right, all right! You win!' } : {}) })),
    ],
  };
};

const WRITERS: Record<SceneKind, Writer> = { call, race, talk, dinner, log, story, tale, chess, hen, shoe, flag, train, wire, hat, snowball };
export const SCENE_KINDS = Object.keys(WRITERS) as SceneKind[];
/** When each can happen. */
const WHEN: Record<SceneKind, readonly NpcContext['part'][]> = {
  call: ['dusk'],
  race: ['morning', 'afternoon', 'dusk'],
  talk: ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening'],
  dinner: ['midday'],
  log: ['morning'],
  story: ['midday', 'dusk', 'evening'],
  tale: ['morning', 'afternoon'],
  chess: ['dusk', 'evening'],
  hen: ['morning', 'afternoon'],
  shoe: ['morning', 'afternoon'],
  flag: ['dusk'],
  train: ['dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening'],
  wire: ['morning', 'afternoon', 'dusk'],
  hat: ['morning', 'afternoon', 'dusk'],
  snowball: ['morning', 'afternoon', 'dusk'],
};
/** In rain people only stop for a word under their umbrellas; the flag, the train and the wire do not wait for the sun. */
const WET: readonly SceneKind[] = ['call', 'talk', 'flag', 'train', 'wire'];

// --- running ---------------------------------------------------------------------------------------------

/** Back to what they were doing before, or on the way there. */
function resume(s: NpcState): void {
  if (s.scene !== 'on') return;
  s.cue = null;
  s.down = false;
  s.path = [];
  s.t = 0;
  const g = s.goal;
  if (g && Math.hypot(g.at[0] - s.x, g.at[1] - s.z) < 0.06) {
    // Never left their place: on with it.
    s.mode = g.mode;
    if (g.face) s.heading = Math.atan2(g.face[0] - s.x, g.face[1] - s.z);
  } else {
    // The next step of their day works out the way.
    s.goal = null;
    s.mode = 'idle';
  }
}
function release(scene: Scene, w: Stagework): void {
  scene.cast.forEach((id) => {
    const s = w.states[id];
    resume(s);
    s.scene = null;
    if (s.load === 'log') s.load = null;
    // Called in: home for the rest of this part of the day.
    if (scene.kind === 'call' && w.specs[id].age === 'kid') sendHome(w.specs[id], s, w.world);
    if (s.load === 'hen' || s.load === 'letter') s.load = null;
    // The trunk goes on to the store.
    if (s.load === 'crate' && scene.kind === 'train') deliver(w.specs[id], s, w.world);
    if (s.hatOff !== null && scene.kind === 'hat') Object.assign(s, { hatOff: null, hatWith: null });
  });
  // The animals go back to their own day.
  for (const i of scene.pets) Object.assign(w.herd![i], { scene: false, held: null, path: [], key: null, running: false, wait: 0.5 });
}

const take = (id: number, w: Stagework, cue: Cue | null, aim?: Vec2) => {
  const s = w.states[id];
  if (!cue) {
    resume(s);
    s.scene = 'hold';
    return;
  }
  s.scene = 'on';
  s.cue = { act: cue.act, seated: !!cue.seated, ...(aim ? { aim } : {}) };
  s.down = !!cue.down;
  if (cue.load !== undefined) s.load = cue.load;
};

/** An animal in a scene: runs where it is told, after another, along behind someone, or is carried. Returns whether it is there. */
function playPet(scene: Scene, i: number, cue: PetCue | null, w: Stagework, dt: number): boolean {
  const a = w.herd![scene.pets[i]];
  a.held = cue?.held === undefined ? null : scene.cast[cue.held];
  if (!cue) return true;
  if (cue.stir && scene.t <= dt) Object.assign(a, a.kind === 'chicken' ? { flap: 1.1 } : { tapped: 1.2 });
  if (a.held !== null) {
    const s = w.states[a.held];
    Object.assign(a, { x: s.x, z: s.z, heading: s.heading + HELD_TURN, path: [] });
    return true;
  }
  const after = cue.chase !== undefined ? w.herd![scene.pets[cue.chase]] : cue.behind !== undefined ? w.states[scene.cast[cue.behind]] : null;
  if (after) {
    // A few steps behind, by way of where they walked.
    const gap = cue.behind !== undefined ? 1.35 : 0.9;
    const last = a.path[a.path.length - 1];
    if (!last || Math.hypot(last[0] - after.x, last[1] - after.z) > 0.25) a.path.push([after.x, after.z]);
    const far = Math.hypot(after.x - a.x, after.z - a.z);
    if (far > gap) walkPath(a, Math.min(DASH[a.kind] * (cue.behind !== undefined ? 0.6 : 1), Math.max(0.3, (far - gap) * 2.5)), dt);
    return true;
  }
  if (cue.to) {
    if (scene.t <= dt) a.path = route(w.world, [a.x, a.z], cue.to);
    if (!walkPath(a, cue.run ? DASH[a.kind] : 0.6, dt)) return false;
  }
  if (cue.face) {
    const want = Math.atan2(cue.face[0] - a.x, cue.face[1] - a.z);
    a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, dt * 6);
  }
  return true;
}

/** Where the one behind walks: this far back along the leader's track. */
function backAlong(trail: Vec2[], from: Vec2, length: number): Vec2 {
  let left = length;
  let p = from;
  for (let i = trail.length - 1; i >= 0; i--) {
    const d = Math.hypot(trail[i][0] - p[0], trail[i][1] - p[1]);
    if (d >= left) return [p[0] + ((trail[i][0] - p[0]) / d) * left, p[1] + ((trail[i][1] - p[1]) / d) * left];
    left -= d;
    p = trail[i];
  }
  return p;
}

/** Moves one actor; returns whether their cue is over. */
function play(scene: Scene, i: number, cue: Cue, w: Stagework, hand: Stagehand, dt: number, say: (id: number, text: string) => void): boolean {
  const id = scene.cast[i];
  const s = w.states[id];
  // Someone who answers a tap makes the others wait a moment.
  if (s.reaction) return false;
  const spec = w.specs[id];
  if (!scene.started[i]) {
    scene.started[i] = true;
    take(id, w, cue, cue.aim === undefined ? undefined : at(w.states[scene.cast[cue.aim]]));
    if (cue.lowers) hand.lowered = true;
    if (cue.hat === 'off') loseHat(s);
    else if (cue.hat === 'on') Object.assign(s, { hatOff: null, hatWith: null });
    else if (cue.hat !== undefined) s.hatWith = scene.cast[cue.hat];
    if (cue.shout) say(id, cue.shout);
    s.path = !cue.to ? [] : cue.via ? [cue.via, cue.to] : route(w.world, at(s), cue.to);
    s.mode = s.path.length ? 'walk' : 'scene';
    s.t = 0;
    if (!cue.to && cue.say) say(id, cue.say);
  }
  if (cue.behind !== undefined) {
    const lead = w.states[scene.cast[cue.behind]];
    const p = backAlong(scene.trail, at(lead), LOG_GAP);
    const gone = Math.hypot(p[0] - s.x, p[1] - s.z);
    s.mode = gone > 0.001 && lead.mode === 'walk' ? 'walk' : 'scene';
    // Falls in behind within a step or two rather than in one jump.
    const k = gone > 0 ? Math.min(1, (spec.speed * 1.8 * dt) / gone) : 0;
    s.x += (p[0] - s.x) * k;
    s.z += (p[1] - s.z) * k;
    s.stride += gone * k * 4.2;
    s.heading = Math.atan2(lead.x - s.x, lead.z - s.z);
    // The log lies between them.
    lead.heading = s.heading;
    return lead.mode !== 'walk';
  }
  if (s.path.length) {
    s.mode = 'walk';
    const pace = cue.run ? (spec.age === 'kid' ? RUN * (cue.pace ?? 0.94 + 0.12 * roll(`${id}|pace`)) : spec.speed * 1.6) : Math.min(spec.speed, 1) * (cue.pace ?? 1);
    let left = pace * (s.load === 'log' ? 0.75 : 1) * dt;
    while (left > 0 && s.path.length) {
      const [tx, tz] = s.path[0];
      const d = Math.hypot(tx - s.x, tz - s.z);
      const step = Math.min(d, left);
      if (d > 1e-4) {
        s.heading = Math.atan2(tx - s.x, tz - s.z);
        s.x += ((tx - s.x) / d) * step;
        s.z += ((tz - s.z) / d) * step;
      }
      s.stride += step * (spec.age === 'kid' ? 5.5 : 4.2);
      left -= step;
      if (d - step < 0.02) s.path.shift();
      else break;
    }
    if (scene.stages[scene.stage].some((c) => c?.behind === i)) scene.trail.push(at(s));
    if (s.path.length) return false;
    s.mode = 'scene';
    s.t = 0;
    if (cue.say) say(id, cue.say);
  }
  s.mode = 'scene';
  const f = typeof cue.face === 'number' ? at(w.states[scene.cast[cue.face]]) : cue.face;
  if (f && Math.hypot(f[0] - s.x, f[1] - s.z) > 0.05) {
    // Turns round rather than snapping.
    const want = Math.atan2(f[0] - s.x, f[1] - s.z);
    const turn = Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading));
    s.heading += turn * Math.min(1, dt * 9);
  }
  scene.done[i] += dt;
  return scene.done[i] >= cue.secs && (cue.until === undefined || !w.train || w.train.n !== hand.train || w.train.till <= -cue.until);
}

function begin(kind: SceneKind, draft: NonNullable<Draft>, w: Stagework, hand: Stagehand, lane: Lane, near = lane === 'near'): void {
  const scene: Scene = { kind, near, lane, pets: [], petStages: [], ...draft, stage: 0, done: [], started: [], trail: [], t: 0 };
  hand.scenes.push(scene);
  for (const i of scene.pets) Object.assign(w.herd![i], { scene: true, path: [], running: false, lying: 0 });
  if (lane !== 'train') {
    hand.last = kind;
    hand.count++;
  }
  enter(scene, w);
  if (kind === 'call') scene.cast.slice(1).forEach((id) => hand.called.add(id));
}
function enter(scene: Scene, w: Stagework): void {
  scene.t = 0;
  scene.done = scene.cast.map(() => 0);
  scene.started = scene.cast.map(() => false);
  // The one in front starts out from where the one behind stands.
  scene.stages[scene.stage].forEach((cue, i) => {
    if (cue?.behind !== undefined) scene.trail = [at(w.states[scene.cast[i]]), at(w.states[scene.cast[cue.behind]])];
    if (!cue) take(scene.cast[i], w, null);
  });
}

/** Is this scene where the visitor can see it? */
function seen(draft: NonNullable<Draft>, w: Stagework, view: Vec2): boolean {
  if (draft.spot) return Math.hypot(draft.spot[0] - view[0], draft.spot[1] - view[1]) < IN_VIEW;
  // Where it begins: where the actors are now, or go first.
  const spots: Vec2[] = draft.cast.map((id, i) => draft.stages[0][i]?.to ?? at(w.states[id]));
  return spots.every((p) => Math.hypot(p[0] - view[0], p[1] - view[1]) < IN_VIEW);
}

/** Picks the next scene near the view, or elsewhere: in the day's order, and not the same one twice running. */
function next(w: Stagework, hand: Stagehand, view: Vec2, near: boolean): { kind: SceneKind; draft: NonNullable<Draft> } | null {
  const { ctx } = w;
  const wet = ctx.weather === 'rain';
  const order = SCENE_KINDS.filter((k) => k !== 'train' && (!hand.ask || k === hand.ask) && WHEN[k].includes(ctx.part) && (!wet || WET.includes(k))).sort((a, b) => roll(`${ctx.day}|${hand.count}|${a}`) - roll(`${ctx.day}|${hand.count}|${b}`));
  // At dusk the flag comes down and the children are called in before anything else; a scene just seen comes last.
  const rank = (k: SceneKind) => (k === 'flag' ? -2 : k === 'call' ? -1 : k === hand.last ? 1 : 0);
  order.sort((a, b) => rank(a) - rank(b));
  for (const kind of order) {
    const draft = WRITERS[kind](w, hand.count, hand);
    if (draft && seen(draft, w, view) === near) return { kind, draft };
  }
  return null;
}

/** People who pass each other on the way greet, without stopping. */
function greet(w: Stagework, hand: Stagehand): void {
  const { specs, states } = w;
  for (let i = 0; i < states.length; i++) {
    const a = states[i];
    if (a.mode !== 'walk' || a.scene || a.greet > 0 || specs[i].age === 'kid') continue;
    for (let j = 0; j < states.length; j++) {
      const b = states[j];
      if (j === i || b.scene || b.hand || b.greet > 0 || specs[j].community !== specs[i].community || (b.mode !== 'walk' && b.mode !== 'idle')) continue;
      const d = dist(a, b);
      // Only someone ahead, whom they can see.
      if (d > GREET_REACH || d < 0.3 || Math.sin(a.heading) * (b.x - a.x) + Math.cos(a.heading) * (b.z - a.z) < 0) continue;
      const key = i < j ? `${i}|${j}` : `${j}|${i}`;
      if (hand.clock - (hand.greeted.get(key) ?? -Infinity) < GREET_AGAIN) continue;
      hand.greeted.set(key, hand.clock);
      a.greet = GREET_SECONDS;
      if (b.mode === 'walk') b.greet = GREET_SECONDS;
      break;
    }
  }
}

/**
 * One step of every scene (after stepNpc and stepHands): moves the actors, starts the next scene when
 * it is time and gives everyone back to their day at the end, in a storm, or when something is stuck.
 */
export function stepScenes(hand: Stagehand, w: Stagework, view: Vec2, dt: number, say: (id: number, text: string) => void = () => {}): void {
  const { ctx, states } = w;
  hand.clock += dt;
  const key = `${ctx.day}|${ctx.part}`;
  if (hand.key !== key) {
    // A new part of the day brings its own scene soon (the cook calls, the children are called in).
    if (hand.key) hand.wait = hand.far = Math.min(hand.wait, 5);
    hand.key = key;
    hand.called.clear();
    hand.lowered = false;
  }
  for (const s of states) if (s.greet > 0) s.greet -= dt;
  hand.look -= dt;
  if (hand.look <= 0) {
    hand.look = 0.25;
    greet(w, hand);
  }
  for (const scene of [...hand.scenes]) {
    scene.t += dt;
    const stage = scene.stages[scene.stage];
    let over = ctx.weather === 'storm' || scene.t > STUCK;
    if (!over) {
      let ready = true;
      scene.pets.forEach((_, i) => !playPet(scene, i, scene.petStages[scene.stage][i], w, dt) && (ready = false));
      // The leader of a pair first, then whoever follows.
      stage.forEach((cue, i) => cue && cue.behind === undefined && !play(scene, i, cue, w, hand, dt, say) && (ready = false));
      stage.forEach((cue, i) => cue && cue.behind !== undefined && !play(scene, i, cue, w, hand, dt, say) && (ready = false));
      if (!ready) continue;
      scene.stage++;
      over = scene.stage >= scene.stages.length;
      if (!over) enter(scene, w);
    }
    if (over) {
      release(scene, w);
      hand.scenes.splice(hand.scenes.indexOf(scene), 1);
      if (scene.lane === 'train') continue;
      const pause = PAUSE[0] + roll(`${ctx.day}|${hand.count}|pause`) * (PAUSE[1] - PAUSE[0]);
      // Children still out at dusk are called in one home after the other.
      const wait = ctx.part === 'dusk' ? Math.min(pause, 15) : pause;
      if (scene.lane === 'near') hand.wait = wait;
      else hand.far = Math.min(wait, FAR);
    }
  }
  if (ctx.weather === 'storm') return;
  // The timetable does not wait for the other scenes.
  if (w.train && w.train.n !== hand.train && WHEN.train.includes(ctx.part) && !hand.scenes.some((x) => x.lane === 'train')) {
    const draft = train(w, hand.count, hand);
    if (draft) {
      hand.train = w.train.n;
      begin('train', draft, w, hand, 'train', seen(draft, w, view));
    }
  }
  for (const near of [true, false]) {
    if (hand.scenes.some((x) => x.lane === (near ? 'near' : 'far'))) continue;
    const k = near ? 'wait' : 'far';
    hand[k] -= dt;
    if (hand[k] > 0) continue;
    const found = next(w, hand, view, near);
    hand[k] = RETRY;
    if (found) begin(found.kind, found.draft, w, hand, near ? 'near' : 'far');
  }
}

/** The scene someone is in (null: none). */
export const sceneOf = (hand: Stagehand, id: number): SceneKind | null => hand.scenes.find((s) => s.cast.includes(id))?.kind ?? null;
