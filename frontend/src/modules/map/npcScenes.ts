/**
 * Small scenes between people (requirement.md v2.48 §4a "Time together", docs/npc-life.md §7): a
 * mother calls the children home, children race, two carry one log, the elder tells a story...
 * A scene is a list of stages; in each stage every actor has one cue, and the next stage begins when
 * all are done. While it lasts the scene moves its actors; then they go back to their day. Which
 * scene comes next follows the Calgary day, and one that fits starts near the view after a minute or
 * so. Pure and client-only: nothing here reaches the server.
 */
import { roll, type Load } from './npcLife';
import { COMMON_PLACES } from './npcPlaces';
import { nearestWalkable, route, sendHome, type NpcContext, type NpcSpec, type NpcState, type NpcWorld } from './npcSim';
import type { Vec2 } from './scene';

export type SceneKind = 'call' | 'race' | 'talk' | 'dinner' | 'log' | 'story' | 'tale' | 'chess';
/** What an actor does in a cue (personPose.ts scenePose). */
export type SceneAct = 'stand' | 'call' | 'wave' | 'beckon' | 'chat' | 'listen' | 'laugh' | 'jump' | 'ready' | 'pant' | 'bend' | 'tell' | 'ponder' | 'move' | 'shoulder' | 'offer' | 'eat' | 'tip';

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
  /** Said aloud as the cue begins. */
  say?: string;
}
/** One cue per actor; null: carries on as they were (but does not go off). */
export type Stage = (Cue | null)[];

export interface Scene {
  kind: SceneKind;
  /** Ids of the people in it. */
  cast: number[];
  stages: Stage[];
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
}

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
  /** Recent greetings between two people, and seconds until the next look round. */
  greeted: Map<string, number>;
  look: number;
  clock: number;
  /** Development only: the one scene wanted next. */
  ask: SceneKind | null;
}
export const newStagehand = (): Stagehand => ({ scenes: [], wait: FIRST, far: FAR / 2, count: 0, last: null, called: new Set(), key: '', greeted: new Map(), look: 0, clock: 0, ask: null });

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
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (s: NpcState): Vec2 => [s.x, s.z];

/** Can this person be drawn into a scene now? Not in the middle of handing over, answering, or on a delivery to someone. */
function free(s: NpcState): boolean {
  return !s.scene && !s.hand && !s.reaction && s.bend <= 0 && !s.awaited && s.mode !== 'indoors' && !(s.load && s.plan[s.step]?.to);
}

/** Who calls whom home: the children of a home, and the grown-up who lives there. */
const CALLER: Partial<Record<string, string>> = { carpenter: 'laundress', farmer: 'teacher', station: 'station_master' };

type Draft = { cast: number[]; stages: Stage[] } | null;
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

const WRITERS: Record<SceneKind, Writer> = { call, race, talk, dinner, log, story, tale, chess };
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
};
/** In rain people only stop for a word under their umbrellas. */
const WET: readonly SceneKind[] = ['call', 'talk'];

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
  });
}

const take = (id: number, w: Stagework, cue: Cue | null) => {
  const s = w.states[id];
  if (!cue) {
    resume(s);
    s.scene = 'hold';
    return;
  }
  s.scene = 'on';
  s.cue = { act: cue.act, seated: !!cue.seated };
  s.down = !!cue.down;
  if (cue.load !== undefined) s.load = cue.load;
};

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
function play(scene: Scene, i: number, cue: Cue, w: Stagework, dt: number, say: (id: number, text: string) => void): boolean {
  const id = scene.cast[i];
  const s = w.states[id];
  // Someone who answers a tap makes the others wait a moment.
  if (s.reaction) return false;
  const spec = w.specs[id];
  if (!scene.started[i]) {
    scene.started[i] = true;
    take(id, w, cue);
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
    const pace = cue.run ? (spec.age === 'kid' ? RUN * (cue.pace ?? 0.94 + 0.12 * roll(`${id}|pace`)) : spec.speed * 1.6) : Math.min(spec.speed, 1);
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
  return scene.done[i] >= cue.secs;
}

function begin(kind: SceneKind, draft: NonNullable<Draft>, w: Stagework, hand: Stagehand, near: boolean): void {
  const scene: Scene = { kind, near, ...draft, stage: 0, done: [], started: [], trail: [], t: 0 };
  hand.scenes.push(scene);
  hand.last = kind;
  hand.count++;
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
  // Where it begins: where the actors are now, or go first.
  const spots: Vec2[] = draft.cast.map((id, i) => draft.stages[0][i]?.to ?? at(w.states[id]));
  return spots.every((p) => Math.hypot(p[0] - view[0], p[1] - view[1]) < IN_VIEW);
}

/** Picks the next scene near the view, or elsewhere: in the day's order, and not the same one twice running. */
function next(w: Stagework, hand: Stagehand, view: Vec2, near: boolean): { kind: SceneKind; draft: NonNullable<Draft> } | null {
  const { ctx } = w;
  const wet = ctx.weather === 'rain';
  const order = SCENE_KINDS.filter((k) => (!hand.ask || k === hand.ask) && WHEN[k].includes(ctx.part) && (!wet || WET.includes(k))).sort((a, b) => roll(`${ctx.day}|${hand.count}|${a}`) - roll(`${ctx.day}|${hand.count}|${b}`));
  // Children are called in at dusk before anything else; a scene just seen comes last.
  const rank = (k: SceneKind) => (k === 'call' ? -1 : k === hand.last ? 1 : 0);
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
      // The leader of a pair first, then whoever follows.
      stage.forEach((cue, i) => cue && cue.behind === undefined && !play(scene, i, cue, w, dt, say) && (ready = false));
      stage.forEach((cue, i) => cue && cue.behind !== undefined && !play(scene, i, cue, w, dt, say) && (ready = false));
      if (!ready) continue;
      scene.stage++;
      over = scene.stage >= scene.stages.length;
      if (!over) enter(scene, w);
    }
    if (over) {
      release(scene, w);
      hand.scenes.splice(hand.scenes.indexOf(scene), 1);
      const pause = PAUSE[0] + roll(`${ctx.day}|${hand.count}|pause`) * (PAUSE[1] - PAUSE[0]);
      // Children still out at dusk are called in one home after the other.
      const wait = ctx.part === 'dusk' ? Math.min(pause, 15) : pause;
      if (scene.near) hand.wait = wait;
      else hand.far = Math.min(wait, FAR);
    }
  }
  if (ctx.weather === 'storm') return;
  for (const near of [true, false]) {
    if (hand.scenes.some((x) => x.near === near)) continue;
    const k = near ? 'wait' : 'far';
    hand[k] -= dt;
    if (hand[k] > 0) continue;
    const found = next(w, hand, view, near);
    hand[k] = RETRY;
    if (found) begin(found.kind, found.draft, w, hand, near);
  }
}

/** The scene someone is in (null: none). */
export const sceneOf = (hand: Stagehand, id: number): SceneKind | null => hand.scenes.find((s) => s.cast.includes(id))?.kind ?? null;
