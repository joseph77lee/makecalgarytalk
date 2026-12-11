/**
 * Road networks that grow like a tree (requirement.md v2.4 §4.5, §10.2; ideas from
 * docs/references/everhearth-analysis.md, implemented from scratch). Pure, no three.js.
 *
 * - A road tree is a list of branches. Branch 0 is the root (the plaza or a village hall); every
 *   other branch starts on its parent (points[0] lies on the parent between parent.points[join]
 *   and parent.points[join + 1]) and runs outward.
 * - Routes are found on a cost grid (8 directions) from a target out to the nearest road already
 *   in the tree, so new roads branch off existing ones and bend around water and steep ground.
 * - Lanes grow from roads as gently curving walks that keep their distance from other roads,
 *   branch now and then, and sometimes join another road (a loop).
 * - The map draws only what leads somewhere: `drawNeeded` takes points that must be reached
 *   (house lots, halls) and returns, for each branch, the stretch from its start to the farthest
 *   point needed, plus its parents' stretches down to the root.
 */
import type { Vec2 } from './scene';

export type BranchKind = 'root' | 'road' | 'lane';

export interface Branch {
  kind: BranchKind;
  points: Vec2[];
  parent: number;
  join: number;
  /** Who it serves (a settlement quarter or a village), for lot ownership. */
  group: number;
}

// --- smoothing ---------------------------------------------------------------------------------

/**
 * Resamples a polyline every `step` and smooths it with a Gaussian kernel (`sigma` in units).
 * The kernel shrinks near the ends, so both end points stay exactly where they were (junctions).
 */
export function smoothLine(points: Vec2[], step = 0.75, sigma = 1.6): Vec2[] {
  const dense: Vec2[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const d = Math.hypot(bx - ax, bz - az);
    if (d < 1e-6) continue;
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = dense.length === 0 ? 0 : 1; k <= n; k++) dense.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  if (dense.length < 3) return dense.length ? dense : points.slice();
  const s = sigma / step;
  const reach = Math.ceil(3 * s);
  const w = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-(i * i) / (2 * s * s)));
  const out: Vec2[] = [];
  for (let i = 0; i < dense.length; i++) {
    const r = Math.min(reach, i, dense.length - 1 - i);
    let x = 0;
    let z = 0;
    let t = 0;
    for (let k = -r; k <= r; k++) {
      const wk = w[Math.abs(k)];
      x += dense[i + k][0] * wk;
      z += dense[i + k][1] * wk;
      t += wk;
    }
    out.push([x / t, z / t]);
  }
  return out;
}

// --- cost grid and routes --------------------------------------------------------------------------

/** A square grid over an area: cost per cell (Infinity = blocked) and which branch owns a cell. */
export class CostGrid {
  readonly w: number;
  readonly h: number;
  readonly cost: Float32Array;
  readonly owner: Int32Array;
  readonly ownerIndex: Int32Array;
  readonly x0: number;
  readonly z0: number;
  readonly step: number;

  constructor(x0: number, z0: number, x1: number, z1: number, step: number, costAt: (x: number, z: number) => number) {
    this.x0 = x0;
    this.z0 = z0;
    this.step = step;
    this.w = Math.max(1, Math.ceil((x1 - x0) / step) + 1);
    this.h = Math.max(1, Math.ceil((z1 - z0) / step) + 1);
    this.cost = new Float32Array(this.w * this.h);
    this.owner = new Int32Array(this.w * this.h).fill(-1);
    this.ownerIndex = new Int32Array(this.w * this.h);
    for (let r = 0; r < this.h; r++) for (let c = 0; c < this.w; c++) this.cost[r * this.w + c] = costAt(x0 + c * step, z0 + r * step);
  }

  cell(x: number, z: number): number {
    const c = Math.round((x - this.x0) / this.step);
    const r = Math.round((z - this.z0) / this.step);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return -1;
    return r * this.w + c;
  }

  pos(i: number): Vec2 {
    return [this.x0 + (i % this.w) * this.step, this.z0 + Math.floor(i / this.w) * this.step];
  }

  /** Marks a branch's cells as owned (so later routes stop when they meet it). */
  claim(points: Vec2[], branch: number) {
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i];
      const [bx, bz] = points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (this.step / 2)));
      for (let k = 0; k <= n; k++) {
        const c = this.cell(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
        if (c >= 0 && this.owner[c] < 0) {
          this.owner[c] = branch;
          this.ownerIndex[c] = i;
        }
      }
    }
    if (points.length === 1) {
      const c = this.cell(points[0][0], points[0][1]);
      if (c >= 0) {
        this.owner[c] = branch;
        this.ownerIndex[c] = 0;
      }
    }
  }
}

