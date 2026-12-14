import { describe, expect, it } from 'vitest';
import meta from './terrain/terrain.json';
import { naturalGround, terrainLoaded, waterSurface } from './terrain';
import { buildTerrainGeometry, buildWaterGeometry } from './terrainMesh';
import { bankDistance, CITY_HALF, groundHeight, MESH_LINES, meshVertexHeight, TERRAIN_SIZE, terrainHeight, waterLevel } from './scene';

describe('terrain data (real elevation, requirement v2.5 §4.1)', () => {
  it('is loaded and credits its source', () => {
    expect(terrainLoaded()).toBe(true);
    expect(meta.about).toContain('Terrain Tiles on AWS');
    expect(meta.about).toContain('Open Government Licence');
  });
  it('rises to the west (foothills) and falls to the east (prairie), as Calgary does', () => {
    const west = [-600, -300, 0, 300, 600].map((z) => naturalGround(-680, z));
    const east = [-600, -300, 0, 300, 600].map((z) => naturalGround(680, z));
    const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(avg(west) - avg(east)).toBeGreaterThan(8);
  });
  it('puts the Bow valley below the land around it', () => {
    let z = 0;
    while (bankDistance(0, z) >= 0) z -= 1;
    // North of the Bow the land climbs toward the escarpment.
    expect(naturalGround(0, z - 60)).toBeGreaterThan(naturalGround(0, z) + 1);
  });
});

