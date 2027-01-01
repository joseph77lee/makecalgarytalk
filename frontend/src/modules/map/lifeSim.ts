/**
 * Animals, travellers and boats (requirement.md v2.5 §4a): pure movement rules, rendered by
 * lifeView.tsx. Client only. Everything here counts toward the animated caps (§4.4).
 */
import type { DayPart } from '../common';
import type { Job } from '../discovery';
import { seeded, type Vec2 } from './scene';
import type { MapWeatherState } from './weatherLook';

// --- animals --------------------------------------------------------------------------------------

export type AnimalKind = 'dog' | 'horse' | 'deer' | 'bison' | 'chicken' | 'bird';

export interface Animal {
  id: number;
  kind: AnimalKind;
  /** Where it is about now and how far it wanders. */
  home: Vec2;
  radius: number;
  x: number;
  z: number;
  heading: number;
  target: Vec2;
  /** Seconds until it picks a new spot. */
  wait: number;
  running: boolean;
  /** Walk cycle / wing beat phase. */
  stride: number;
  /** A dog follows this NPC (index) when it walks; -1 otherwise. */
  owner: number;
  /** Tap reaction timer (head toss, wag); 0 = none. */
  tapped: number;
  /** Birds fly at this height. */
  y: number;
  /** What this part of the day has it do, and how long until it takes up a new one (not all at once). */
  plan: AnimalPlan | null;
  key: string | null;
  lag: number;
  /** Waypoints it is on its way along (to the stable, out of reach, after a friend). */
  path: Vec2[];
  /** In the stable, the coop or a cabin, or flown off: not drawn. */
  inside: boolean;
  /** 0 standing … 1 lying down. */
  lying: number;
  /** Seconds of fluttering left (hens). */
  flap: number;
  /** In a small scene (npcScenes.ts moves it), and the person whose arms it is in. */
  scene: boolean;
  held: number | null;
  /** Which one of its kind it is, and where it belongs by day. */
  nth: number;
  base: Vec2;
}

/** Walk and run speeds, matched to the models' clips (lifeModels gait) so the feet do not slide. */
const SPEED: Record<AnimalKind, [number, number]> = {
  dog: [0.2, 0.9],
  horse: [0.3, 1.6],
  deer: [0.45, 2.2],
  bison: [0.3, 1.8],
  chicken: [0.3, 0.6],
  bird: [3.2, 3.2],
};
/** Going somewhere: to the stable at dusk, back to the woods. */
const GOING: Record<AnimalKind, number> = { dog: 0.9, horse: 0.45, deer: 2.2, bison: 0.3, chicken: 0.6, bird: 3.2 };
/** In a hurry: a hen on the loose, a dog after her. */
export const DASH: Record<AnimalKind, number> = { dog: 1.9, horse: 1.6, deer: 2.6, bison: 1.8, chicken: 1.5, bird: 3.2 };

/** A building animals go into: where they stand before the door, and its middle. */
export interface Shelter {
  door: Vec2;
  inside: Vec2;
}
export interface AnimalWorld {
  walkable: (x: number, z: number) => boolean;
  /** Is the straight walk from a to b open (no house or tree in the way)? */
  clear?: (a: Vec2, b: Vec2) => boolean;
  /** Waypoints from a to b around buildings. */
  path: (a: Vec2, b: Vec2) => Vec2[];
  /** The paddock by the fort, the cookhouse yard, the woods by the river and the far prairie. */
  paddock: Vec2;
  yard: Vec2;
  woods: Vec2[];
  prairie: Vec2[];
  plaza: Vec2;
  stable: Shelter;
  coop: Shelter;
  /** Where the dogs sleep when it is wet out. */
  kennel: Shelter;
  trough: Vec2;
  fire: Vec2;
  /** Quiet spots nearer the fort, where deer come when nobody is about. */
  near: Vec2[];
}

export interface AnimalContext {
  part: DayPart;
  weather: string;
}
/** Where an animal spends this part of the day: wandering about there, standing at a spot, lying down, under a roof or gone. */
export interface AnimalPlan {
  act: 'roam' | 'stand' | 'lie' | 'in' | 'gone';
  at: Vec2;
  radius: number;
  shelter?: Shelter;
  /** Where it looks while it stands or lies. */
  face?: Vec2;
}

