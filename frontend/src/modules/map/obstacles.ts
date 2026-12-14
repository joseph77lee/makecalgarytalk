/**
 * What people and animals walk around (houses, the fort, halls, buildings, the market, the notice
 * board, signposts and tree trunks), drawn once into a grid around the fort. Routes are found on the
 * grid (A*) and straightened, so nobody walks through a building; water can be waded but costs
 * WADE times as much, so a route crosses a river where it is narrowest. `separate` keeps bodies from
 * standing inside each other. Pure and client-only (NPCs never reach the server).
 */
import type { Vec2 } from './scene';

/** A footprint: a rectangle turned like a three.js object (rotation about y). */
export interface Footprint {
  x: number;
  z: number;
  /** Half width (local x) and half depth (local z). */
  hx: number;
  hz: number;
  rotation: number;
}

export interface Disc {
  x: number;
  z: number;
  r: number;
}

/** Grid size: ±HALF scene units around the fort, CELL units a cell. */
const HALF = 150;
const CELL = 0.5;
const N = Math.round((2 * HALF) / CELL);
/** A* gives up after this many cells (a safety net: unreachable goals are caught by `region` first). */
const MAX_EXPAND = 120000;
/** Wading a cell of water costs this many cells of dry land. */
const WADE = 6;
/** Bodies keep this far from a footprint's edge. */
export const BODY_PAD = 0.2;

const SQRT2 = Math.SQRT2;
const NEIGHBOURS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

export class Obstacles {
  /** 1 where a footprint covers the cell. */
  private readonly solid = new Uint8Array(N * N);
  /** Per-cell cache of `base` (0 = not asked yet, 1 = dry land, 2 = water). */
  private readonly land = new Uint8Array(N * N);
  private readonly failed = new Set<string>();
  /** Which piece of connected ground (water included) each cell belongs to (0 = covered), labelled on first use. */
  private regions: Int32Array | null = null;
  /** A* scratch, reused between searches. */
  private readonly g = new Float32Array(N * N).fill(Infinity);
  private readonly from = new Int32Array(N * N).fill(-1);
  private readonly closed = new Uint8Array(N * N);

  /** Is this dry land (not water), before footprints? The fort and buildings are footprints. */
  private readonly base: (x: number, z: number) => boolean;

  constructor(base: (x: number, z: number) => boolean) {
    this.base = base;
  }

  addFootprint(f: Footprint, pad = BODY_PAD): this {
    const c = Math.cos(f.rotation);
    const s = Math.sin(f.rotation);
    const hx = f.hx + pad;
    const hz = f.hz + pad;
    const reach = Math.hypot(hx, hz);
    this.fill(f.x, f.z, reach, (dx, dz) => {
      // World offset → the footprint's own axes (inverse of a rotation about y).
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      return Math.abs(lx) <= hx && Math.abs(lz) <= hz;
    });
    return this;
  }

  addDisc(d: Disc, pad = BODY_PAD): this {
    const r = d.r + pad;
    this.fill(d.x, d.z, r, (dx, dz) => dx * dx + dz * dz <= r * r);
    return this;
  }

