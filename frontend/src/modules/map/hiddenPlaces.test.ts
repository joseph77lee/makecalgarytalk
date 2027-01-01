import { describe, expect, it } from 'vitest';
import { HIDDEN_PLACES, type HiddenPlace } from '../discovery';
import { corridorClearance, segmentDistance } from './cityData';
import { BISON_HOME, bisonAt, BURROWS, beaverAt, doorAt, HIDDEN_REACH, ladderAt, mooseAt, owlAt, paintingAt, PLACE_SPOTS, rattleAt, SLAPS, squirrelUp, treehouseWoods } from './hiddenPlaces';
import { settlement, villagePlan } from './layout';
import { npcLine, RUMOURS } from './npcLines';
import { bankDistance, CITY_HALF, COMMUNITY_PLACES, onRailwayLot, SETTLEMENT_LOTS } from './scene';

const KEYS = HIDDEN_PLACES.map((p) => p.key);
const SPOTS = KEYS.map((k) => ({ k, ...PLACE_SPOTS[k] }));

describe('hidden places: where they stand', () => {
  it('has one spot for each place, within reach of the camera', () => {
    expect(Object.keys(PLACE_SPOTS).sort()).toEqual([...KEYS].sort());
    for (const s of SPOTS) expect(Math.max(Math.abs(s.x), Math.abs(s.z)), s.k).toBeLessThan(HIDDEN_REACH);
    expect(HIDDEN_REACH).toBeLessThan(CITY_HALF - 30);
  });
  it('stands on dry land, except the beaver dam, which is in the creek', () => {
    for (const s of SPOTS) {
      if (s.k === 'beaver_dam') expect(bankDistance(s.x, s.z)).toBeLessThan(0);
      else expect(bankDistance(s.x, s.z), s.k).toBeGreaterThan(2);
    }
  });
  it('keeps off every lot, lane, road, trail and rail that any community can have', () => {
    const plans = [settlement(), ...Object.keys(COMMUNITY_PLACES).map((c) => villagePlan([c]))].filter((p) => !!p);
    for (const s of SPOTS) {
      expect(corridorClearance(s.x, s.z), `${s.k} corridor`).toBeGreaterThan(2);
      expect(onRailwayLot(s.x, s.z, 2), `${s.k} railway lot`).toBe(false);
      let lot = Infinity;
      let road = Infinity;
      for (const [x, z] of SETTLEMENT_LOTS) lot = Math.min(lot, Math.hypot(x - s.x, z - s.z));
      for (const p of plans) {
        for (const l of p.lots) lot = Math.min(lot, Math.hypot(l.x - s.x, l.z - s.z));
        if ('buildingLots' in p) for (const [x, z] of p.buildingLots) lot = Math.min(lot, Math.hypot(x - s.x, z - s.z));
        for (const b of p.tree.branches)
          for (let i = 1; i < b.points.length; i++) {
            const [ax, az] = b.points[i - 1];
            if (Math.hypot(ax - s.x, az - s.z) < 40) road = Math.min(road, segmentDistance(s.x, s.z, ax, az, b.points[i][0], b.points[i][1]));
          }
      }
      expect(lot, `${s.k} lot`).toBeGreaterThan(4.5);
      expect(road, `${s.k} road`).toBeGreaterThan(3);
    }
  }, 60_000);
});

describe('the woods round the cabin', () => {
  it('are the same every time, off the water, and leave the cabin room', () => {
    const woods = treehouseWoods();
    expect(woods).toEqual(treehouseWoods());
    expect(woods.length).toBeGreaterThan(25);
    const { x, z, room } = PLACE_SPOTS.treehouse;
    for (const t of woods) {
      expect(Math.hypot(t.x - x, t.z - z)).toBeGreaterThan(room + 2);
      expect(bankDistance(t.x, t.z)).toBeGreaterThan(1.4);
    }
  });
});