/** The animals' day (docs/npc-life.md §6). `k` counts the animals of a kind, `base` is where this one belongs. */
export function animalPlan(a: Pick<Animal, 'kind'>, k: number, base: Vec2, world: AnimalWorld, ctx: AnimalContext): AnimalPlan {
  const { part, weather } = ctx;
  const storm = weather === 'storm';
  const late = part === 'evening' || part === 'night';
  const roam = (at: Vec2, radius: number): AnimalPlan => ({ act: 'roam', at, radius });
  const into = (shelter: Shelter): AnimalPlan => ({ act: 'in', at: shelter.inside, radius: 0, shelter });
  switch (a.kind) {
    case 'horse':
      if (storm || late || part === 'dusk') return into(world.stable);
      if (part !== 'dawn') return roam(world.paddock, 3.2);
      // Side by side along the far side of the trough, heads down to the water.
      return { act: 'stand', at: [world.trough[0] - 0.85 + k * 0.57, world.trough[1] + (k % 2 ? 1.05 : -1.05)], radius: 0, face: [world.trough[0] - 0.85 + k * 0.57, world.trough[1]] };
    case 'chicken':
      if (storm || late || part === 'dusk') return into(world.coop);
      return roam(world.yard, weather === 'rain' ? 0.8 : 1.6);
    case 'dog': {
      if (storm || (late && weather === 'rain')) return into(world.kennel);
      if (!late) return roam(world.plaza, 5);
      const turn = 0.75 + k * 2.1;
      return { act: 'lie', at: [world.fire[0] + Math.cos(turn) * 1.85, world.fire[1] + Math.sin(turn) * 1.85], radius: 0, face: world.fire };
    }
    case 'deer': {
      const quiet = part === 'dawn' || late;
      return quiet && !storm && world.near.length ? roam(world.near[k % world.near.length], 5) : roam(base, storm ? 2 : 7);
    }
    case 'bison':
      return late || storm ? { act: 'lie', at: base, radius: 8 } : roam(base, 8);
    case 'bird':
      return late || storm ? { act: 'gone', at: base, radius: 30 } : roam(base, 30);
  }
}

/** Room between two deer or two bison when the map opens. */
const HERD_GAP = 1.5;
/** The fort's animals: horses in the paddock, chickens in the yard, dogs with their people, deer by the woods, bison far out, birds overhead. */
export function animals(world: AnimalWorld, dogOwners: number[]): Animal[] {
  const rnd = seeded(77);
  const out: Animal[] = [];
  const add = (kind: AnimalKind, home: Vec2, radius: number, owner = -1, y = 0) => {
    out.push({ id: out.length, kind, home, radius, x: home[0] + (rnd() - 0.5) * radius, z: home[1] + (rnd() - 0.5) * radius, heading: rnd() * 6.28, target: home, wait: rnd() * 4, running: false, stride: rnd() * 6, owner, tapped: 0, y, plan: null, key: null, lag: 0, path: [], inside: false, lying: 0, flap: 0, scene: false, held: null, nth: 0, base: home });
  };
  for (let i = 0; i < 4; i++) add('horse', world.paddock, 3.2);
  for (let i = 0; i < 4; i++) add('chicken', world.yard, 1.6);
  dogOwners.forEach((o) => add('dog', world.plaza, 5, o));
  add('dog', world.plaza, 6);
  world.woods.forEach((w, i) => {
    add('deer', w, 7);
    if (i % 2 === 0) add('deer', w, 7);
  });
  world.prairie.forEach((p) => {
    for (let i = 0; i < 3; i++) add('bison', p, 8);
  });
  for (let i = 0; i < 5; i++) add('bird', world.plaza, 30, -1, 12 + rnd() * 4);
  // Nobody starts on top of another: when the map opens at night the bison already lie, and lying ones are not pushed apart.
  for (const [i, a] of out.entries()) {
    if (a.kind !== 'bison' && a.kind !== 'deer') continue;
    const before = out.slice(0, i).filter((b) => b.kind === a.kind);
    for (let k = 1; k <= 24 && before.some((b) => Math.hypot(b.x - a.x, b.z - a.z) < HERD_GAP); k++) {
      // The first free spot on a small spiral round where it was going to be.
      const at: Vec2 = [a.x + Math.cos(k * 2.4) * 0.5 * Math.sqrt(k), a.z + Math.sin(k * 2.4) * 0.5 * Math.sqrt(k)];
      if (world.walkable(...at) && before.every((b) => Math.hypot(b.x - at[0], b.z - at[1]) >= HERD_GAP)) [a.x, a.z] = at;
    }
  }
  const count = new Map<AnimalKind, number>();
  for (const a of out) {
    a.nth = count.get(a.kind) ?? 0;
    count.set(a.kind, a.nth + 1);
  }
  return out;
}