/** A small binary heap of [priority, value]. */
class Heap {
  private p: number[] = [];
  private v: number[] = [];
  get size() {
    return this.p.length;
  }
  push(pr: number, val: number) {
    const p = this.p;
    const v = this.v;
    p.push(pr);
    v.push(val);
    let i = p.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= p[i]) break;
      [p[i], p[j]] = [p[j], p[i]];
      [v[i], v[j]] = [v[j], v[i]];
      i = j;
    }
  }
  pop(): number {
    const p = this.p;
    const v = this.v;
    const top = v[0];
    const lp = p.pop()!;
    const lv = v.pop()!;
    if (p.length) {
      p[0] = lp;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < p.length && p[l] < p[m]) m = l;
        if (r < p.length && p[r] < p[m]) m = r;
        if (m === i) break;
        [p[i], p[m]] = [p[m], p[i]];
        [v[i], v[m]] = [v[m], v[i]];
        i = m;
      }
    }
    return top;
  }
}

const STEPS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * The cheapest route from `from` to the nearest cell owned by the tree (Dijkstra, 8 directions).
 * Returns the cell positions from the meeting point out to `from`, and which branch it meets, or
 * null when nothing can be reached within `maxCost`.
 */
export function routeToTree(grid: CostGrid, from: Vec2, maxCost = Infinity): { points: Vec2[]; parent: number; join: number } | null {
  const start = grid.cell(from[0], from[1]);
  if (start < 0) return null;
  if (grid.owner[start] >= 0) return { points: [grid.pos(start), from], parent: grid.owner[start], join: grid.ownerIndex[start] };
  const best = new Float32Array(grid.w * grid.h).fill(Infinity);
  const prev = new Int32Array(grid.w * grid.h).fill(-1);
  const heap = new Heap();
  best[start] = 0;
  heap.push(0, start);
  let hit = -1;
  while (heap.size) {
    const c = heap.pop();
    const g = best[c];
    if (g > maxCost) break;
    if (grid.owner[c] >= 0) {
      hit = c;
      break;
    }
    const cx = c % grid.w;
    const cz = (c - cx) / grid.w;
    for (const [dx, dz, len] of STEPS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= grid.w || nz >= grid.h) continue;
      const m = nz * grid.w + nx;
      const cm = grid.owner[m] >= 0 ? 0.3 : grid.cost[m];
      if (!Number.isFinite(cm)) continue;
      const ng = g + len * grid.step * (cm + Math.min(grid.cost[c], 50)) * 0.5;
      if (ng < best[m]) {
        best[m] = ng;
        prev[m] = c;
        heap.push(ng, m);
      }
    }
  }
  if (hit < 0) return null;
  const cells = [hit];
  while (cells[cells.length - 1] !== start) cells.push(prev[cells[cells.length - 1]]);
  const points = cells.map((c) => grid.pos(c));
  points[points.length - 1] = from;
  return { points, parent: grid.owner[hit], join: grid.ownerIndex[hit] };
}

// --- the tree ------------------------------------------------------------------------------------

export class RoadTree {
  readonly branches: Branch[] = [];
  /** Sample points of every branch, bucketed (for spacing and joins). */
  private cells = new Map<number, { x: number; z: number; branch: number; index: number }[]>();
  private readonly bucket = 4;

  private key(x: number, z: number) {
    return (Math.floor(x / this.bucket) + 4096) * 8192 + (Math.floor(z / this.bucket) + 4096);
  }

  add(b: Branch): number {
    const id = this.branches.push(b) - 1;
    for (let i = 0; i < b.points.length; i++) {
      const [x, z] = b.points[i];
      const k = this.key(x, z);
      const list = this.cells.get(k);
      const e = { x, z, branch: id, index: Math.min(i, Math.max(0, b.points.length - 2)) };
      if (list) list.push(e);
      else this.cells.set(k, [e]);
    }
    return id;
  }

  /** The nearest road sample within `d`, skipping a branch's own recent points and listed branches. */
  nearest(x: number, z: number, d: number, skip?: (branch: number, index: number, px: number, pz: number) => boolean): { x: number; z: number; branch: number; index: number; dist: number } | null {
    let best: { x: number; z: number; branch: number; index: number; dist: number } | null = null;
    const r = Math.ceil(d / this.bucket);
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const list = this.cells.get(this.key(x + i * this.bucket, z + j * this.bucket));
        if (!list) continue;
        for (const e of list) {
          if (skip?.(e.branch, e.index, e.x, e.z)) continue;
          const dist = Math.hypot(e.x - x, e.z - z);
          if (dist < d && (!best || dist < best.dist)) best = { ...e, dist };
        }
      }
    return best;
  }
}

