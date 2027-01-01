/**
 * The six hidden places across the city map (requirement.md §16): where each one stands and what
 * happens when it is tapped, as pure functions of the seconds since the tap. Drawn by
 * hiddenPlacesView.tsx. Never marked on the map: nothing here feeds labels or the places list.
 */
import type { HiddenPlace } from '../discovery';
import { seeded, type TreeSpot, type Vec2 } from './scene';
import { treeScale } from './treePick';

export interface PlaceSpot {
  x: number;
  z: number;
  /** Ground kept clear of trees around it (units). */
  room: number;
  /** How long the reaction lasts (seconds); taps meanwhile change nothing. */
  seconds: number;
  /** The speech bubble when tapped. */
  line: string;
}

/**
 * Fixed spots in the right part of the city, off every house lot, lane, road, trail and rail that any
 * community can ever have (hiddenPlaces.test.ts), so no home is ever built on one.
 */
export const PLACE_SPOTS: Record<HiddenPlace, PlaceSpot> = {
  boulder: { x: -211, z: -276, room: 6, seconds: 17, line: 'Ahh… right there.' },
  painter: { x: -9, z: 63, room: 3, seconds: 11, line: 'One day it will look like this. You’ll see.' },
  treehouse: { x: -431, z: -50, room: 4, seconds: 11, line: 'Hoo! Hoo!' },
  beaver_dam: { x: 16.2, z: 436.5, room: 5.5, seconds: 9, line: 'Slap! Slap! Slap!' },
  squirrel_town: { x: 371, z: 32, room: 4.5, seconds: 8, line: 'Squeak!' },
  outhouse: { x: 214, z: -422, room: 5, seconds: 15, line: 'Occupied!' },
};

/** How far the camera must be able to go from the fort to put every place in the middle of the screen. */
export const HIDDEN_REACH = 460;

/** The painter and easel, for the people walking about near the fort (lifeWorld.ts obstacles). */
export const PAINTER_FOOTPRINT = { x: PLACE_SPOTS.painter.x, z: PLACE_SPOTS.painter.z, hx: 1.4, hz: 1.2, rotation: 0 };

/** The woods round the cabin's tree (the open foothills are thinly wooded), thinner on its front side. */
export function treehouseWoods(): TreeSpot[] {
  const { x, z, room } = PLACE_SPOTS.treehouse;
  const rnd = seeded(431);
  const out: TreeSpot[] = [];
  for (let i = 0; i < 600 && out.length < 34; i++) {
    const a = rnd() * Math.PI * 2;
    const r = room + 2.5 + rnd() * 14;
    const front = Math.cos(a - 1.05) > 0.75;
    const t = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, conifer: rnd() < 0.65, shade: rnd() };
    const size = rnd();
    if ((front && r < 14) || out.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < 3)) continue;
    out.push({ ...t, scale: treeScale(t, size) });
  }
  return out;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
/** 0 → 1 between `from` and `from + rise`, back to 0 over `fall` seconds ending at `to`. */
export function envelope(t: number, from: number, to: number, rise: number, fall: number): number {
  return Math.min(smooth((t - from) / rise), smooth((to - t) / fall));
}

/** Nose Hill: where the bison grazes and where it scratches, from the boulder's centre. */
export const BISON_HOME: Vec2 = [5.2, 3.6];
export const BISON_RUB: Vec2 = [0.2, 1.75];
/** The bison `t` seconds after the tap (null: not tapped): place, facing and how hard it rubs. */
export function bisonAt(t: number | null): { x: number; z: number; heading: number; rub: number } {
  const [hx, hz] = BISON_HOME;
  const [rx, rz] = BISON_RUB;
  const there = Math.atan2(rx - hx, rz - hz);
  const along = -Math.PI / 2;
  if (t === null) return { x: hx, z: hz, heading: there, rub: 0 };
  if (t < 5) return { x: hx + (rx - hx) * (t / 5), z: hz + (rz - hz) * (t / 5), heading: there + (along - there) * smooth(t - 4), rub: 0 };
  if (t < 11) return { x: rx, z: rz, heading: along, rub: envelope(t, 5, 11, 0.6, 0.6) };
  // It turns round on the spot, walks back and turns to face the boulder again.
  const back = clamp01((t - 12) / 4);
  const away = there - Math.PI;
  const heading = t < 12 ? along + (away - along) * smooth(t - 11) : away + Math.PI * smooth(t - 16);
  return { x: rx + (hx - rx) * back, z: rz + (hz - rz) * back, heading, rub: 0 };
}