const planKeyOf = (ctx: AnimalContext) => `${ctx.part}|${ctx.weather === 'storm' || ctx.weather === 'rain' ? ctx.weather : ''}`;
/** Birds that fly off are out of sight at this height. */
const FLOWN = 42;

/** Takes up this part of the day: `at once` when the map opens, else it sets off there. */
function adoptPlan(a: Animal, world: AnimalWorld, ctx: AnimalContext, atOnce: boolean): void {
  const plan = animalPlan(a, a.nth, a.base, world, ctx);
  const was = a.plan;
  a.key = planKeyOf(ctx);
  a.plan = plan;
  a.home = plan.at;
  a.radius = plan.radius;
  a.running = false;
  a.path = [];
  if (a.kind === 'bird') {
    if (atOnce) {
      a.inside = plan.act === 'gone';
      a.y = a.inside ? FLOWN : 12 + (a.id % 5) * 0.8;
    }
    return;
  }
  const from: Vec2 = [a.x, a.z];
  if (atOnce) {
    a.inside = plan.act === 'in';
    a.lying = plan.act === 'lie' ? 1 : 0;
    if (plan.act !== 'roam' && !(plan.act === 'lie' && plan.radius)) [a.x, a.z] = plan.at;
    else if (Math.hypot(a.x - plan.at[0], a.z - plan.at[1]) > plan.radius || !world.walkable(a.x, a.z)) {
      // Each at its own spot round the middle, not all on one point.
      const r = Math.min(HERD_GAP, plan.radius / 2) * Math.sqrt(a.nth);
      [a.x, a.z] = plan.at;
      for (let t = 0; t < 12 && r <= plan.radius; t++) {
        const at: Vec2 = [plan.at[0] + Math.cos(a.nth * 2.4 + t * 0.5) * r, plan.at[1] + Math.sin(a.nth * 2.4 + t * 0.5) * r];
        if (!world.walkable(...at)) continue;
        [a.x, a.z] = at;
        break;
      }
    }
    a.target = [a.x, a.z];
    if (plan.face) a.heading = Math.atan2(plan.face[0] - a.x, plan.face[1] - a.z);
    return;
  }
  a.target = from;
  // Comes out by the door first.
  const out = a.inside && was?.shelter ? [was.shelter.door] : [];
  if (a.inside && plan.act === 'in' && plan.shelter === was?.shelter) return;
  a.inside = false;
  const start = out[0] ?? from;
  if (plan.act === 'in') a.path = [...out, ...world.path(start, plan.shelter!.door), plan.shelter!.inside];
  else if (plan.act === 'stand' || (plan.act === 'lie' && !plan.radius)) a.path = [...out, ...world.path(start, plan.at)];
  else if (Math.hypot(start[0] - plan.at[0], start[1] - plan.at[1]) > plan.radius) {
    // Somewhere about there, not all on one spot.
    const turn = a.id * 2.4;
    const spot: Vec2 = [plan.at[0] + Math.cos(turn) * plan.radius * 0.5, plan.at[1] + Math.sin(turn) * plan.radius * 0.5];
    a.path = [...out, ...world.path(start, world.walkable(...spot) ? spot : plan.at)];
  } else a.path = out;
  a.wait = 0;
}

