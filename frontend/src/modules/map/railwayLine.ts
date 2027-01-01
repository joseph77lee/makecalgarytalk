/**
 * The CPR main line of the Railway Era (requirement v2.5 §4.5, §5.1), pure: the track sampled along
 * its real (compressed) route on the drawn ground, timber trestle bridges where it crosses water,
 * the station beside it south of the plaza, and positions along it for the train.
 */
import { footprintOf, SCHOOL } from './npcPlaces';
import { LINES } from './cityData';
import { bankDistance, groundHeight, RAILWAY_LOTS, waterLevel, type Vec2 } from './scene';
import type { Footprint } from './obstacles';

/** One sample of the track every STEP units. */
export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  /** Direction of travel (unit, xz). */
  dx: number;
  dz: number;
  /** Distance along the line from its start. */
  s: number;
  /** On a bridge over water. */
  bridge: boolean;
  /** Height of the water (or ground) under a bridge. */
  under: number;
}

export const TRACK_STEP = 0.32;
/** Rails ride this far above the drawn ground (ballast and ties under them). */
const TRACK_LIFT = 0.08;
/** A bridge deck clears the water by at least this much. */
const DECK_CLEAR = 0.7;

export const CPR = LINES.find((l) => l.kind === 'rail') ?? null;

/** The track, sampled along the CPR line (empty if the data has no rail). */
export function sampleTrack(points: Vec2[] = CPR?.points ?? []): TrackPoint[] {
  const out: TrackPoint[] = [];
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    const n = Math.max(1, Math.ceil(len / TRACK_STEP));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const wet = bankDistance(x, z) < 0.3;
      out.push({ x, y: groundHeight(x, z) + TRACK_LIFT, z, dx, dz, s: s + len * t, bridge: wet, under: wet ? waterLevel(x, z) : groundHeight(x, z) });
    }
    s += len;
  }
  // Bridges: each wet run becomes a level deck between the dry ends, high enough over the water.
  let i = 0;
  while (i < out.length) {
    if (!out[i].bridge) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j].bridge) j++;
    const before = out[Math.max(0, i - 1)];
    const after = out[Math.min(out.length - 1, j)];
    const water = Math.max(...out.slice(i, j).map((p) => p.under));
    const deck = Math.max(before.y, after.y, water + DECK_CLEAR);
    // Ramp a few samples either side up to the deck so the rails never step.
    const ramp = 6;
    for (let k = Math.max(0, i - ramp); k < Math.min(out.length, j + ramp); k++) {
      const p = out[k];
      if (k >= i && k < j) p.y = deck;
      else {
        const d = k < i ? i - k : k - j + 1;
        p.y = Math.max(p.y, deck - (deck - p.y) * (d / ramp));
      }
    }
    i = j;
  }
  return out;
}

/** The point of the track nearest to (x, z). */
export function nearestOnTrack(track: TrackPoint[], x: number, z: number): TrackPoint | null {
  let best: TrackPoint | null = null;
  let bd = Infinity;
  for (const p of track) {
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Half the station's width along the track and half its depth (the model's own size), and how far its middle stands from the rails: its wall just clear of the carriages, its back clear of the house lots behind it. */
export const STATION_HALF: Vec2 = [2.8, 1.48];
export const STATION_OFF = 2.1;
/** People wait on the plaza's side of the rails, this far from them. */
export const PLATFORM_OFF = 1.2;
/** Where the station stands: beside the track on its south side, just west of the plaza's meridian. */
export function stationSpot(track: TrackPoint[]): { x: number; z: number; rotation: number; s: number } | null {
  const p = nearestOnTrack(track, -3.2, 19);
  if (!p) return null;
  // The side away from the plaza (the plaza is north of the line here).
  let nx = -p.dz;
  let nz = p.dx;
  if (nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  const off = STATION_OFF;
  // The front (its +z) faces the track.
  return { x: p.x + nx * off, z: p.z + nz * off, rotation: Math.atan2(-nx, -nz), s: p.s };
}

/** Position and heading at distance s along the track (clamped to its ends). */
export function trackAt(track: TrackPoint[], s: number): { x: number; y: number; z: number; heading: number } {
  if (!track.length) return { x: 0, y: 0, z: 0, heading: 0 };
  const i = Math.max(0, Math.min(track.length - 2, Math.floor((s - track[0].s) / TRACK_STEP)));
  // Samples are close to TRACK_STEP apart; walk to the right pair.
  let k = i;
  while (k < track.length - 2 && track[k + 1].s < s) k++;
  while (k > 0 && track[k].s > s) k--;
  const a = track[k];
  const b = track[Math.min(track.length - 1, k + 1)];
  const t = b.s > a.s ? Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s))) : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(a.dx, a.dz) };
}

