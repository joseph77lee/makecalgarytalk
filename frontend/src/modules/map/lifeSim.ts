/**
 * Animals, travellers and boats (requirement.md v2.5 §4a): pure movement rules, rendered by
 * lifeView.tsx. Client only. Everything here counts toward the animated caps (§4.4).
 */
import type { FortJob } from '../discovery';
import { seeded, type Vec2 } from './scene';

// --- animals --------------------------------------------------------------------------------------

export type AnimalKind = 'dog' | 'horse' | 'deer' | 'bison' | 'chicken' | 'bird';

export interface Animal {
  id: number;
  kind: AnimalKind;
  /** Where it lives and how far it wanders. */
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

export interface AnimalWorld {
  walkable: (x: number, z: number) => boolean;
  /** Is the straight walk from a to b open (no house or tree in the way)? */
  clear?: (a: Vec2, b: Vec2) => boolean;
  /** The paddock by the fort, the cookhouse yard, the woods by the river and the far prairie. */
  paddock: Vec2;
  yard: Vec2;
  woods: Vec2[];
  prairie: Vec2[];
  plaza: Vec2;
}

/** The fort's animals: horses in the paddock, chickens in the yard, dogs with their people, deer by the woods, bison far out, birds overhead. */
export function animals(world: AnimalWorld, dogOwners: number[]): Animal[] {
  const rnd = seeded(77);
  const out: Animal[] = [];
  const add = (kind: AnimalKind, home: Vec2, radius: number, owner = -1, y = 0) => {
    out.push({ id: out.length, kind, home, radius, x: home[0] + (rnd() - 0.5) * radius, z: home[1] + (rnd() - 0.5) * radius, heading: rnd() * 6.28, target: home, wait: rnd() * 4, running: false, stride: rnd() * 6, owner, tapped: 0, y });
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
  return out;
}

/** One step of an animal (mutates): wander between spots; deer sometimes bolt; dogs follow their owner. */
export function stepAnimal(a: Animal, dt: number, world: AnimalWorld, rnd: () => number, ownerAt: ((i: number) => Vec2 | null) | null): void {
  if (a.tapped > 0) a.tapped = Math.max(0, a.tapped - dt);
  if (a.kind === 'bird') {
    // Birds circle wide over the fort.
    a.stride += dt * 9;
    a.heading += dt * 0.35;
    const r = a.radius * (0.6 + 0.4 * Math.sin(a.id * 1.7));
    a.x = a.home[0] + Math.cos(a.heading + a.id) * r;
    a.z = a.home[1] + Math.sin(a.heading + a.id) * r;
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

// --- travellers on the trails ---------------------------------------------------------------------

export interface Traveller {
  id: number;
  kind: 'rider' | 'cart';
  /** Riders are an NWMP officer or the mail rider (they can be met); carts carry freight. */
  job: FortJob | null;
  path: Vec2[];
  /** Cumulative lengths along the path. */
  lengths: number[];
  s: number;
  dir: 1 | -1;
  speed: number;
  /** Seconds resting at a trail's end before turning back. */
  rest: number;
  stride: number;
}

function cumulative(path: Vec2[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return out;
}

/** Riders and carts on the trails (the longest trail pieces near the fort). */
export function travellers(trails: Vec2[][]): Traveller[] {
  const long = trails.filter((t) => t.length > 1).map((t) => ({ t, l: cumulative(t) })).sort((a, b) => b.l[b.l.length - 1] - a.l[a.l.length - 1]);
  const kinds: { kind: Traveller['kind']; job: FortJob | null; speed: number }[] = [
    { kind: 'rider', job: 'mail_rider', speed: 1.9 },
    { kind: 'rider', job: 'nwmp', speed: 1.6 },
    { kind: 'cart', job: null, speed: 0.35 },
    { kind: 'cart', job: null, speed: 0.32 },
  ];
  if (!long.length) return [];
  return kinds.map((k, i) => {
    const { t, l } = long[i % long.length];
    const total = l[l.length - 1];
    return { id: i, kind: k.kind, job: k.job, path: t, lengths: l, s: (total * (0.2 + 0.25 * i)) % total, dir: i % 2 ? -1 : 1, speed: k.speed, rest: 0, stride: i };
  });
}

/** One step along the trail (mutates); turns back after a short rest at either end. */
export function stepTraveller(t: Traveller, dt: number): void {
  const total = t.lengths[t.lengths.length - 1];
  if (t.rest > 0) {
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
  paddle: number;
}

export interface RiverWorld {
  /** The water's flow (direction xz, strength 0..1), terrainMesh.waterFlow. */
  flow: (x: number, z: number) => [number, number, number];
  /** Signed distance to the bank (negative in the water). */
  bank: (x: number, z: number) => number;
}

/** Canoes and a raft on the rivers near the fort (Fort Era; log drives come with the Railway Era). */
export function boats(starts: Vec2[]): Boat[] {
  return starts.map((p, i) => ({ id: i, kind: i === starts.length - 1 ? 'raft' : 'canoe', x: p[0], z: p[1], heading: 0, start: p, paddle: i }));
}

/** One step (mutates): drift with the current, paddle a little, keep off the banks; start over when far downstream. */
export function stepBoat(b: Boat, dt: number, world: RiverWorld, limit: number): void {
  const [fx, fz, fs] = world.flow(b.x, b.z);
  const speed = (b.kind === 'raft' ? 0.6 : 1.1) * (0.4 + fs);
  let vx = fx * speed;
  let vz = fz * speed;
  // Steer back toward the middle of the river when near a bank.
  const d = world.bank(b.x, b.z);
  if (d > -1.2) {
    const gx = world.bank(b.x + 0.5, b.z) - world.bank(b.x - 0.5, b.z);
    const gz = world.bank(b.x, b.z + 0.5) - world.bank(b.x, b.z - 0.5);
    const g = Math.hypot(gx, gz) || 1;
    vx -= (gx / g) * 0.8;
    vz -= (gz / g) * 0.8;
  }
  b.x += vx * dt;
  b.z += vz * dt;
  if (vx || vz) b.heading = Math.atan2(vx, vz);
  b.paddle += dt * (b.kind === 'canoe' ? 3 : 0);
  if (Math.max(Math.abs(b.x), Math.abs(b.z)) > limit || world.bank(b.x, b.z) > 0.5 || fs === 0) {
    b.x = b.start[0];
    b.z = b.start[1];
  }
}

// --- the animated caps --------------------------------------------------------------------------------

/** About 30 animated things on a phone, 60 on a desktop (§4.4). */
export const animatedCap = (phone: boolean) => (phone ? 30 : 60);

/** Indices of the `cap` positions nearest to (x, z), nearest first. */
export function nearest(positions: Vec2[], x: number, z: number, cap: number): number[] {
  return positions
    .map((p, i) => ({ i, d: (p[0] - x) ** 2 + (p[1] - z) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .slice(0, cap)
    .map((e) => e.i);
}
