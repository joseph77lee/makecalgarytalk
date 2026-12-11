/**
 * The map's layout skeleton (requirement.md v2.3 principle 8, §4.5, §10.2), from cityLayout.json
 * (built by data/calgary/map/build_city_layout.py, same units and compression as fortScene.json):
 * trails, rails, CTrain lines and each community's main roads as lines tagged by era, and each
 * community's outline, centre and land grid (homes / open / other land). Pure, no three.js.
 */
import layoutData from './cityLayout.json';
import type { Vec2 } from './scene';

export type LineKind = 'trail' | 'rail' | 'ctrain' | 'road';
/** The era a line is drawn from. Its corridor is reserved from the start. */
export type LineEra = 'fort' | 'railway' | 'later';

export interface MapLine {
  id: string;
  kind: LineKind;
  era: LineEra;
  name: string;
  /** A community's main road (drawn as its village's main street). */
  community?: string;
  points: Vec2[];
}

interface RawGrid {
  x0: number;
  z0: number;
  w: number;
  h: number;
  cell: number;
  rle: string;
}
interface RawCommunity {
  outline: Vec2[][];
  centre: Vec2;
  grid: RawGrid | null;
}

export const LINES = layoutData.lines as unknown as MapLine[];
const COMMUNITIES = layoutData.communities as unknown as Record<string, RawCommunity>;
/** Lines keep this far from the fort's centre (they bend around the clearing). */
export const FORT_KEEP: number = layoutData.fortKeep;

/** Half the width of the ground each kind of line reserves (units). */
export const CORRIDOR_HALF: Record<LineKind, number> = { trail: 1.4, rail: 1.6, ctrain: 1.6, road: 1.1 };

// --- segment index ---------------------------------------------------------------------------

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
}

/** Distance from a point to a segment. */
export function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = dx * dx + dz * dz;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len));
  return Math.hypot(ax + t * dx - x, az + t * dz - z);
}

/**
 * Line segments bucketed on a grid, so "how far is the nearest corridor" is a few segment tests.
 * `clearance` is the distance from a point to the nearest segment's edge (its centre line minus its
 * half width); beyond `reach` of every segment it returns `reach`.
 */
export class SegmentIndex {
  private cells = new Map<number, Segment[]>();
  private cell: number;
  private reach: number;
  constructor(cell = 6, reach = 6) {
    this.cell = cell;
    this.reach = reach;
  }