export interface LaneOptions {
  /** May a lane step onto this point? (Checked once it is `leave` units from its start.) */
  free: (x: number, z: number) => boolean;
  /** Always checked, from the first step (water, blocked ground). */
  hard?: (x: number, z: number) => boolean;
  /** Distance a lane may walk to get clear of the road it starts on (default 4). */
  leave?: number;
  /** Distance kept from other roads. */
  spacing: number;
  /** Lane length range (units). */
  minLength: number;
  maxLength: number;
  /** Side lanes: every `every` units, with this chance, up to `depth` levels. */
  every: number;
  chance: number;
  depth: number;
  /** Step length of the walk. */
  step?: number;
}

export interface LaneSeed {
  at: Vec2;
  /** Direction (radians, 0 = +x, π/2 = +z). */
  angle: number;
  parent: number;
  join: number;
  group: number;
  depth: number;
}

/**
 * Grows lanes from seeds (in order, side lanes after their parents): each lane walks with a gently
 * changing turn, stops before it comes too close to another road (joining it when it is already
 * long enough, which makes a loop), leaves the free area or reaches its length. Seeded, so the
 * same seeds always give the same lanes. Returns the ids of the branches it added.
 */
export function growLanes(tree: RoadTree, seeds: LaneSeed[], opts: LaneOptions, rnd: () => number, stats?: Record<string, number>): number[] {
  const count = (k: string) => {
    if (stats) stats[k] = (stats[k] ?? 0) + 1;
  };
  const step = opts.step ?? 1.5;
  const added: number[] = [];
  const queue = [...seeds];
  for (let q = 0; q < queue.length; q++) {
    const seed = queue[q];
    const length = opts.minLength + rnd() * (opts.maxLength - opts.minLength);
    let a = seed.angle;
    let turn = (rnd() - 0.5) * 0.06;
    const pts: Vec2[] = [seed.at];
    let x = seed.at[0];
    let z = seed.at[1];
    let walked = 0;
    let joined: { x: number; z: number } | null = null;
    while (walked < length) {
      turn = Math.max(-0.07, Math.min(0.07, turn + (rnd() - 0.5) * 0.05));
      a += turn;
      const nx = x + Math.cos(a) * step;
      const nz = z + Math.sin(a) * step;
      // Checked at the step's midpoint too, so a lane never steps over a narrow channel.
      if (opts.hard && (!opts.hard(nx, nz) || !opts.hard((x + nx) / 2, (z + nz) / 2))) {
        count(walked === 0 ? 'hard@0' : 'hard');
        break;
      }
      if (walked >= (opts.leave ?? 4) && !opts.free(nx, nz)) {
        count(walked === 0 ? 'free@0' : 'free');
        break;
      }
      // Other roads (not the parent near the start, not this lane).
      // Near its start a lane ignores the roads around the junction it leaves from.
      const near = tree.nearest(
        nx,
        nz,
        opts.spacing,
        (b, _i, px, pz) => (walked < opts.spacing * 1.2 && Math.hypot(px - seed.at[0], pz - seed.at[1]) < opts.spacing) || (b === seed.parent && walked < opts.spacing * 1.2),
      );
      if (near) {
        // A long enough lane joins the road it meets (a loop), on dry, open ground only.
        const clearWay = () => {
          // Every point of the straight piece to the joined road must be open ground.
          for (let t = 0; t <= 1; t += 0.1) {
            const px = x + (near.x - x) * t;
            const pz = z + (near.z - z) * t;
            if ((opts.hard && !opts.hard(px, pz)) || !opts.free(px, pz)) return false;
          }
          return true;
        };
        if (walked >= opts.spacing * 1.2 && near.dist < opts.spacing && clearWay()) joined = { x: near.x, z: near.z };
        count(joined ? 'joined' : `near:${tree.branches[near.branch].kind}${walked === 0 ? '@0' : ''}`);
        break;
      }
      x = nx;
      z = nz;
      pts.push([x, z]);
      walked += step;
    }
    if (walked >= length) count('length');
    if (walked < Math.min(opts.minLength * 0.5, 6)) {
      count(`short@${Math.round(walked)}`);
      continue;
    }
    if (joined) pts.push([joined.x, joined.z]);
    const smooth = smoothLine(pts, 0.75, 1.4);
    smooth[0] = seed.at;
    const id = tree.add({ kind: 'lane', points: smooth, parent: seed.parent, join: seed.join, group: seed.group });
    added.push(id);
    // A lane that simply reached its length carries on (a little further out) now and then.
    if (walked >= length && !joined && rnd() < 0.6 && smooth.length >= 3) {
      const e = smooth.length - 1;
      queue.push({ at: smooth[e], angle: Math.atan2(smooth[e][1] - smooth[e - 2][1], smooth[e][0] - smooth[e - 2][0]), parent: id, join: e - 1, group: seed.group, depth: seed.depth });
    }
    if (seed.depth >= opts.depth) continue;
    // Side lanes, alternating sides.
    let side = rnd() < 0.5 ? 1 : -1;
    let along = 0;
    let next = opts.every * (0.6 + rnd() * 0.6);
    for (let i = 1; i < smooth.length - 2; i++) {
      along += Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]);
      if (along < next) continue;
      next = along + opts.every * (0.8 + rnd() * 0.5);
      side = -side;
      if (rnd() > opts.chance) continue;
      const dir = Math.atan2(smooth[i + 1][1] - smooth[i - 1][1], smooth[i + 1][0] - smooth[i - 1][0]);
      queue.push({ at: smooth[i], angle: dir + side * (Math.PI / 2 + (rnd() - 0.5) * 0.5), parent: id, join: i, group: seed.group, depth: seed.depth + 1 });
    }
  }
  return added;
}