describe('one terrain and one water surface', () => {
  it('has no step at the edge of the fine grid (no seam around the fort)', () => {
    let checked = 0;
    for (let t = -150; t <= 150; t += 2) {
      for (const [x, z, dx, dz] of [
        [150, t, 1, 0],
        [-150, t, -1, 0],
        [t, 150, 0, 1],
        [t, -150, 0, -1],
      ] as const) {
        if (bankDistance(x, z) < 6) continue;
        // One unit across the edge, on dry land: no step (a slope that steep would be a cliff).
        expect(Math.abs(terrainHeight(x + dx * 0.5, z + dz * 0.5) - terrainHeight(x - dx * 0.5, z - dz * 0.5))).toBeLessThan(0.5);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(300);
  });
  it('keeps the river water above its bed and the dry land above the water', () => {
    let wet = 0;
    let dry = 0;
    let below = 0;
    for (let x = -140; x <= 140; x += 3)
      for (let z = -140; z <= 140; z += 3) {
        const d = bankDistance(x, z);
        if (d < -2) {
          expect(terrainHeight(x, z)).toBeLessThan(waterSurface(x, z) - 0.3);
          wet++;
        } else if (d > 1.5 && d < 4) {
          dry++;
          if (terrainHeight(x, z) <= waterLevel(x, z)) below++;
        }
      }
    expect(wet).toBeGreaterThan(100);
    expect(dry).toBeGreaterThan(300);
    // Where two waters of different levels lie close together (a pond beside the river) the bank
    // can sit a little under the higher one's surface; that water is not drawn there.
    expect(below / dry).toBeLessThan(0.03);
  });
  it('builds one mesh over the whole map, fine across the fort square', () => {
    expect(MESH_LINES[0]).toBe(-CITY_HALF);
    expect(MESH_LINES[MESH_LINES.length - 1]).toBe(CITY_HALF);
    expect(MESH_LINES).toContain(-TERRAIN_SIZE / 2);
    expect(MESH_LINES).toContain(TERRAIN_SIZE / 2);
    for (let i = 1; i < MESH_LINES.length; i++) expect(MESH_LINES[i]).toBeGreaterThan(MESH_LINES[i - 1]);
    const { geometry, kind } = buildTerrainGeometry();
    const faces = geometry.attributes.position.count / 3;
    expect(faces).toBe(kind.length);
    // Phone budget: one mesh of at most about 180k triangles.
    expect(faces).toBeLessThan(180_000);
  });
  it('draws the water on the same grid, never under the drawn ground', () => {
    const g = buildWaterGeometry();
    const p = g.attributes.position;
    const n = MESH_LINES.length;
    expect(p.count).toBe(n * n);
    // Shaded as flat water everywhere.
    const nm = g.attributes.normal;
    for (let k = 0; k < nm.count; k += 97) expect([nm.getX(k), nm.getY(k), nm.getZ(k)]).toEqual([0, 1, 0]);
    // Only the triangles near the water are kept.
    expect(g.index!.count / 3).toBeLessThan((n - 1) * (n - 1) * 2 * 0.3);
    for (let k = 0; k < p.count; k += 7) {
      const i = k % n;
      const j = Math.floor(k / n);
      expect(p.getY(k)).toBeGreaterThan(meshVertexHeight(i, j));
    }
  });
  it('reads the drawn ground off the same triangles', () => {
    for (const [x, z] of [[0.3, 0.7], [-149, 33], [151, -12.5], [400, 400], [-719, 719]] as const) {
      const h = groundHeight(x, z);
      expect(Number.isFinite(h)).toBe(true);
    }
    // At a mesh vertex the drawn ground equals the terrain there.
    expect(groundHeight(MESH_LINES[200], MESH_LINES[100])).toBeCloseTo(terrainHeight(MESH_LINES[200], MESH_LINES[100]), 4);
  });
});

describe('river banks', () => {
  it('meet the water exactly at the drawn edge and slope smoothly into the bed', () => {
    // The Bow's south bank north of the fort: find deep water, then walk back to its edge.
    let z = 0;
    while (bankDistance(0, z) > -2) z -= 0.5;
    while (bankDistance(0, z + 0.1) < 0) z += 0.1;
    // At the edge the ground is at the water level.
    expect(Math.abs(terrainHeight(0, z) - waterLevel(0, z))).toBeLessThan(0.1);
    // Going into the river it only goes down (no ridges or steps).
    let prev = terrainHeight(0, z);
    for (let k = 1; k < 10; k++) {
      const h = terrainHeight(0, z - k * 0.2);
      if (bankDistance(0, z - k * 0.2) > 0) break;
      expect(h).toBeLessThanOrEqual(prev + 0.02);
      prev = h;
    }
  });
});

describe('water mesh coverage', () => {
  it('keeps every cell the drawn water touches when given the mask (thin creeks too)', () => {
    // A synthetic creek: one unit wide, diagonal, far out where the cells are coarse.
    const wet = (x: number, z: number) => Math.abs(x - z - 300) < 0.7 && x > 300 && x < 600;
    const g = buildWaterGeometry(wet);
    const n = MESH_LINES.length;
    const idx = g.index!;
    const kept = new Set<string>();
    for (let t = 0; t < idx.count; t += 3) {
      const ks = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      kept.add(`${Math.min(...ks.map((k) => k % n))},${Math.min(...ks.map((k) => Math.floor(k / n)))}`);
    }
    for (let x = 310; x < 590; x += 1.7) {
      const z = x - 300;
      let i = 0;
      while (MESH_LINES[i + 1] <= x) i++;
      let j = 0;
      while (MESH_LINES[j + 1] <= z) j++;
      expect(kept.has(`${i},${j}`), `${x},${z}`).toBe(true);
    }
    expect(kept.size).toBeLessThan(400);
  });

  it('covers every point of the drawn water', () => {
    const g = buildWaterGeometry();
    const n = MESH_LINES.length;
    const kept = new Set<number>();
    const idx = g.index!;
    for (let t = 0; t < idx.count; t += 3) {
      // Mark the cell of each kept triangle by its lowest corner.
      const ii = Math.min(idx.getX(t) % n, idx.getX(t + 1) % n, idx.getX(t + 2) % n);
      const jj = Math.min(Math.floor(idx.getX(t) / n), Math.floor(idx.getX(t + 1) / n), Math.floor(idx.getX(t + 2) / n));
      kept.add(jj * n + ii);
    }
    let wet = 0;
    for (let x = -715; x <= 715; x += 3.3)
      for (let z = -715; z <= 715; z += 3.3) {
        if (bankDistance(x, z) >= 0) continue;
        wet++;
        let i = 0;
        while (MESH_LINES[i + 1] <= x) i++;
        let j = 0;
        while (MESH_LINES[j + 1] <= z) j++;
        expect(kept.has(j * n + i), `${x},${z}`).toBe(true);
      }
    expect(wet).toBeGreaterThan(500);
  });
});

describe('water flow (downstream distance, M8)', () => {
  const wetBelow = (x: number, from: number, to: number) => {
    for (let z = from; from < to ? z < to : z > to; z += from < to ? 0.5 : -0.5) if (bankDistance(x, z) < -1.5) return z;
    return NaN;
  };
  it('runs the Bow east past the fort, downstream', async () => {
    const { waterFlow } = await import('./terrainMesh');
    for (const x of [-120, -40, 60]) {
      const z = wetBelow(x, 0, -150);
      expect(Number.isNaN(z), `${x}`).toBe(false);
      const [dx, , s] = waterFlow(x, z);
      expect(dx, `${x},${z}`).toBeGreaterThan(0.3);
      expect(s).toBeGreaterThan(0.5);
    }
  });
  it('runs the Elbow north into the Bow by the fort', async () => {
    const { waterFlow } = await import('./terrainMesh');
    for (const z of [30, 60]) {
      let x = -150;
      while (bankDistance(x, z) >= -1 && x < 60) x += 0.5;
      const [, dz] = waterFlow(x, z);
      expect(dz, `${x},${z}`).toBeLessThan(-0.3);
    }
  });
  it('keeps land and ponds that do not reach the river still', async () => {
    const { waterFlow } = await import('./terrainMesh');
    expect(waterFlow(0, 0)).toEqual([0, 0, 0]);
  });
});