  private fill(x: number, z: number, reach: number, inside: (dx: number, dz: number) => boolean): void {
    const [i0, j0] = cellOf(x - reach, z - reach);
    const [i1, j1] = cellOf(x + reach, z + reach);
    for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
        const [cx, cz] = centreOf(i, j);
        if (inside(cx - x, cz - z)) this.solid[j * N + i] = 1;
      }
    }
  }

  /** Does a footprint cover this point? */
  covered(x: number, z: number): boolean {
    const [i, j] = cellOf(x, z);
    return inGrid(i, j) && this.solid[j * N + i] === 1;
  }

  /** Can a body stand here (dry land, not inside a footprint)? */
  open(x: number, z: number): boolean {
    const [i, j] = cellOf(x, z);
    if (!inGrid(i, j)) return this.base(x, z);
    return this.cellOpen(i, j);
  }

  private cellOpen(i: number, j: number): boolean {
    return !this.solid[j * N + i] && !this.cellWet(i, j);
  }

  /** Water (wadeable when routing, never a place to stand). */
  private cellWet(i: number, j: number): boolean {
    const k = j * N + i;
    if (!this.land[k]) {
      const [x, z] = centreOf(i, j);
      this.land[k] = this.base(x, z) ? 1 : 2;
    }
    return this.land[k] === 2;
  }

  /** Can a route pass this cell (dry or wading, not a footprint)? */
  private cellPass(i: number, j: number): boolean {
    return inGrid(i, j) && !this.solid[j * N + i];
  }

  /** Is the straight walk from a to b on open ground all the way? Every cell the line touches is checked. */
  clear(a: Vec2, b: Vec2): boolean {
    return trace(a, b, (i, j) => this.cellAt(i, j));
  }

  /** Can a route go straight from a to b: no footprint, and no more than `wet` cells of water? */
  private passable(a: Vec2, b: Vec2, wet: number): boolean {
    let n = 0;
    return trace(a, b, (i, j) => {
      if (!this.cellPass(i, j)) return false;
      if (this.cellWet(i, j) && ++n > wet) return false;
      return true;
    });
  }

  /** Open cell (outside the grid: the base test at the cell's centre). */
  private cellAt(i: number, j: number): boolean {
    if (inGrid(i, j)) return this.cellOpen(i, j);
    const [x, z] = centreOf(i, j);
    return this.base(x, z);
  }

  /** The nearest open point to p (or p itself if it is open, or null if none is near). */
  nearestOpen(p: Vec2, max = 6): Vec2 | null {
    if (this.open(p[0], p[1])) return p;
    for (let r = CELL; r <= max; r += CELL) {
      const steps = Math.max(8, Math.round((2 * Math.PI * r) / CELL));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const q: Vec2 = [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];
        if (this.open(q[0], q[1])) return q;
      }
    }
    return null;
  }

  /**
   * Waypoints from a to b around every footprint, wading rivers only where they are narrowest (the
   * last one is b, or the open point nearest it), or null when b cannot be reached at all.
   */
  path(a: Vec2, b: Vec2): Vec2[] | null {
    const [ai, aj] = cellOf(a[0], a[1]);
    // Already wading? Start from here; otherwise from the nearest open ground.
    const start = this.cellPass(ai, aj) ? a : (this.nearestOpen(a, 3) ?? a);
    let goal = this.nearestOpen(b, 6);
    if (!goal) return null;
    if (this.clear(start, goal)) return [goal];
    const [si, sj] = cellOf(start[0], start[1]);
    let [gi, gj] = cellOf(goal[0], goal[1]);
    if (!inGrid(si, sj) || !inGrid(gi, gj)) return null;
    const regions = this.labelRegions();
    const mine = regions[sj * N + si];
    if (regions[gj * N + gi] !== mine) {
      // Boxed in by trees or houses all round: walk to the nearest reachable spot close to it.
      const near = this.nearestInRegion(gi, gj, mine, 8);
      if (!near) return null;
      [gi, gj] = near;
      goal = centreOf(gi, gj);
      if (this.clear(start, goal)) return [goal];
    }
    const key = `${si},${sj}>${gi},${gj}`;
    if (this.failed.has(key)) return null;
    const cells = this.search(si, sj, gi, gj);
    if (!cells) {
      this.failed.add(key);
      return null;
    }
    // The start cell's centre first: the walk from the exact start to it never leaves that cell.
    const all = [sj * N + si, ...cells];
    const pts: Vec2[] = all.map((k) => centreOf(k % N, Math.floor(k / N)));
    pts[pts.length - 1] = goal;
    // Water cells walked so far along the grid route, to keep shortcuts from wading further.
    const wetSoFar: number[] = [];
    all.forEach((k, n) => wetSoFar.push((n ? wetSoFar[n - 1] : 0) + (this.cellWet(k % N, Math.floor(k / N)) ? 1 : 0)));
    // Straighten: from where we are, go to the farthest waypoint in plain view.
    const out: Vec2[] = [];
    let cur = start;
    let from = 0;
    let i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !this.passable(cur, pts[j], wetSoFar[j] - wetSoFar[from] + 1)) j--;
      out.push(pts[j]);
      cur = pts[j];
      from = j;
      i = j + 1;
    }
    return out;
  }

  /** The nearest cell to (gi, gj), within `max` units, that lies in region `region`. */
  private nearestInRegion(gi: number, gj: number, region: number, max: number): [number, number] | null {
    const regions = this.labelRegions();
    const reach = Math.ceil(max / CELL);
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let dj = -reach; dj <= reach; dj++) {
      for (let di = -reach; di <= reach; di++) {
        const i = gi + di;
        const j = gj + dj;
        const d = di * di + dj * dj;
        if (d >= bd || d > reach * reach || !inGrid(i, j) || regions[j * N + i] !== region) continue;
        bd = d;
        best = [i, j];
      }
    }
    return best;
  }

  /** Labels each piece of connected ground (water included) once (4-neighbour flood fill), so A* never searches for an unreachable goal. */
  private labelRegions(): Int32Array {
    if (this.regions) return this.regions;
    const label = new Int32Array(N * N);
    const queue = new Int32Array(N * N);
    let next = 0;
    for (let k0 = 0; k0 < N * N; k0++) {
      if (label[k0] || !this.cellPass(k0 % N, Math.floor(k0 / N))) continue;
      next++;
      let head = 0;
      let tail = 0;
      queue[tail++] = k0;
      label[k0] = next;
      while (head < tail) {
        const k = queue[head++];
        const i = k % N;
        const j = (k - i) / N;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const ni = i + di;
          const nj = j + dj;
          if (!inGrid(ni, nj)) continue;
          const nk = nj * N + ni;
          if (label[nk] || !this.cellPass(ni, nj)) continue;
          label[nk] = next;
          queue[tail++] = nk;
        }
      }
    }
    this.regions = label;
    return label;
  }

  private search(si: number, sj: number, gi: number, gj: number): number[] | null {
    const touched: number[] = [];
    const heap = new MinHeap();
    const s = sj * N + si;
    const goal = gj * N + gi;
    const h = (i: number, j: number) => {
      const dx = Math.abs(i - gi);
      const dz = Math.abs(j - gj);
      return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
    };
    this.g[s] = 0;
    touched.push(s);
    heap.push(s, h(si, sj));
    let found = false;
    let expanded = 0;
    while (heap.size) {
      const k = heap.pop();
      if (k === goal) {
        found = true;
        break;
      }
      if (this.closed[k]) continue;
      this.closed[k] = 1;
      if (++expanded > MAX_EXPAND) break;
      const i = k % N;
      const j = (k - i) / N;
      for (const [di, dj, cost] of NEIGHBOURS) {
        const ni = i + di;
        const nj = j + dj;
        if (!this.cellPass(ni, nj)) continue;
        // No cutting corners past a footprint.
        if (di && dj && (!this.cellPass(i + di, j) || !this.cellPass(i, j + dj))) continue;
        const nk = nj * N + ni;
        const ng = this.g[k] + cost * (this.cellWet(ni, nj) ? WADE : 1);
        if (ng < this.g[nk]) {
          if (this.g[nk] === Infinity) touched.push(nk);
          this.g[nk] = ng;
          this.from[nk] = k;
          heap.push(nk, ng + h(ni, nj));
        }
      }
    }
    let out: number[] | null = null;
    if (found) {
      out = [];
      for (let k = goal; k !== s && k >= 0; k = this.from[k]) out.push(k);
      out.reverse();
    }
    for (const k of touched) {
      this.g[k] = Infinity;
      this.from[k] = -1;
      this.closed[k] = 0;
    }
    return out;
  }
}