/** Walks an animal along its path; returns whether it has arrived. */
export function walkPath(a: Animal, speed: number, dt: number): boolean {
  let left = speed * dt;
  while (left > 0 && a.path.length) {
    const [tx, tz] = a.path[0];
    const d = Math.hypot(tx - a.x, tz - a.z);
    const step = Math.min(d, left);
    if (d > 1e-4) {
      a.heading = Math.atan2(tx - a.x, tz - a.z);
      a.x += ((tx - a.x) / d) * step;
      a.z += ((tz - a.z) / d) * step;
    }
    a.stride += step * (a.kind === 'chicken' ? 9 : 3.5);
    left -= step;
    if (d - step < 0.02) a.path.shift();
    else break;
  }
  return !a.path.length;
}

const FAIR: AnimalContext = { part: 'afternoon', weather: 'clear' };

/** One step of an animal (mutates): its part of the day, then wandering between spots; deer sometimes bolt; dogs follow their owner. */
export function stepAnimal(a: Animal, dt: number, world: AnimalWorld, rnd: () => number, ownerAt: ((i: number) => Vec2 | null) | null, ctx: AnimalContext = FAIR): void {
  if (a.tapped > 0) a.tapped = Math.max(0, a.tapped - dt);
  if (a.flap > 0) a.flap = Math.max(0, a.flap - dt);
  // A scene moves it (npcScenes.ts).
  if (a.scene) return;
  if (a.key === null) adoptPlan(a, world, ctx, a.plan === null);
  else if (a.key !== planKeyOf(ctx)) {
    // One after the other, and quickly when a storm comes.
    if (a.lag <= 0) a.lag = 0.1 + a.nth * (ctx.weather === 'storm' ? 0.5 : 3.5);
    a.lag -= dt;
    if (a.lag <= 0) adoptPlan(a, world, ctx, false);
  }
  const plan = a.plan!;
  if (a.kind === 'bird') {
    const gone = plan.act === 'gone';
    const level = 12 + (a.id % 5) * 0.8;
    if (!gone && a.inside) a.inside = false;
    a.y += Math.max(-dt * 2.5, Math.min(dt * 2.5, (gone ? FLOWN : level) - a.y));
    if (gone && a.y >= FLOWN - 0.01) a.inside = true;
    // Birds circle wide over the fort.
    a.stride += dt * 9;
    a.heading += dt * 0.35;
    const r = a.radius * (0.6 + 0.4 * Math.sin(a.id * 1.7));
    a.x = a.home[0] + Math.cos(a.heading + a.id) * r;
    a.z = a.home[1] + Math.sin(a.heading + a.id) * r;
    return;
  }
  if (a.inside) return;
  const settled = (plan.act === 'lie' || plan.act === 'stand') && !a.path.length;
  const down = plan.act === 'lie' && settled && a.tapped <= 0;
  a.lying += Math.max(-dt * 1.5, Math.min(dt, (down ? 1 : 0) - a.lying));
  if (a.path.length) {
    // Looks up before it bolts.
    if (a.wait > 0) {
      a.wait -= dt;
      return;
    }
    if (a.lying > 0.3) return;
    if (!walkPath(a, a.running ? DASH[a.kind] : GOING[a.kind] * (ctx.weather === 'storm' ? 1.6 : 1), dt)) return;
    a.running = false;
    a.target = [a.x, a.z];
    if (plan.act === 'in') a.inside = true;
    else if (plan.face) a.heading = Math.atan2(plan.face[0] - a.x, plan.face[1] - a.z);
    return;
  }
  if (settled) {
    // Nudged off its place by someone walking by: back to it.
    if (!plan.radius && Math.hypot(plan.at[0] - a.x, plan.at[1] - a.z) > 0.8) a.path = world.path([a.x, a.z], plan.at);
    return;
  }
  const owner = a.owner >= 0 && ownerAt ? ownerAt(a.owner) : null;
  if (owner) {
    // Trot a little behind the owner.
    a.target = [owner[0] - 0.7, owner[1] - 0.5];
    a.wait = 0;
  } else if (a.wait > 0) {
    a.wait -= dt;
    return;
  }
  const dx = a.target[0] - a.x;
  const dz = a.target[1] - a.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.1) {
    if (owner) return;
    // A new spot nearby (on land); deer sometimes bolt across open land.
    for (let k = 0; k < 6; k++) {
      const t: Vec2 = [a.home[0] + (rnd() - 0.5) * 2 * a.radius, a.home[1] + (rnd() - 0.5) * 2 * a.radius];
      if (world.walkable(t[0], t[1]) && (!world.clear || world.clear([a.x, a.z], t))) {
        a.target = t;
        break;
      }
    }
    a.running = a.kind === 'deer' ? rnd() < 0.25 : a.kind === 'dog' ? rnd() < 0.3 : a.kind === 'horse' ? rnd() < 0.08 : false;
    a.wait = a.kind === 'chicken' ? 0.5 + rnd() * 2 : 2 + rnd() * 6;
    return;
  }
  const [walk, run] = SPEED[a.kind];
  const speed = owner ? Math.min(run, Math.max(walk, d * 1.5)) : a.running ? run : walk;
  const step = Math.min(d, speed * dt);
  const nx = a.x + (dx / d) * step;
  const nz = a.z + (dz / d) * step;
  if (!world.walkable(nx, nz)) {
    // Something in the way (a house, the owner walked round a corner): stop and choose again.
    a.target = [a.x, a.z];
    a.running = false;
    return;
  }
  a.x = nx;
  a.z = nz;
  a.heading = Math.atan2(dx, dz);
  a.stride += step * (a.kind === 'chicken' ? 9 : 3.5);
}

