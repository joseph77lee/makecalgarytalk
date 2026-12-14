/**
 * Calgary's terrain and water heights (requirement.md v2.5 §4.1; PLAN M7C), from terrain.bin built
 * by data/calgary/map/build_terrain.py: a fine grid over the fort square and a coarse grid over
 * the whole city view, each with ground heights, water-surface heights, the signed distance to
 * the drawn water's edge and the distance downstream along the water (scene units, same
 * compression as the rivers). Pure: the app loads the bytes before the map draws (`loadTerrain`),
 * tests load them from disk (testSetup.ts).
 */
import meta from './terrain/terrain.json';

interface Grid {
  half: number;
  size: number;
  step: number;
  ground: Int16Array;
  water: Int16Array;
  bank: Int16Array;
  /** Downstream distance in tenths of a unit; -1 where the water does not reach the outlet. */
  down: Int16Array;
}

let grids: { fort: Grid; city: Grid } | null = null;

/** Reads terrain.bin (as written by build_terrain.py). */
export function setTerrain(buffer: ArrayBuffer): void {
  const out: Grid[] = [];
  let offset = 0;
  for (const g of meta.grids) {
    const n = g.size * g.size;
    const ground = new Int16Array(buffer.slice(offset, offset + n * 2));
    offset += n * 2;
    const water = new Int16Array(buffer.slice(offset, offset + n * 2));
    offset += n * 2;
    const bank = new Int16Array(buffer.slice(offset, offset + n * 2));
    offset += n * 2;
    const down = new Int16Array(buffer.slice(offset, offset + n * 2));
    offset += n * 2;
    out.push({ half: g.half, size: g.size, step: (g.half * 2) / (g.size - 1), ground, water, bank, down });
  }
  if (offset !== buffer.byteLength) throw new Error(`terrain: expected ${offset} bytes, got ${buffer.byteLength}`);
  grids = { fort: out[0], city: out[1] };
}

export function terrainLoaded(): boolean {
  return grids !== null;
}

let loading: Promise<void> | null = null;
/** Fetches terrain.bin once (the map waits for it before it draws). */
export function loadTerrain(url: string): Promise<void> {
  loading ??= fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`terrain: HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then(setTerrain);
  return loading;
}

function sample(g: Grid, values: Int16Array, x: number, z: number): number {
  const fx = Math.max(0, Math.min(g.size - 1.0001, (x + g.half) / g.step));
  const fz = Math.max(0, Math.min(g.size - 1.0001, (z + g.half) / g.step));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const n = g.size;
  const i = iz * n + ix;
  return ((values[i] * (1 - tx) + values[i + 1] * tx) * (1 - tz) + (values[i + n] * (1 - tx) + values[i + n + 1] * tx) * tz) / 100;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The fine grid is used inside this square, blending into the coarse grid over its last units. */
const FINE_FROM = 148;
const FINE_TO = 157;

function read(which: 'ground' | 'water' | 'bank', x: number, z: number): number {
  if (!grids) throw new Error('terrain: not loaded');
  const f = Math.max(Math.abs(x), Math.abs(z));
  const coarse = sample(grids.city, grids.city[which], x, z);
  if (f >= FINE_TO) return coarse;
  const fine = sample(grids.fort, grids.fort[which], x, z);
  const t = smooth(FINE_FROM, FINE_TO, f);
  return fine * (1 - t) + coarse * t;
}

/** The natural ground (real elevation, rivers carved), before the fort's flattened ground. */
export function naturalGround(x: number, z: number): number {
  return read('ground', x, z);
}

/** The water surface over a river or lake (spread to the land around it; draw it only where the water mask is wet). */
export function waterSurface(x: number, z: number): number {
  return read('water', x, z);
}

/** Signed distance to the edge of the drawn water (water.png): negative in the water. */
export function waterEdgeDistance(x: number, z: number): number {
  return read('bank', x, z);
}

/** Nearest grid value of the downstream distance (fine grid inside the fort square); null where none. */
export function waterDownstream(x: number, z: number): number | null {
  if (!grids) throw new Error('terrain: not loaded');
  const g = Math.max(Math.abs(x), Math.abs(z)) < FINE_FROM ? grids.fort : grids.city;
  const c = Math.round((x + g.half) / g.step);
  const r = Math.round((z + g.half) / g.step);
  if (c < 0 || r < 0 || c >= g.size || r >= g.size) return null;
  const v = g.down[r * g.size + c];
  return v < 0 ? null : v / 10;
}