/**
 * Visits every grid cell the segment a→b passes through, in order (a grid walk; through an exact
 * corner both side cells are visited too). Stops early, returning false, when `visit` says no.
 */
function trace(a: Vec2, b: Vec2, visit: (i: number, j: number) => boolean): boolean {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let [i, j] = cellOf(a[0], a[1]);
  const [ie, je] = cellOf(b[0], b[1]);
  const si = Math.sign(dx);
  const sj = Math.sign(dz);
  const tdx = si ? CELL / Math.abs(dx) : Infinity;
  const tdz = sj ? CELL / Math.abs(dz) : Infinity;
  // How far along the walk (0..1) the first vertical and horizontal cell edges are.
  let tx = si ? ((i + (si > 0 ? 1 : 0)) * CELL - HALF - a[0]) / dx : Infinity;
  let tz = sj ? ((j + (sj > 0 ? 1 : 0)) * CELL - HALF - a[1]) / dz : Infinity;
  if (!visit(i, j)) return false;
  for (let guard = 0; (i !== ie || j !== je) && guard < 4 * N; guard++) {
    if (Math.abs(tx - tz) < 1e-9) {
      if (!visit(i + si, j) || !visit(i, j + sj)) return false;
      i += si;
      j += sj;
      tx += tdx;
      tz += tdz;
    } else if (tx < tz) {
      i += si;
      tx += tdx;
    } else {
      j += sj;
      tz += tdz;
    }
    if (tx > 1 + 1e-9 && tz > 1 + 1e-9 && (i !== ie || j !== je)) break;
    if (!visit(i, j)) return false;
  }
  return true;
}