/** What an animal says when tapped (docs/npc-life.md §8). */
export const ANIMAL_SAYS: Record<AnimalKind, { text: string; emote: string }> = {
  dog: { text: 'Woof!', emote: '♥' },
  horse: { text: 'Neigh!', emote: '!' },
  chicken: { text: 'Bawk!', emote: '!' },
  deer: { text: 'Snort!', emote: '!' },
  bison: { text: 'Grunt.', emote: '♪' },
  bird: { text: 'Chirp!', emote: '♪' },
};
/** A tapped animal: a hen flaps off, a deer looks up and bolts, a dog comes a few steps nearer, a horse tosses its head, a bison is unmoved (mutates). `toward`: the heading to the visitor. */
export function tapAnimal(a: Animal, toward: number, world: AnimalWorld): void {
  a.tapped = 1.4;
  // Busy in a scene, on its way to bed, or asleep by the fire: only its voice and a toss of the head.
  if (a.scene || a.path.length || a.plan?.act !== 'roam') return;
  const dash = (turn: number, far: number, wait: number, running: boolean) => {
    // Straight that way, else a little to the side or not so far.
    for (const [side, k] of [1, 0.6, 0.3].flatMap((y) => [0, 0.5, -0.5, 1.1, -1.1].map((x) => [x, y]))) {
      const h = turn + side;
      const to: Vec2 = [a.x + Math.sin(h) * far * k, a.z + Math.cos(h) * far * k];
      if (!world.walkable(to[0], to[1]) || (world.clear && !world.clear([a.x, a.z], to))) continue;
      a.path = [to];
      a.wait = wait;
      a.running = running;
      return;
    }
  };
  switch (a.kind) {
    case 'chicken':
      a.flap = 1.1;
      return dash(toward + Math.PI, 1.8, 0, true);
    case 'deer':
      a.heading = toward;
      return dash(toward + Math.PI, 8, 0.7, true);
    case 'dog':
      a.heading = toward;
      return dash(toward, 1.5, 0.5, false);
    default:
      a.wait = Math.max(a.wait, 1.4);
  }
}

// --- travellers on the trails ---------------------------------------------------------------------

export interface Traveller {
  id: number;
  kind: 'rider' | 'cart';
  /** Riders are an NWMP officer or the mail rider (they can be met); carts carry freight. */
  job: Job | null;
  path: Vec2[];
  /** Cumulative lengths along the path. */
  lengths: number[];
  s: number;
  dir: 1 | -1;
  speed: number;
  /** Seconds resting at a trail's end before turning back. */
  rest: number;
  stride: number;
  /** Waiting out a storm under a roof at the trail's end. */
  away: boolean;
}

