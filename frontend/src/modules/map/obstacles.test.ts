import { describe, expect, it } from 'vitest';
import { Obstacles, separate, type Body } from './obstacles';
import type { Vec2 } from './scene';

const everywhere = () => true;

/** Every leg of a route, starting at `from`, stays open. */
function routeOpen(o: Obstacles, from: Vec2, route: Vec2[]): boolean {
  let cur = from;
  for (const p of route) {
    if (!o.clear(cur, p)) return false;
    cur = p;
  }
  return true;
}

describe('Obstacles', () => {
  it('walks straight when nothing is in the way', () => {
    const o = new Obstacles(everywhere).addFootprint({ x: 0, z: 10, hx: 1, hz: 1, rotation: 0 });
    expect(o.path([-5, 0], [5, 0])).toEqual([[5, 0]]);
  });

  it('goes around a house instead of through it', () => {
    const o = new Obstacles(everywhere).addFootprint({ x: 0, z: 0, hx: 1.5, hz: 1.5, rotation: 0.4 });
    expect(o.clear([-5, 0], [5, 0])).toBe(false);
    const route = o.path([-5, 0], [5, 0])!;
    expect(route.length).toBeGreaterThan(1);
    expect(route[route.length - 1]).toEqual([5, 0]);
    expect(routeOpen(o, [-5, 0], route)).toBe(true);
    // Straightened: a handful of corners, not a cell-by-cell staircase.
    expect(route.length).toBeLessThanOrEqual(4);
  });

  it('keeps a body clear of the footprint edge (padding) and respects rotation', () => {
    const o = new Obstacles(everywhere).addFootprint({ x: 0, z: 0, hx: 2, hz: 0.5, rotation: Math.PI / 2 });
    // Turned a quarter: long along z now.
    expect(o.open(0, 1.9)).toBe(false);
    expect(o.open(1.9, 0)).toBe(true);
    // Padding (0.2) on the half depth (0.5), on half-unit cells.
    expect(o.open(0.3, 0)).toBe(false);
    expect(o.open(1.1, 0)).toBe(true);
  });

  it('moves a goal inside a footprint to the nearest open spot', () => {
    const o = new Obstacles(everywhere).addFootprint({ x: 0, z: 0, hx: 1, hz: 1, rotation: 0 });
    const route = o.path([-6, 0], [0, 0])!;
    const end = route[route.length - 1];
    expect(o.open(end[0], end[1])).toBe(true);
    expect(Math.hypot(end[0], end[1])).toBeLessThan(2.5);
  });

  it('finds a way through a gap in a long wall', () => {
    const o = new Obstacles(everywhere);
    o.addFootprint({ x: -6, z: 0, hx: 5, hz: 0.3, rotation: 0 }).addFootprint({ x: 6, z: 0, hx: 5, hz: 0.3, rotation: 0 });
    const route = o.path([3, -5], [3, 5])!;
    expect(routeOpen(o, [3, -5], route)).toBe(true);
    // Through the gap at x ≈ 0.
    expect(route.some((p) => Math.abs(p[0]) < 1.2)).toBe(true);
  });

  it('wades a river where it is narrowest, and never stops in it', () => {
    // A river along x = 0: 6 wide, except a narrow stretch (2 wide) at z = 10..12.
    const o = new Obstacles((x, z) => Math.abs(x) > (z > 10 && z < 12 ? 1 : 3));
    expect(o.open(0, 0)).toBe(false);
    const route = o.path([-5, 0], [5, 0])!;
    expect(route[route.length - 1]).toEqual([5, 0]);
    // Crosses at the narrow stretch rather than straight through the wide water.
    const crossing = route.filter((p) => Math.abs(p[0]) < 4);
    expect(crossing.length).toBeGreaterThan(0);
    expect(crossing.every((p) => p[1] > 8 && p[1] < 14)).toBe(true);
  });

  it('walks up to a wall that cuts the goal off, or gives up (null) when the goal is far beyond it', () => {
    const o = new Obstacles(everywhere);
    o.addFootprint({ x: 0, z: 0, hx: 0.3, hz: 150, rotation: 0 });
    const near = o.path([-5, 0], [5, 0])!;
    expect(near[near.length - 1][0]).toBeLessThan(0);
    expect(o.path([-5, 0], [20, 0])).toBeNull();
  });

  it('walks to the nearest reachable spot when the goal is boxed in', () => {
    // A ring of trees round (10, 0): no way in.
    const o = new Obstacles(everywhere);
    for (let k = 0; k < 16; k++) o.addDisc({ x: 10 + Math.cos((k / 16) * Math.PI * 2) * 2, z: Math.sin((k / 16) * Math.PI * 2) * 2, r: 0.5 }, 0.2);
    const route = o.path([-5, 0], [10, 0])!;
    expect(route).not.toBeNull();
    expect(routeOpen(o, [-5, 0], route)).toBe(true);
    const end = route[route.length - 1];
    expect(Math.hypot(end[0] - 10, end[1])).toBeLessThan(4);
  });

  it('cannot cut a corner diagonally between two touching footprints', () => {
    const o = new Obstacles(everywhere);
    o.addDisc({ x: 0, z: 0, r: 0.5 }, 0).addDisc({ x: 1, z: 1, r: 0.5 }, 0);
    const route = o.path([2, -1], [-1, 2])!;
    expect(routeOpen(o, [2, -1], route)).toBe(true);
  });
});

describe('separate', () => {
  it('parts two bodies standing on the same spot', () => {
    const bodies: Body[] = [
      { x: 1, z: 1, r: 0.25 },
      { x: 1, z: 1, r: 0.25 },
    ];
    separate(bodies, everywhere);
    expect(Math.hypot(bodies[0].x - bodies[1].x, bodies[0].z - bodies[1].z)).toBeCloseTo(0.5, 5);
  });

  it('moves only the free body when the other is working at its spot', () => {
    const bodies: Body[] = [
      { x: 0, z: 0, r: 0.3, fixed: true },
      { x: 0.2, z: 0, r: 0.3 },
    ];
    separate(bodies, everywhere);
    expect(bodies[0]).toMatchObject({ x: 0, z: 0 });
    expect(bodies[1].x).toBeCloseTo(0.6, 5);
  });

  it('never pushes a body into a closed spot', () => {
    const bodies: Body[] = [
      { x: 0, z: 0, r: 0.3 },
      { x: 0.1, z: 0, r: 0.3 },
    ];
    separate(bodies, (x) => x > -0.05);
    expect(bodies[0].x).toBe(0);
    expect(bodies[1].x).toBeGreaterThan(0.1);
  });

  it('leaves bodies far apart alone', () => {
    const bodies: Body[] = [
      { x: 0, z: 0, r: 0.3 },
      { x: 5, z: 0, r: 0.3 },
    ];
    separate(bodies, everywhere);
    expect(bodies).toEqual([
      { x: 0, z: 0, r: 0.3 },
      { x: 5, z: 0, r: 0.3 },
    ]);
  });
});