  private key(ix: number, iz: number) {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  add(points: Vec2[], half: number): this {
    for (let i = 1; i < points.length; i++) {
      const s: Segment = { ax: points[i - 1][0], az: points[i - 1][1], bx: points[i][0], bz: points[i][1], half };
      const pad = half + this.reach;
      const x0 = Math.floor((Math.min(s.ax, s.bx) - pad) / this.cell);
      const x1 = Math.floor((Math.max(s.ax, s.bx) + pad) / this.cell);
      const z0 = Math.floor((Math.min(s.az, s.bz) - pad) / this.cell);
      const z1 = Math.floor((Math.max(s.az, s.bz) + pad) / this.cell);
      for (let ix = x0; ix <= x1; ix++)
        for (let iz = z0; iz <= z1; iz++) {
          const k = this.key(ix, iz);
          const list = this.cells.get(k);
          if (list) list.push(s);
          else this.cells.set(k, [s]);
        }
    }
    return this;
  }

  clearance(x: number, z: number): number {
    const list = this.cells.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    let best = this.reach;
    if (!list) return best;
    for (const s of list) {
      const d = segmentDistance(x, z, s.ax, s.az, s.bx, s.bz) - s.half;
      if (d < best) best = d;
    }
    return best;
  }
}

/**
 * Every trail, rail and CTrain corridor (all eras): nothing is ever placed on them, so nothing has
 * to move when a line arrives with its era (requirement.md v2.3 §4.5). Community main roads are
 * reserved inside their own village (villagePlan), not across the settlement.
 */
export const CORRIDORS = new SegmentIndex();
for (const l of LINES) if (l.kind !== 'road') CORRIDORS.add(l.points, CORRIDOR_HALF[l.kind]);

/** Distance from a point to the edge of the nearest reserved corridor (capped at 6). */
export function corridorClearance(x: number, z: number): number {
  return CORRIDORS.clearance(x, z);
}

/** Lines drawn in an era (the Fort Era draws only its trails; community roads come with their villages). */
export function linesOfEra(era: LineEra, kinds: LineKind[] = ['trail']): MapLine[] {
  const rank: Record<LineEra, number> = { fort: 0, railway: 1, later: 2 };
  return LINES.filter((l) => kinds.includes(l.kind) && rank[l.era] <= rank[era]);
}

/** A community's main roads. */
export function communityRoads(code: string): MapLine[] {
  return LINES.filter((l) => l.community === code);
}

// --- community areas ---------------------------------------------------------------------------

/** Land kinds of a community's grid. */
export const AREA = { outside: 0, land: 1, homes: 2, open: 3 } as const;
export type AreaKind = (typeof AREA)[keyof typeof AREA];

export interface CommunityArea {
  code: string;
  outline: Vec2[][];
  centre: Vec2;
  /** Kind of land at a point (outside the outline: 0). */
  kindAt: (x: number, z: number) => AreaKind;
  bbox: [number, number, number, number];
}

const CODES: Record<string, AreaKind> = { '.': 0, l: 1, h: 2, o: 3 };
const areas = new Map<string, CommunityArea | null>();

/** A community's outline, centre and land grid (decoded once), or null without data. */
export function communityArea(code: string): CommunityArea | null {
  if (areas.has(code)) return areas.get(code)!;
  const raw = COMMUNITIES[code];
  let area: CommunityArea | null = null;
  if (raw && raw.grid && raw.outline.length) {
    const g = raw.grid;
    const cells = new Uint8Array(g.w * g.h);
    let i = 0;
    for (const m of g.rle.matchAll(/([.lho])(\d+)/g)) {
      const v = CODES[m[1]];
      const n = Number(m[2]);
      cells.fill(v, i, i + n);
      i += n;
    }
    const xs = raw.outline.flat().map((p) => p[0]);
    const zs = raw.outline.flat().map((p) => p[1]);
    area = {
      code,
      outline: raw.outline,
      centre: raw.centre,
      bbox: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
      kindAt: (x, z) => {
        const c = Math.floor((x - g.x0) / g.cell);
        const r = Math.floor((z - g.z0) / g.cell);
        if (c < 0 || r < 0 || c >= g.w || r >= g.h) return 0;
        return cells[r * g.w + c] as AreaKind;
      },
    };
  }
  areas.set(code, area);
  return area;
}

// --- links: the roads from villages to the fort plaza ---------------------------------------------

/** The plaza in front of the fort gate: the root of every road. */
export const PLAZA = layoutData.plaza as unknown as Vec2;

export interface CityLink {
  code: string;
  parent: number;
  join: number;
  joinPoint: Vec2;
  points: Vec2[];
}
export const LINKS = layoutData.links as unknown as CityLink[];
const LINK_BY_CODE = new Map(LINKS.map((l, i) => [l.code, i]));

/**
 * The link roads reserve their ground too (houses and lots keep off them), from the start, so a
 * road can appear when a village does without moving anyone (requirement v2.4 §4.5).
 */
export const LINK_HALF = 1.3;
export const LINK_INDEX = new SegmentIndex();
for (const l of LINKS) LINK_INDEX.add(l.points, LINK_HALF);

/**
 * The stretches of link road to draw for these communities' villages: each village's own link and
 * its parents down to the plaza (the part of a parent route between its start and the junction).
 */
export function linkStretches(codes: string[]): Vec2[][] {
  const reach = new Map<number, { index: number; point: Vec2 | null }>();
  const stack: { link: number; index: number; point: Vec2 | null }[] = [];
  for (const c of codes) {
    const i = LINK_BY_CODE.get(c);
    if (i !== undefined) stack.push({ link: i, index: LINKS[i].points.length - 1, point: null });
  }
  while (stack.length) {
    const n = stack.pop()!;
    const cur = reach.get(n.link);
    const l = LINKS[n.link];
    const dist = (p: Vec2 | null, idx: number) => (p ? Math.hypot(p[0] - l.points[idx][0], p[1] - l.points[idx][1]) : 0);
    if (cur && (cur.index > n.index || (cur.index === n.index && dist(cur.point, cur.index) >= dist(n.point, n.index)))) continue;
    const first = !cur;
    reach.set(n.link, { index: n.index, point: n.point });
    if (first && l.parent >= 0) stack.push({ link: l.parent, index: l.join, point: l.joinPoint });
  }
  const out: Vec2[][] = [];
  for (const [i, r] of [...reach.entries()].sort((a, b) => a[0] - b[0])) {
    const pts = LINKS[i].points.slice(0, r.index + 1);
    if (r.point) pts.push(r.point);
    if (pts.length >= 2) out.push(pts);
  }
  return out;
}