function cumulative(path: Vec2[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return out;
}

/** Riders and carts on the trails (the longest trail pieces near the fort). */
export function travellers(trails: Vec2[][]): Traveller[] {
  const long = trails.filter((t) => t.length > 1).map((t) => ({ t, l: cumulative(t) })).sort((a, b) => b.l[b.l.length - 1] - a.l[a.l.length - 1]);
  const kinds: { kind: Traveller['kind']; job: Job | null; speed: number }[] = [
    { kind: 'rider', job: 'mail_rider', speed: 1.9 },
    { kind: 'rider', job: 'nwmp', speed: 1.6 },
    { kind: 'cart', job: null, speed: 0.35 },
    { kind: 'cart', job: null, speed: 0.32 },
  ];
  if (!long.length) return [];
  return kinds.map((k, i) => {
    const { t, l } = long[i % long.length];
    const total = l[l.length - 1];
    return { id: i, kind: k.kind, job: k.job, path: t, lengths: l, s: (total * (0.2 + 0.25 * i)) % total, dir: i % 2 ? -1 : 1, speed: k.speed, rest: 0, stride: i, away: false };
  });
}

/** One step along the trail (mutates); turns back after a short rest at either end, and waits there while it storms. */
export function stepTraveller(t: Traveller, dt: number, storm = false): void {
  const total = t.lengths[t.lengths.length - 1];
  if (t.away && !storm) t.away = false;
  if (t.rest > 0) {
    if (storm) t.away = true;
    if (t.away) return;
    t.rest -= dt;
    return;
  }
  t.s += t.dir * t.speed * dt;
  t.stride += t.speed * dt * 3;
  if (t.s >= total || t.s <= 0) {
    t.s = Math.min(total, Math.max(0, t.s));
    t.dir = t.dir === 1 ? -1 : 1;
    t.rest = 3;
  }
}

/** Where a traveller is and which way it faces. */
export function travellerAt(t: Traveller): { x: number; z: number; heading: number } {
  const { path, lengths } = t;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < t.s) i++;
  const seg = lengths[i] - lengths[i - 1] || 1;
  const k = Math.min(1, Math.max(0, (t.s - lengths[i - 1]) / seg));
  const a = path[i - 1];
  const b = path[i];
  const dx = (b[0] - a[0]) * t.dir;
  const dz = (b[1] - a[1]) * t.dir;
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, heading: Math.atan2(dx, dz) };
}

// --- river traffic ---------------------------------------------------------------------------------

export interface Boat {
  id: number;
  kind: 'canoe' | 'raft';
  x: number;
  z: number;
  heading: number;
  /** Where it starts again once it has drifted away. */
  start: Vec2;
  /** Phase of the stroke. */
  paddle: number;
  /** Off the river: pulled up for the night or out of a storm, or the river is frozen. */
  away: boolean;
  /** Seconds left of a wave after a tap. */
  wave: number;
}

export interface RiverWorld {
  /** The water's flow (direction xz, strength 0..1), terrainMesh.waterFlow. */
  flow: (x: number, z: number) => [number, number, number];
  /** Signed distance to the bank (negative in the water). */
  bank: (x: number, z: number) => number;
}

/** Canoes and a raft on the rivers near the fort (Fort Era; log drives come with the Railway Era). */
export function boats(starts: Vec2[]): Boat[] {
  return starts.map((p, i) => ({ id: i, kind: i === starts.length - 1 ? 'raft' : 'canoe', x: p[0], z: p[1], heading: 0, start: p, paddle: i, away: false, wave: 0 }));
}

/** Boats stay this far apart (scene units, middle to middle). */
export const BOAT_GAP = 3.2;

/** When nobody is out on the water: a storm, or the dark. */
export const boatsAshore = (part: DayPart, weather: MapWeatherState): boolean => weather === 'storm' || part === 'evening' || part === 'night';

/** Off the river at once: the map opens after dark, or the river is ice. */
export function takeOff(b: Boat): void {
  b.away = true;
}
/** A tapped boat: whoever sits in the bow waves. */
export function hail(b: Boat): void {
  b.wave = 2.5;
}

/**
 * One step (mutates): drift with the current, paddle a little, keep off the banks and the other boats;
 * start over when far downstream. `ashore`: head for the nearest bank and pull up there (`away`) until
 * it is over, then set out again from the start.
 */