/** Scotsman's Hill: how far the painting has turned into the city of today (0..1). */
export const paintingAt = (t: number | null): number => (t === null ? 0 : envelope(t, 0.5, 10.5, 1.2, 1.2));

/** The western woods: how far the rope ladder is down (0..1). */
export const ladderAt = (t: number | null): number => (t === null ? 0 : envelope(t, 0.1, 10.8, 0.7, 1));
/** The owl: on its perch (null) or in the air, relative to the perch. It ends where it began. */
export function owlAt(t: number | null): { x: number; y: number; z: number; heading: number } | null {
  if (t === null || t < 0.4 || t > 9.4) return null;
  const k = (t - 0.4) / 9;
  const a = k * Math.PI * 4;
  const r = 2.6 * Math.sin(k * Math.PI);
  return { x: Math.sin(a) * r, y: 1.4 * Math.sin(k * Math.PI), z: (1 - Math.cos(a)) * r * 0.8, heading: a + Math.PI / 2 };
}

/** Fish Creek: the beaver's tail (0 down .. 1 up) for its three slaps, and how far it has hidden (0..1). */
export const SLAPS = [0.5, 1.1, 1.7];
export function beaverAt(t: number | null): { tail: number; hidden: number } {
  if (t === null) return { tail: 0, hidden: 0 };
  let tail = 0;
  for (const s of SLAPS) if (t > s - 0.35 && t < s) tail = Math.sin(((t - (s - 0.35)) / 0.35) * Math.PI);
  return { tail, hidden: envelope(t, 2.1, 8.8, 0.5, 0.9) };
}

/** The eastern prairie: holes round the middle, and how far up squirrel `i` is (0..1). */
export const BURROWS: Vec2[] = [[0, 0.3], [1.7, -0.6], [-1.6, -0.9], [0.9, 2], [-1.5, 1.6], [2.8, 1.2], [0.3, -2.2]];
/**
 * Tapped: they pop up one after another all over town. Left alone, one peeks out now and then. In
 * winter they sleep: one tap brings a single sleepy one, and nobody peeks.
 */
export function squirrelUp(i: number, t: number | null, clock: number, winter: boolean): number {
  if (t !== null) {
    if (winter) return i === 0 ? envelope(t, 0.3, 5.5, 0.8, 0.8) : 0;
    const from = (i * 3) % BURROWS.length * 0.42;
    return Math.max(envelope(t, from, from + 1.3, 0.16, 0.2), envelope(t, from + 3.4, from + 4.9, 0.16, 0.2));
  }
  if (winter) return 0;
  const cycle = clock / 3.2;
  return Math.floor(cycle) % BURROWS.length === i ? envelope((cycle % 1) * 3.2, 0.3, 2.4, 0.25, 0.25) * 0.8 : 0;
}

/** The lonely field: the outhouse shakes on its own now and then, harder when tapped. */
export function rattleAt(t: number | null, clock: number): number {
  if (t !== null) return t < 1.2 ? Math.sin(t * 46) * 0.06 : 0;
  const c = clock % 6;
  return c < 0.7 ? Math.sin(c * 42) * 0.028 * Math.sin((c / 0.7) * Math.PI) : 0;
}
/** How far its door is open (0..1). */
export const doorAt = (t: number | null): number => (t === null ? 0 : envelope(t, 1.2, 14.8, 0.35, 0.4));
/** The moose: how far out of the door it stands (units), its size (it squeezes out) and facing (0 = out). */
export function mooseAt(t: number | null): { out: number; size: number; heading: number } | null {
  if (t === null || t < 1.4 || t > 14.3) return null;
  const FAR = 3.6;
  if (t < 5) return { out: FAR * ((t - 1.4) / 3.6), size: 0.3 + 0.7 * smooth((t - 1.4) / 1.6), heading: 0 };
  if (t < 9.4) return { out: FAR, size: 1, heading: Math.PI * smooth((t - 8.2) / 1.2) };
  return { out: FAR * (1 - clamp01((t - 9.4) / 4.6)), size: 0.3 + 0.7 * smooth((14.3 - t) / 2), heading: Math.PI };
}
