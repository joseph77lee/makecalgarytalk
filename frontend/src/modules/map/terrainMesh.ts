/**
 * The one terrain mesh and the one water mesh of the map (requirement v2.5 §4.1; PLAN M7C). Both
 * use the same grid (MESH_LINES) and the same triangle split, so the water never hides under the
 * ground and there is no seam anywhere.
 */
import * as THREE from 'three';
import { bankDistance, CITY_HALF, MESH_LINES, meshVertexHeight, TERRAIN_SIZE, waterLevel } from './scene';
import { waterDownstream } from './terrain';

/** Lakes: water deeper than this many units from the bank is still (no flow). */
const STILL_FROM = 3;
const STILL_FULL = 8;

/**
 * The water's flow at a point: the way the distance downstream (along the water to where the Bow
 * leaves the city, terrain data) falls, so tributaries flow into the Bow and the Bow flows on;
 * strength 1 in rivers and creeks, fading to 0 in the middle of lakes. Returns [dx, dz, strength].
 */
export function waterFlow(x: number, z: number): [number, number, number] {
  const here = waterDownstream(x, z);
  if (here === null) return [0, 0, 0];
  const step = Math.max(Math.abs(x), Math.abs(z)) < TERRAIN_SIZE / 2 ? 1.6 : 6;
  let gx = 0;
  let gz = 0;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const d = waterDownstream(x + dx * step, z + dz * step);
    if (d === null) continue;
    gx += dx * (d - here);
    gz += dz * (d - here);
  }
  const len = Math.hypot(gx, gz);
  if (len < 1e-6) return [0, 0, 0];
  const depth = -bankDistance(x, z);
  const strength = 1 - Math.min(1, Math.max(0, (depth - STILL_FROM) / (STILL_FULL - STILL_FROM)));
  return [-gx / len, -gz / len, strength];
}

/** Within this many units of the bank the water shows a light shore band. */
const SHORE_BAND = 1.4;

/** Face kinds, matching the colour order of GROUND in scene.ts. */
export const KIND = { grass: 0, slope: 1, bank: 2, bed: 4 } as const;

/** The water stays at least this far above the ground wherever it is drawn. */
const WATER_CLEAR = 0.05;

/** Each cell split a-b-d / b-c-d (a = (i,j), b = (i,j+1), c = (i+1,j+1), d = (i+1,j)), as groundHeight assumes. */
function forEachTriangle(visit: (corners: [number, number][], cell: number) => void): void {
  const n = MESH_LINES.length;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const cell = j * (n - 1) + i;
      visit(
        [
          [i, j],
          [i, j + 1],
          [i + 1, j],
        ],
        cell,
      );
      visit(
        [
          [i, j + 1],
          [i + 1, j + 1],
          [i + 1, j],
        ],
        cell,
      );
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
    // River bed only in and right by the water inside the fort square (beyond it the ground is not
    // carved, and far land can lie below a distant pond's level).
    const inner = Math.max(Math.abs(x), Math.abs(z)) < TERRAIN_SIZE / 2;
    // Bed colour only well under the water: faces at the edge poke out between the mesh's cells and
    // the mask's smooth edge, and a dark bed there drew a saw-tooth along every bank.
    kind[f] = inner && bank < -0.8 && y < surface - 0.12 ? KIND.bed : bank < 2.5 && y < surface + 0.3 ? KIND.bank : Math.abs(up) < 0.9 ? KIND.slope : KIND.grass;
    // Per-face colour jitter from a hash (a plain sine of the position makes stripes on a regular grid).
    // Subtle (±2%, the showcase's new ground, tab 1): a stronger jitter read as a checkerboard.
    const hsh = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    jitter[f] = 0.98 + (hsh - Math.floor(hsh)) * 0.04;
    f++;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
  geometry.computeVertexNormals();
  return { geometry, kind, jitter };
}

/**
 * The water: one indexed surface over the whole map at the water level (lifted wherever the
 * drawn ground would poke through), with uv for the water mask (water.png: row 0 is the north edge).
 */
export function buildWaterGeometry(wet?: (x: number, z: number) => boolean): THREE.BufferGeometry {
  const n = MESH_LINES.length;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = MESH_LINES[i];
      const z = MESH_LINES[j];
      const k = j * n + i;
      pos[k * 3] = x;
      // Never under the drawn ground: beyond the fort square the ground is not carved (the
      // compressed rivers are narrower than its cells), and at the square's edge the carved and
      // uncarved ground meet; inside it the carved bed keeps the water level.
      pos[k * 3 + 1] = Math.max(waterLevel(x, z), meshVertexHeight(i, j) + WATER_CLEAR);
      pos[k * 3 + 2] = z;
      uv[k * 2] = (x + CITY_HALF) / (CITY_HALF * 2);
      uv[k * 2 + 1] = 1 - (z + CITY_HALF) / (CITY_HALF * 2);
    }
  }
  // Only the cells the drawn water touches (a few per cent of the grid): read from the mask itself
  // when it is given (a creek narrower than a coarse cell still counts), else near the edge distance.
  const keep = new Uint8Array((n - 1) * (n - 1));
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const [x0, x1, z0, z1] = [MESH_LINES[i], MESH_LINES[i + 1], MESH_LINES[j], MESH_LINES[j + 1]];
      let hit = false;
      if (wet) {
        // Sample across the cell and a little past it: every half unit in the fine cells, every unit
        // in the coarse ones (a creek is drawn at least 2 mask pixels, about 1.4 units, wide).
        const step = x1 - x0 > 3 ? 1 : 0.5;
        for (let z = z0 - step; z <= z1 + step && !hit; z += step) for (let x = x0 - step; x <= x1 + step && !hit; x += step) hit = wet(x, z);
      } else {
        hit = bankDistance((x0 + x1) / 2, (z0 + z1) / 2) < Math.max(x1 - x0, z1 - z0) + 1;
      }
      keep[j * (n - 1) + i] = hit ? 1 : 0;
    }
  }
  const index: number[] = [];
  forEachTriangle((corners, cell) => {
    if (keep[cell]) for (const [i, j] of corners) index.push(j * n + i);
  });
  // Per-vertex flow (aFlow: direction xz and strength) and shore closeness (aShore) for the water
  // shader, only where water is drawn.
  const flow = new Float32Array(n * n * 3);
  const shore = new Float32Array(n * n);
  const used = new Uint8Array(n * n);
  for (const k of index) used[k] = 1;
  for (let k = 0; k < n * n; k++) {
    if (!used[k]) continue;
    const x = pos[k * 3];
    const z = pos[k * 3 + 2];
    const [fx, fz, fs] = waterFlow(x, z);
    flow[k * 3] = fx;
    flow[k * 3 + 1] = fz;
    flow[k * 3 + 2] = fs;
    shore[k] = Math.max(0, 1 - Math.abs(bankDistance(x, z)) / SHORE_BAND);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('aFlow', new THREE.BufferAttribute(flow, 3));
  geometry.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
  geometry.setIndex(index);
  // Normals straight up: where the water is lifted over uneven ground its triangles tilt a little,
  // and their own normals shaded lakes and wide rivers in stripes.
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * n * 3).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  return geometry;
}