/**
 * Where the train's front is at time t (seconds, looping): it comes in from the west, slows into the
 * station, stands there, pulls out east and runs on out of sight, then the next one comes.
 */
export const TRAIN = { approach: 150, beyond: 150, speed: 4.2, stop: 12 };
export function trainFront(stationS: number, t: number): { s: number; moving: boolean; speed: number } {
  const { approach, beyond, speed, stop } = TRAIN;
  // Easing distance either side of the station.
  const ease = EASE;
  const cruiseIn = (approach - ease) / speed;
  const brake = (2 * ease) / speed;
  const cruiseOut = (beyond - ease) / speed;
  const period = cruiseIn + brake + stop + brake + cruiseOut + 8;
  const u = ((t % period) + period) % period;
  const start = stationS - approach;
  if (u < cruiseIn) return { s: start + u * speed, moving: true, speed };
  let v = u - cruiseIn;
  if (v < brake) {
    // Slowing from speed to rest over `ease` units.
    const k = v / brake;
    return { s: stationS - ease + ease * (1 - (1 - k) * (1 - k)), moving: true, speed: speed * (1 - k) };
  }
  v -= brake;
  if (v < stop) return { s: stationS, moving: false, speed: 0 };
  v -= stop;
  if (v < brake) {
    const k = v / brake;
    return { s: stationS + ease * k * k, moving: true, speed: speed * k };
  }
  v -= brake;
  return { s: stationS + ease + v * speed, moving: true, speed };
}

/** Seconds from one train to the next, and from the start of the loop until it has stopped. */
const EASE = 14;
const ARRIVES = (TRAIN.approach - EASE) / TRAIN.speed + (2 * EASE) / TRAIN.speed;
const PERIOD = ARRIVES + TRAIN.stop + (2 * EASE) / TRAIN.speed + (TRAIN.beyond - EASE) / TRAIN.speed + 8;
/** The timetable people live by (the same clock as `trainFront`): which train this is, and the seconds until it stops (negative once it has). */
export function trainTimes(t: number): { n: number; till: number } {
  const n = Math.floor(t / PERIOD);
  return { n, till: ARRIVES - (t - n * PERIOD) };
}

/** What people walk around in the Railway Era: the station, the two stores and the school. */
export function railwayFootprints(): Footprint[] {
  const st = stationSpot(sampleTrack());
  const out: Footprint[] = RAILWAY_LOTS.map((l) => ({ x: l.at[0], z: l.at[1], hx: 1.5, hz: 1.5, rotation: Math.atan2(0 - l.at[0], 13.5 - l.at[1]) }));
  out.push(footprintOf(SCHOOL));
  if (st) out.push({ x: st.x, z: st.z, hx: STATION_HALF[0], hz: STATION_HALF[1], rotation: st.rotation });
  return out;
}

/** Railway Era work spots: on the platform across the rails from the station, and at the post office and store doors. */
export function railwaySpots(): { platform: Vec2; platformB: Vec2; office: Vec2; store: Vec2; toTrack: Vec2 } | undefined {
  const st = stationSpot(sampleTrack());
  if (!st) return undefined;
  const fx = Math.sin(st.rotation);
  const fz = Math.cos(st.rotation);
  // Along the platform (the station's own x axis).
  const ax = Math.cos(st.rotation);
  const az = -Math.sin(st.rotation);
  // Across the rails from the station, on the plaza's side.
  const out = STATION_OFF + PLATFORM_OFF;
  const door = (at: Vec2): Vec2 => {
    const dx = 0 - at[0];
    const dz = 13.5 - at[1];
    const d = Math.hypot(dx, dz) || 1;
    return [at[0] + (dx / d) * 2.4, at[1] + (dz / d) * 2.4];
  };
  return {
    platform: [st.x + fx * out - ax * 1.2, st.z + fz * out - az * 1.2],
    platformB: [st.x + fx * out + ax * 1.6, st.z + fz * out + az * 1.6],
    store: door(RAILWAY_LOTS[0].at),
    office: door(RAILWAY_LOTS[1].at),
    toTrack: [-fx, -fz],
  };
}