describe('hidden places: what happens', () => {
  it('ends every reaction where it began, so nothing jumps', () => {
    const s = (k: HiddenPlace) => PLACE_SPOTS[k].seconds;
    const b = bisonAt(s('boulder'));
    const home = bisonAt(null);
    expect([b.x, b.z]).toEqual(BISON_HOME);
    expect(Math.cos(b.heading - home.heading)).toBeCloseTo(1);
    expect(paintingAt(s('painter'))).toBe(0);
    expect(ladderAt(s('treehouse'))).toBe(0);
    expect(owlAt(s('treehouse'))).toBeNull();
    expect(beaverAt(s('beaver_dam'))).toEqual({ tail: 0, hidden: 0 });
    for (let i = 0; i < BURROWS.length; i++) expect(squirrelUp(i, s('squirrel_town'), 0, false)).toBe(0);
    expect(doorAt(s('outhouse'))).toBe(0);
    expect(mooseAt(s('outhouse'))).toBeNull();
  });
  it('really does something in between, without leaps', () => {
    expect(bisonAt(8).rub).toBe(1);
    expect(Math.hypot(bisonAt(8).x - BISON_HOME[0], bisonAt(8).z - BISON_HOME[1])).toBeGreaterThan(4);
    expect(paintingAt(5)).toBe(1);
    expect(ladderAt(5)).toBe(1);
    expect(beaverAt(5).hidden).toBe(1);
    for (const t of SLAPS) expect(beaverAt(t - 0.175).tail).toBeCloseTo(1);
    expect(mooseAt(7)).toEqual({ out: 3.6, size: 1, heading: 0 });
    for (let t = 0; t < 16.9; t += 0.05) {
      const a = bisonAt(t);
      const c = bisonAt(t + 0.05);
      expect(Math.hypot(a.x - c.x, a.z - c.z)).toBeLessThan(0.12);
      expect(Math.cos(a.heading - c.heading)).toBeGreaterThan(0.95);
    }
    const owl = owlAt(0.41)!;
    expect(Math.hypot(owl.x, owl.y, owl.z)).toBeLessThan(0.1);
  });
  it('shows every squirrel after a tap, one at a time when left alone, and one sleepy one in winter', () => {
    const top = (i: number, winter: boolean) => Math.max(...Array.from({ length: 160 }, (_, k) => squirrelUp(i, k * 0.05, 0, winter)));
    expect(BURROWS.map((_, i) => top(i, false) > 0.9)).toEqual(BURROWS.map(() => true));
    expect(BURROWS.map((_, i) => top(i, true) > 0.9)).toEqual(BURROWS.map((_, i) => i === 0));
    for (let c = 0; c < 60; c += 0.3) {
      expect(BURROWS.filter((_, i) => squirrelUp(i, null, c, false) > 0).length).toBeLessThanOrEqual(1);
      expect(BURROWS.filter((_, i) => squirrelUp(i, null, c, true) > 0).length).toBe(0);
    }
  });
  it('rattles the outhouse now and then by itself', () => {
    const shakes = Array.from({ length: 120 }, (_, k) => Math.abs(rattleAt(null, k * 0.05)));
    expect(Math.max(...shakes)).toBeGreaterThan(0.01);
    expect(shakes.filter((s) => s === 0).length).toBeGreaterThan(80);
  });
});

describe('rumours', () => {
  const ctx = { season: 'summer', weather: 'clear' } as const;
  it('has one for each place and drops one only now and then', () => {
    expect(Object.keys(RUMOURS).sort()).toEqual([...KEYS].sort());
    const said = Array.from({ length: 12 }, (_, n) => npcLine('farmer', n, { ...ctx, rumours: KEYS }));
    const all = Object.values(RUMOURS);
    const count = said.filter((l) => all.includes(l)).length;
    expect(count).toBeGreaterThanOrEqual(1);
    expect(count).toBeLessThanOrEqual(2);
    expect(all.includes(said[0])).toBe(false);
  });
  it('is only about places not found yet, and stops when all are found', () => {
    const only = Array.from({ length: 24 }, (_, n) => npcLine('cook', n, { ...ctx, rumours: ['outhouse'] }));
    expect(only.filter((l) => Object.values(RUMOURS).includes(l)).every((l) => l === RUMOURS.outhouse)).toBe(true);
    const none = Array.from({ length: 24 }, (_, n) => npcLine('cook', n, { ...ctx, rumours: [] }));
    expect(none.some((l) => Object.values(RUMOURS).includes(l))).toBe(false);
  });
});
