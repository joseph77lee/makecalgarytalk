/**
 * Island anchors (requirement.md v1.64 §7.8, PLAN M34): the real positions the island plans follow
 * (supabase/data/community_anchors.json) and how the plans follow them. Reads the stored plans, or
 * another folder of public/ with PLANS_DIR (e.g. `PLANS_DIR=islands-proto` for the review tool's
 * previews).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lotKind } from './buildingTree';
import { decodePlan, lonLatTile, lotStage, tileKey, tileLonLat, type IslandPlan } from './islandPlan';

type LonLat = [number, number];
type Anchors = { centre: LonLat | null; places: { keys: string[]; at: LonLat }[]; roads: { line: LonLat[] }[]; homes: LonLat[][]; open: LonLat[][]; review: string[] };

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '../../../../../supabase/data');
const DIR = join(HERE, '../../../../public', process.env.PLANS_DIR ?? 'islands');
const anchors = JSON.parse(readFileSync(join(DATA, 'community_anchors.json'), 'utf8')).communities as Record<string, Anchors>;
const bounds = JSON.parse(readFileSync(join(DATA, 'calgary_boundaries.json'), 'utf8')).communities as Record<string, LonLat[][]>;
const plans: IslandPlan[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => decodePlan(JSON.parse(readFileSync(join(DIR, f), 'utf8'))));

const KX = Math.cos((51.05 * Math.PI) / 180) * 111320;
const KY = 110540;
const inside = ([x, y]: LonLat, ring: LonLat[]) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** Metres from a point to a ring's edge. */
const edgeMetres = ([x, y]: LonLat, ring: LonLat[]) => {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = [ring[j]![0] * KX, ring[j]![1] * KY];
    const [bx, by] = [ring[i]![0] * KX, ring[i]![1] * KY];
    const [px, py] = [x * KX, y * KY];
    const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
    best = Math.min(best, Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)));
  }
  return best;
};
const near = (p: LonLat, rings: LonLat[][], metres: number) => rings.some((r) => inside(p, r) || edgeMetres(p, r) <= metres);
const matches = (anchorKey: string, lotKey: string) => {
  const ak = lotKey.split('.').pop()!.split('@')[0]!;
  return anchorKey === ak || (anchorKey.endsWith('-') && lotKey.startsWith(anchorKey));
};

describe('anchor data', () => {
  it('every residential community has anchors, and every plan knows where it lies', () => {
    expect(Object.keys(anchors).sort()).toEqual(Object.keys(bounds).sort());
    for (const p of plans) expect(p.geo, p.code).toBeDefined();
  });

  it('anchors lie in their community (a city symbol building may stand just across a boundary road)', () => {
    for (const [code, a] of Object.entries(anchors)) {
      if (a.centre) expect(near(a.centre, bounds[code]!, 0), `${code} centre`).toBe(true);
      for (const pl of a.places) expect(near(pl.at, bounds[code]!, 300), `${code} ${pl.keys.join(',')}`).toBe(true);
      for (const r of a.roads) for (const pt of r.line) expect(near(pt, bounds[code]!, 150), `${code} road`).toBe(true); // simplified lines cut corners
    }
  });

  it('most communities have a centre, roads, residential areas and a shopping street; nothing is left to review', () => {
    const all = Object.values(anchors);
    expect(all.filter((a) => a.centre).length).toBeGreaterThanOrEqual(100);
    expect(all.filter((a) => a.roads.length).length).toBeGreaterThanOrEqual(170);
    expect(all.filter((a) => a.homes.length).length).toBeGreaterThanOrEqual(200);
    expect(all.filter((a) => a.places.some((p) => p.keys.includes('main-street-'))).length).toBeGreaterThanOrEqual(140);
    expect(Object.entries(anchors).filter(([, a]) => a.review.length).map(([c]) => c)).toEqual([]);
  });

  it('the eight city symbol buildings are anchored at their real buildings (v1.61 §7.9)', () => {
    for (const code of ['BLN', 'UOC', 'MEA', 'SET', 'LPK', 'BRD', 'EAG', 'VAR']) expect(anchors[code]!.places.some((p) => p.keys.includes(code.toLowerCase())), code).toBe(true);
  });
});

