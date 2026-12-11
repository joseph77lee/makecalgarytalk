/**
 * The one terrain mesh and the one water mesh of the map (requirement v2.5 §4.1; PLAN M7C). Both
 * use the same grid (MESH_LINES) and the same triangle split, so the water never hides under the
 * ground and there is no seam anywhere.
 */
import * as THREE from 'three';
import { bankDistance, CITY_HALF, MESH_LINES, meshVertexHeight, TERRAIN_SIZE, waterLevel } from './scene';

/** Face kinds, matching the colour order of GROUND in scene.ts. */
export const KIND = { grass: 0, slope: 1, bank: 2, bed: 4 } as const;

/** The water stays at least this far above the ground wherever it is drawn. */
const WATER_CLEAR = 0.05;

/** Each cell split a-b-d / b-c-d (a = (i,j), b = (i,j+1), c = (i+1,j+1), d = (i+1,j)), as groundHeight assumes. */
function forEachTriangle(visit: (corners: [number, number][]) => void): void {
  const n = MESH_LINES.length;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      visit([
        [i, j],
        [i, j + 1],
        [i + 1, j],
      ]);
      visit([
        [i, j + 1],
        [i + 1, j + 1],
        [i + 1, j],
      ]);
    }
  }
}

export interface TerrainGeometry {
  geometry: THREE.BufferGeometry;
  /** One kind per face (KIND). */
  kind: Uint8Array;
  /** Colour jitter per face. */
  jitter: Float32Array;
}

/** The ground: flat-shaded, non-indexed (one colour per face), heights from meshVertexHeight. */
export function buildTerrainGeometry(): TerrainGeometry {
  const n = MESH_LINES.length;
  const faces = (n - 1) * (n - 1) * 2;
  const pos = new Float32Array(faces * 9);
  const kind = new Uint8Array(faces);
  const jitter = new Float32Array(faces);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let f = 0;
  forEachTriangle((corners) => {
    corners.forEach(([i, j], k) => {
      pos[f * 9 + k * 3] = MESH_LINES[i];
      pos[f * 9 + k * 3 + 1] = meshVertexHeight(i, j);
      pos[f * 9 + k * 3 + 2] = MESH_LINES[j];
    });
    a.fromArray(pos, f * 9);
    b.fromArray(pos, f * 9 + 3);
    c.fromArray(pos, f * 9 + 6);
    const x = (a.x + b.x + c.x) / 3;
    const y = (a.y + b.y + c.y) / 3;
    const z = (a.z + b.z + c.z) / 3;
    // Face normal's upward part: steep faces (valley sides, hills) get the slope colour.
    const up = b.sub(a).cross(c.sub(a)).normalize().y;
    const surface = waterLevel(x, z);
    const bank = bankDistance(x, z);
    // River bed only in and right by the water (far land can lie below a distant pond's level).
    kind[f] = bank < 0.5 && y < surface - 0.12 ? KIND.bed : bank < 2.5 && y < surface + 0.3 ? KIND.bank : Math.abs(up) < 0.9 ? KIND.slope : KIND.grass;
    // Per-face colour jitter from a hash (a plain sine of the position makes stripes on a regular grid).
    const hsh = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    jitter[f] = 0.92 + (hsh - Math.floor(hsh)) * 0.16;
    f++;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
  geometry.computeVertexNormals();
  return { geometry, kind, jitter };
}

/**
 * The water: one indexed surface over the whole map at the water level (beyond the fort square
 * lifted wherever the coarse ground would poke through), with uv for the water mask (water.png: row 0 is the north edge).
 */
export function buildWaterGeometry(): THREE.BufferGeometry {
  const n = MESH_LINES.length;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = MESH_LINES[i];
      const z = MESH_LINES[j];
      const k = j * n + i;
      pos[k * 3] = x;
      // Beyond the fort square the coarse mesh cannot carve the narrow (compressed) rivers, so the
      // water is lifted over the ground there; inside it the banks are carved and it stays level.
      const outer = Math.max(Math.abs(x), Math.abs(z)) > TERRAIN_SIZE / 2;
      pos[k * 3 + 1] = outer ? Math.max(waterLevel(x, z), meshVertexHeight(i, j) + WATER_CLEAR) : waterLevel(x, z);
      pos[k * 3 + 2] = z;
      uv[k * 2] = (x + CITY_HALF) / (CITY_HALF * 2);
      uv[k * 2 + 1] = 1 - (z + CITY_HALF) / (CITY_HALF * 2);
    }
  }
  // Only the triangles at or near the water (the mask decides the exact edge): a few per cent of the grid.
  const near = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const cell = Math.max(MESH_LINES[Math.min(n - 1, i + 1)] - MESH_LINES[i], MESH_LINES[Math.min(n - 1, j + 1)] - MESH_LINES[j]);
      near[j * n + i] = bankDistance(MESH_LINES[i], MESH_LINES[j]) < cell * 1.5 + 1 ? 1 : 0;
    }
  }
  const index: number[] = [];
  forEachTriangle((corners) => {
    if (corners.some(([i, j]) => near[j * n + i])) for (const [i, j] of corners) index.push(j * n + i);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