export function stepBoat(b: Boat, dt: number, world: RiverWorld, limit: number, ashore = false, others: readonly Boat[] = []): void {
  b.wave = Math.max(0, b.wave - dt);
  const clear = (x: number, z: number) => others.every((o) => o === b || o.away || Math.hypot(o.x - x, o.z - z) >= BOAT_GAP);
  if (b.away) {
    if (ashore || !clear(b.start[0], b.start[1])) return;
    b.away = false;
    b.x = b.start[0];
    b.z = b.start[1];
  }
  const [fx, fz, fs] = world.flow(b.x, b.z);
  const speed = (b.kind === 'raft' ? 0.6 : 1.1) * (0.4 + fs);
  let vx = fx * speed;
  let vz = fz * speed;
  // Steer back toward the middle of the river when near a bank, or to the bank when going ashore.
  const d = world.bank(b.x, b.z);
  if (d > -1.2 || ashore) {
    const gx = world.bank(b.x + 0.5, b.z) - world.bank(b.x - 0.5, b.z);
    const gz = world.bank(b.x, b.z + 0.5) - world.bank(b.x, b.z - 0.5);
    const g = Math.hypot(gx, gz) || 1;
    const k = ashore ? 1.1 : -0.8;
    vx += (gx / g) * k;
    vz += (gz / g) * k;
  }
  if (vx || vz) b.heading = Math.atan2(vx, vz);
  for (const o of others) {
    const dx = b.x - o.x;
    const dz = b.z - o.z;
    const gap = Math.hypot(dx, dz) || 0.01;
    if (o === b || o.away || gap > BOAT_GAP + 1) continue;
    const push = (BOAT_GAP + 1 - gap) * 1.2;
    vx += (dx / gap) * push;
    vz += (dz / gap) * push;
  }
  b.x += vx * dt;
  b.z += vz * dt;
  b.paddle += dt * (b.kind === 'canoe' ? 2.6 : 1.2);
  const bank = world.bank(b.x, b.z);
  if (ashore) {
    b.away = bank > -0.6 || fs === 0;
  } else if (Math.max(Math.abs(b.x), Math.abs(b.z)) > limit || bank > 0.5 || fs === 0) {
    b.x = b.start[0];
    b.z = b.start[1];
    b.away = !clear(b.x, b.z);
  }
}

// --- the animated caps --------------------------------------------------------------------------------

/** About 30 animated things on a phone, 60 on a desktop (§4.4). */
export const animatedCap = (phone: boolean) => (phone ? 30 : 60);

/** The animals shown: the nearest `cap` of those not in the stable, the coop or flown off (ids). */
export function animalsShown(herd: readonly Animal[], x: number, z: number, cap: number): Set<number> {
  const about = herd.filter((a) => !a.inside);
  return new Set(nearest(about.map((a) => [a.x, a.z] as Vec2), x, z, cap).map((i) => about[i].id));
}

/** How far the body sinks when it lies down, legs folded (scene units). */
const FOLDED: Record<AnimalKind, number> = { dog: 0.13, horse: 0.4, deer: 0.35, bison: 0.3, chicken: 0.06, bird: 0 };
/** Where an animal is drawn, `up` above the ground: in someone's arms, fluttering or lying down. */
export function animalPose(a: Animal): { x: number; z: number; up: number } {
  if (a.held !== null) {
    // In front of whoever has it (the scene turns it a little across their chest).
    const h = a.heading - HELD_TURN;
    return { x: a.x + Math.sin(h) * 0.3, z: a.z + Math.cos(h) * 0.3, up: 0.36 };
  }
  return { x: a.x, z: a.z, up: (a.flap > 0 ? Math.abs(Math.sin(a.flap * 8)) * 0.3 : 0) - a.lying * FOLDED[a.kind] };
}
/** A carried animal lies across the arms, turned this much. */
export const HELD_TURN = 0.6;

/** Indices of the `cap` positions nearest to (x, z), nearest first. */
export function nearest(positions: Vec2[], x: number, z: number, cap: number): number[] {
  return positions
    .map((p, i) => ({ i, d: (p[0] - x) ** 2 + (p[1] - z) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .slice(0, cap)
    .map((e) => e.i);
}