/** Adds a found route as a branch (smoothed, its first point exactly on the parent's point). */
export function addRoute(tree: RoadTree, grid: CostGrid | null, route: { points: Vec2[]; parent: number; join: number }, kind: BranchKind, group: number, sigma = 1.8): number {
  const parent = tree.branches[route.parent];
  const at = parent.points[Math.min(route.join, parent.points.length - 1)];
  const pts = [at, ...route.points.slice(1)];
  const smooth = smoothLine(pts, 0.75, sigma);
  smooth[0] = at;
  const id = tree.add({ kind, points: smooth, parent: route.parent, join: Math.min(route.join, Math.max(0, parent.points.length - 1)), group });
  grid?.claim(smooth, id);
  return id;
}

// --- what to draw ------------------------------------------------------------------------------------

/** A point a road must reach: on branch `branch`, as far as points[index] (and on to `point`). */
export interface Need {
  branch: number;
  index: number;
  point?: Vec2;
}

/**
 * For each branch that leads to a needed point, the stretch to draw: from its start to the
 * farthest needed point, plus its parents down to the root.
 */
export function drawNeeded(tree: RoadTree, needs: Need[]): { branch: number; points: Vec2[] }[] {
  const reach = new Map<number, { index: number; point?: Vec2 }>();
  const further = (b: number, index: number, point?: Vec2) => {
    const cur = reach.get(b);
    const pts = tree.branches[b].points;
    if (!cur) return true;
    if (index !== cur.index) return index > cur.index;
    const base = pts[index];
    const d = (p?: Vec2) => (p ? Math.hypot(p[0] - base[0], p[1] - base[1]) : 0);
    return d(point) > d(cur.point);
  };
  const stack = [...needs];
  while (stack.length) {
    const n = stack.pop()!;
    const br = tree.branches[n.branch];
    if (!br) continue;
    const index = Math.max(0, Math.min(n.index, br.points.length - 1));
    if (!further(n.branch, index, n.point)) continue;
    const hadReach = reach.has(n.branch);
    reach.set(n.branch, { index, point: n.point });
    if (!hadReach && br.parent >= 0) stack.push({ branch: br.parent, index: br.join, point: br.points[0] });
  }
  const out: { branch: number; points: Vec2[] }[] = [];
  for (const [b, r] of [...reach.entries()].sort((x, y) => x[0] - y[0])) {
    const br = tree.branches[b];
    const pts = br.points.slice(0, r.index + 1);
    if (r.point) pts.push(r.point);
    if (pts.length >= 2) out.push({ branch: b, points: pts });
  }
  return out;
}

/** The closest point of a branch's polyline to (x, z): its segment index and the foot point. */
export function footOn(points: Vec2[], x: number, z: number): { index: number; point: Vec2; dist: number } {
  let best = { index: 0, point: points[0], dist: Infinity };
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const p: Vec2 = [ax + t * dx, az + t * dz];
    const d = Math.hypot(p[0] - x, p[1] - z);
    if (d < best.dist) best = { index: i, point: p, dist: d };
  }
  return best;
}