const cellOf = (x: number, z: number): [number, number] => [Math.floor((x + HALF) / CELL), Math.floor((z + HALF) / CELL)];
const centreOf = (i: number, j: number): Vec2 => [(i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF];
const inGrid = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N;

class MinHeap {
  private keys: number[] = [];
  private pri: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(k: number, p: number) {
    const { keys, pri } = this;
    let i = keys.length;
    keys.push(k);
    pri.push(p);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (pri[up] <= p) break;
      keys[i] = keys[up];
      pri[i] = pri[up];
      i = up;
    }
    keys[i] = k;
    pri[i] = p;
  }
  pop(): number {
    const { keys, pri } = this;
    const top = keys[0];
    const k = keys.pop()!;
    const p = pri.pop()!;
    if (keys.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= keys.length) break;
        if (c + 1 < keys.length && pri[c + 1] < pri[c]) c++;
        if (pri[c] >= p) break;
        keys[i] = keys[c];
        pri[i] = pri[c];
        i = c;
      }
      keys[i] = k;
      pri[i] = p;
    }
    return top;
  }
}

/** A person or an animal on the ground, for `separate`. */
export interface Body {
  x: number;
  z: number;
  r: number;
  /** Stays put (working at a spot, sitting); others step around it. */
  fixed?: boolean;
}

/**
 * Pushes overlapping bodies apart (mutates x and z), never into a spot that is not open. A spatial
 * hash keeps it cheap for the ~150 bodies of the life layer.
 */
export function separate(bodies: Body[], open: (x: number, z: number) => boolean): void {
  const size = 1.6;
  const grid = new Map<number, number[]>();
  const keyOf = (x: number, z: number) => Math.floor(x / size) * 100003 + Math.floor(z / size);
  bodies.forEach((b, i) => {
    const k = keyOf(b.x, b.z);
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  });
  const move = (b: Body, dx: number, dz: number) => {
    if (b.fixed) return;
    if (open(b.x + dx, b.z + dz)) {
      b.x += dx;
      b.z += dz;
    }
  };
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    const ci = Math.floor(a.x / size);
    const cj = Math.floor(a.z / size);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const list = grid.get((ci + di) * 100003 + (cj + dj));
        if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          const b = bodies[j];
          let dx = b.x - a.x;
          let dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          const min = a.r + b.r;
          if (d >= min) continue;
          if (d < 1e-4) {
            // Exactly on top of each other: part them along a fixed direction from their order.
            dx = Math.cos(i * 2.4 + j);
            dz = Math.sin(i * 2.4 + j);
          }
          const push = min - d;
          const len = Math.hypot(dx, dz);
          const nx = dx / len;
          const nz = dz / len;
          const share = a.fixed ? 0 : b.fixed ? 1 : 0.5;
          move(a, -nx * push * share, -nz * push * share);
          move(b, nx * push * (1 - share), nz * push * (1 - share));
        }
      }
    }
  }
}