describe('plans follow the anchors (v1.64 §7.8)', () => {
  it('a plan lies where its community is: its tiles cover the boundary', () => {
    for (const p of plans) {
      const ring = bounds[p.code]![0]!;
      const sample = p.tiles.filter((_, i) => i % 7 === 0);
      const ok = sample.filter((t) => near(tileLonLat(p.geo!, t.x + 0.5, t.z + 0.5), [ring], 150)).length;
      expect(ok / sample.length, p.code).toBeGreaterThan(0.95);
    }
  });

  it('the plaza stands at the real centre where one is known', () => {
    for (const p of plans) {
      const c = anchors[p.code]!.centre;
      if (!c) continue;
      const [x, z] = lonLatTile(p.geo!, c[0], c[1]);
      // the plaza is the 2x2 block around tile (0, 0); water or the track can push it a few tiles
      expect(Math.hypot(x, z), p.code).toBeLessThan(6);
    }
  });

  it('anchored places stand on the side where they really are (direction from the plaza)', () => {
    let total = 0;
    let good = 0;
    for (const p of plans) {
      for (const pl of anchors[p.code]!.places) {
        const [ax, az] = lonLatTile(p.geo!, pl.at[0], pl.at[1]);
        if (Math.hypot(ax, az) < 6) continue; // near the plaza every direction is "the side"
        for (const [key, l] of Object.entries(p.lots)) {
          if (!pl.keys.some((k) => matches(k, key)) || lotStage(p, key) === 0) continue;
          const [lx, lz] = [l.x + l.w / 2, l.z + l.d / 2];
          const off = Math.abs(Math.atan2(Math.sin(Math.atan2(lz, lx) - Math.atan2(az, ax)), Math.cos(Math.atan2(lz, lx) - Math.atan2(az, ax))));
          total++;
          if (off < Math.PI / 3) good++;
        }
      }
    }
    expect(total).toBeGreaterThan(500);
    expect(good / total).toBeGreaterThanOrEqual(0.6);
  });

  it('houses stand on the real residential areas more than the land does', () => {
    let houses = 0;
    let housesHome = 0;
    let land = 0;
    let landHome = 0;
    for (const p of plans) {
      const a = anchors[p.code]!;
      if (!a.homes.length) continue;
      const home = (x: number, z: number) => {
        const ll = tileLonLat(p.geo!, x + 0.5, z + 0.5);
        return a.homes.some((r) => inside(ll, r)) && !a.open.some((r) => inside(ll, r));
      };
      const water = new Set(p.water.map(tileKey));
      for (const h of p.houses) {
        houses++;
        if (home(h.x, h.z)) housesHome++;
      }
      for (const t of p.tiles.filter((t, i) => i % 5 === 0 && !water.has(tileKey(t)))) {
        land++;
        if (home(t.x, t.z)) landHome++;
      }
    }
    expect(housesHome / houses).toBeGreaterThan(landHome / land + 0.1);
  });

  it('Main Street lots stand by the real shopping street', () => {
    const off: number[] = [];
    for (const p of plans) {
      const ms = anchors[p.code]!.places.find((pl) => pl.keys.includes('main-street-'));
      if (!ms) continue;
      const [ax, az] = lonLatTile(p.geo!, ms.at[0], ms.at[1]);
      for (const [key, l] of Object.entries(p.lots)) if (lotKind(key) === 'main-street') off.push(Math.hypot(l.x + l.w / 2 - ax, l.z + l.d / 2 - az));
    }
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length / 2)]!, 'median tiles from the real shops').toBeLessThan(6);
  });
});
