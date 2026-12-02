import { Html, MapControls, OrthographicCamera } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BufferAttribute, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Shape, ShapeGeometry, Vector2, type BufferGeometry, type Group, type OrthographicCamera as OrthoCam } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, type BoxPart } from '../assets/boxes';
import { observationTower } from '../assets/voxel/uniqueLandmarksThree';
import { BoxBatch } from '../scene/BoxBatch';
import { useHtmlPortal } from '../scene/htmlPortal';

/**
 * DRAFT 2 (dev only, `?map3d`): the World Map as a diorama of Calgary (operator idea 2026-12-02).
 * Every community is its own raised piece of land cut from its real boundary, with earth cliffs,
 * a grass lip and a thin gap to its neighbours; lived-in pieces are green and grow houses and trees
 * with their level, the rest is bare sand, and clouds drift over the unexplored ones. Pins show
 * "LV · residents" or "?", my community glows orange. Nose Hill, the rivers, downtown with the
 * Calgary Tower, the Saddledome, the airport, the CTrain with a train and the Rockies are always
 * there. Statuses and residents are made up for the picture.
 */

const U = 250; // metres per unit

interface Community {
  code: string;
  name: string;
  label: [number, number];
  rings: number[][];
}
interface Shapes {
  width: number;
  height: number;
  communities: Community[];
  ctrain?: { lines: { line: string; colour: string; points: number[] }[] };
}
interface Extra {
  water: { ring: number[] }[];
  landmarks: { key: string; name: string; at: [number, number] }[];
}
type View = { zoom: number; x: number; z: number };
type CameraApi = { zoomBy: (f: number) => void; goTo: (x: number, z: number) => void };

/** Made-up statuses for the picture: level 1–4 and residents. */
const LIVED: Record<string, [number, number]> = {
  MAH: [3, 12], AUB: [2, 8], CRA: [1, 3], VAR: [2, 9], BOW: [3, 14], HIL: [3, 11], SSD: [2, 6], TUX: [1, 2], EVN: [2, 5], PAN: [1, 3], SAD: [1, 2],
  LKB: [3, 10], SIL: [1, 4], ROY: [2, 7], BLN: [2, 9], MIS: [2, 6], COP: [1, 3], SET: [1, 2], WIL: [2, 5], BRD: [3, 12], DNC: [4, 18], INL: [2, 6], EDG: [1, 3], MCT: [1, 2],
};
const MINE = 'MAH';

const TOP_LIVED = ['#8fd067', '#84c85e', '#9bd874', '#7fc35a'];
const TOP_EMPTY = ['#ead9a8', '#e6d3a0', '#eedfb2'];
const LIP_LIVED = '#6aa84f';
const LIP_EMPTY = '#cdb27a';
const SOIL = new Color('#b98b5e');
const SOIL_DARK = new Color('#7f5a3c');
const PLATE = '#a9d07f';
const WATER = '#5aaee6';
const ROOFS = ['#f4978e', '#b8a9e8', '#8ec5ea', '#f6d37a', '#f2a6c8'];

function hash(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}
function rnd(a: number, b = 0): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
}
function inRing(r: number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function ringArea(r: number[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!;
  return Math.abs(a / 2);
}
function centre(r: number[]): [number, number] {
  let cx = 0, cy = 0;
  for (let i = 0; i < r.length; i += 2) {
    cx += r[i]!;
    cy += r[i + 1]!;
  }
  return [cx / (r.length / 2), cy / (r.length / 2)];
}
function bounds(r: number[]): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    minX = Math.min(minX, r[i]!);
    maxX = Math.max(maxX, r[i]!);
    minY = Math.min(minY, r[i + 1]!);
    maxY = Math.max(maxY, r[i + 1]!);
  }
  return [minX, minY, maxX, maxY];
}

/** Height of each community's top (units): a little variety, lived-in ones a bit higher. */
function topOf(c: Community): number {
  return 0.5 + hash(c.code, 7) * 0.5 + (LIVED[c.code] ? 0.25 : 0);
}

interface World {
  pieces: BufferGeometry;
  /** community index of every triangle of `pieces` */
  triCommunity: Int16Array;
  water: BufferGeometry;
  edges: BoxPart[];
  mineEdge: BoxPart[];
  plate: BoxPart[];
  tops: number[];
}

function buildWorld(shapes: Shapes, extra: Extra): World {
  const tops = shapes.communities.map(topOf);
  const geos: BufferGeometry[] = [];
  const triOwner: number[] = [];
  const edges: BoxPart[] = [];
  const mineEdge: BoxPart[] = [];
  const BOTTOM = -0.6;
  shapes.communities.forEach((c, k) => {
    const h = tops[k]!;
    const lived = !!LIVED[c.code];
    const top = new Color(lived ? TOP_LIVED[Math.floor(hash(c.code, 3) * TOP_LIVED.length)]! : TOP_EMPTY[Math.floor(hash(c.code, 3) * TOP_EMPTY.length)]!);
    const lip = new Color(lived ? LIP_LIVED : LIP_EMPTY);
    for (const r of c.rings) {
      if (ringArea(r) < 20000) continue;
      // shrink towards the ring's centre for a thin gap to the neighbours (about 60 m)
      const [cx, cy] = centre(r);
      const radius = Math.sqrt(ringArea(r) / Math.PI);
      const f = Math.max(0.9, 1 - 60 / radius);
      const pts: Vector2[] = [];
      for (let i = 0; i < r.length; i += 2) pts.push(new Vector2((cx + (r[i]! - cx) * f) / U, (cy + (r[i + 1]! - cy) * f) / U));
      const depth = h - BOTTOM;
      const g = new ExtrudeGeometry(new Shape(pts), { depth, bevelEnabled: false, curveSegments: 1 });
      g.rotateX(Math.PI / 2);
      g.translate(0, h, 0);
      g.deleteAttribute('uv');
      // colours: the top in its status colour, the cliff a grass lip over earth getting darker downwards
      const pos = g.getAttribute('position');
      const colours = new Float32Array(pos.count * 3);
      const capEnd = g.groups[0] ? g.groups[0].count : 0;
      const tmp = new Color();
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        if (v < capEnd) tmp.copy(y > h - 0.01 ? top : SOIL_DARK);
        else if (y > h - 0.01) tmp.copy(lip);
        else tmp.copy(SOIL).lerp(SOIL_DARK, Math.min(1, (h - y) / depth));
        colours[v * 3] = tmp.r;
        colours[v * 3 + 1] = tmp.g;
        colours[v * 3 + 2] = tmp.b;
      }
      g.setAttribute('color', new BufferAttribute(colours, 3));
      g.clearGroups();
      geos.push(g);
      for (let t = 0; t < pos.count / 3; t++) triOwner.push(k);
      // top edge: a thin light rim; my community's rim glows orange
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.01) continue;
        const rot: [number, number, number] = [0, -Math.atan2(b.y - a.y, b.x - a.x), 0];
        const mid: [number, number, number] = [(a.x + b.x) / 2, h + 0.02, (a.y + b.y) / 2];
        if (c.code === MINE) mineEdge.push({ layer: 'glow', p: mid, s: [len + 0.08, 0.08, 0.14], c: '#ff8a2a', r: rot });
        else edges.push({ layer: 'solid', p: mid, s: [len + 0.04, 0.03, 0.05], c: lived ? '#d9f3c4' : '#f6ecd0', r: rot });
      }
    }
  });
  const pieces = mergeGeometries(geos)!;
  pieces.computeBoundingSphere();

  // the land between communities (parks, industry, valleys): a low plate from a 250 m grid
  const cols = Math.ceil(shapes.width / U), rows = Math.ceil(shapes.height / U);
  const owner = new Int16Array(cols * rows).fill(-1);
  shapes.communities.forEach((c, k) => {
    for (const r of c.rings) {
      const [minX, minY, maxX, maxY] = bounds(r);
      for (let row = Math.floor(minY / U); row <= Math.floor(maxY / U); row++)
        for (let col = Math.floor(minX / U); col <= Math.floor(maxX / U); col++)
          if (col >= 0 && row >= 0 && col < cols && row < rows && inRing(r, (col + 0.5) * U, (row + 0.5) * U)) owner[row * cols + col] = k;
    }
  });
  const outside = new Uint8Array(cols * rows);
  const stack: number[] = [];
  for (let col = 0; col < cols; col++) stack.push(col, (rows - 1) * cols + col);
  for (let row = 0; row < rows; row++) stack.push(row * cols, row * cols + cols - 1);
  while (stack.length) {
    const i = stack.pop()!;
    if (outside[i] || owner[i]! >= 0) continue;
    outside[i] = 1;
    const col = i % cols, row = (i / cols) | 0;
    if (col > 0) stack.push(i - 1);
    if (col < cols - 1) stack.push(i + 1);
    if (row > 0) stack.push(i - cols);
    if (row < rows - 1) stack.push(i + cols);
  }
  const land = (col: number, row: number) => col >= 0 && row >= 0 && col < cols && row < rows && !outside[row * cols + col];
  const plate: BoxPart[] = [];
  for (let row = 0; row < rows; row++) {
    let start = -1;
    for (let col = 0; col <= cols; col++) {
      const on = col < cols && land(col, row);
      if (on && start < 0) start = col;
      if (!on && start >= 0) {
        plate.push(box('solid', (start + col) / 2, -0.4, row + 0.5, col - start, 0.4, 1, PLATE));
        start = -1;
      }
    }
  }
  // cliffs under the plate's edge
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      if (!land(col, row)) continue;
      if (land(col + 1, row) && land(col - 1, row) && land(col, row + 1) && land(col, row - 1)) continue;
      plate.push(box('solid', col + 0.5, -2.4, row + 0.5, 1, 2.0, 1, '#9c7350'), box('solid', col + 0.5, -3.6, row + 0.5, 0.92, 1.2, 0.92, '#7f5a3c'));
    }

  // water on top of whichever land it lies in
  const waterGeos: BufferGeometry[] = [];
  for (const w of extra.water) {
    const [cx, cy] = centre(w.ring);
    const k = shapes.communities.findIndex((c) => c.rings.some((r) => inRing(r, cx, cy)));
    // only water lying in a community (river pieces running on outside the city are left out)
    if (k < 0) continue;
    const y = tops[k]! + 0.03;
    const pts: Vector2[] = [];
    for (let i = 0; i < w.ring.length; i += 2) pts.push(new Vector2(w.ring[i]! / U, w.ring[i + 1]! / U));
    const g = new ShapeGeometry(new Shape(pts), 1);
    g.rotateX(Math.PI / 2);
    g.translate(0, y, 0);
    g.deleteAttribute('uv');
    waterGeos.push(g);
  }
  const water = mergeGeometries(waterGeos)!;
  return { pieces, triCommunity: Int16Array.from(triOwner), water, edges, mineEdge, plate, tops };
}

/** Random points inside a community's biggest ring, away from its edge (for houses and trees). */
function pointsIn(c: Community, n: number, salt: number): [number, number][] {
  const out: [number, number][] = [];
  const r = c.rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
  const [minX, minY, maxX, maxY] = bounds(r);
  for (let t = 0; t < n * 8 && out.length < n; t++) {
    const x = minX + rnd(salt, t) * (maxX - minX), y = minY + rnd(salt + 17, t) * (maxY - minY);
    if (inRing(r, x, y) && inRing(r, x + 90, y) && inRing(r, x - 90, y) && inRing(r, x, y + 90) && inRing(r, x, y - 90)) out.push([x / U, y / U]);
  }
  return out;
}

function decorations(shapes: Shapes, extra: Extra, tops: number[]): BoxPart[] {
  const out: BoxPart[] = [];
  const tree = (x: number, z: number, y: number, n: number, big = 1) => {
    out.push(box('solid', x, y, z, 0.1 * big, 0.28 * big, 0.1 * big, '#8b6a4b'));
    out.push(box('solid', x, y + 0.28 * big, z, 0.5 * big, 0.42 * big, 0.5 * big, ['#5fae4e', '#4f9a5a', '#6fbf5a'][n % 3]!));
    out.push(box('solid', x, y + 0.7 * big, z, 0.3 * big, 0.25 * big, 0.3 * big, ['#6fbf5a', '#5fae4e', '#7cc865'][n % 3]!));
  };
  const house = (x: number, z: number, y: number, n: number) => {
    out.push(box('solid', x, y, z, 0.5, 0.36, 0.44, '#fbf3e4'));
    out.push(box('solid', x, y + 0.36, z, 0.6, 0.12, 0.54, ROOFS[n % ROOFS.length]!));
    out.push(box('solid', x, y + 0.48, z, 0.36, 0.1, 0.54, ROOFS[n % ROOFS.length]!));
    out.push(box('glow', x + 0.12, y + 0.12, z + 0.225, 0.1, 0.1, 0.01, '#ffe2a0'));
  };
  shapes.communities.forEach((c, k) => {
    const s = LIVED[c.code];
    const h = tops[k]!;
    if (s) {
      const [level] = s;
      pointsIn(c, 4 + level * 5, k * 13).forEach(([x, z], i) => house(x, z, h, i + k));
      pointsIn(c, 3 + level * 4, k * 29 + 5).forEach(([x, z], i) => tree(x, z, h, i));
    } else {
      // bare land: a lone tree and a rock
      pointsIn(c, 2, k * 7 + 3).forEach(([x, z], i) => {
        if (i === 0) tree(x, z, h, k, 0.8);
        else out.push(box('solid', x, h, z, 0.3, 0.16, 0.24, '#b9b2a4'));
      });
    }
  });
  // downtown towers
  const dncK = shapes.communities.findIndex((c) => c.code === 'DNC');
  if (dncK >= 0) {
    const c = shapes.communities[dncK]!;
    const h = tops[dncK]!;
    pointsIn(c, 26, 991).forEach(([x, z], j) => {
      const tall = 1.6 + rnd(j, 3) * 4.5;
      const col = ['#a9c3dd', '#c8d3df', '#e6d3b3', '#9fb7cf', '#d9a679'][j % 5]!;
      out.push(box('solid', x, h, z, 0.7, tall, 0.7, col), box('glow', x, h + tall * 0.6, z + 0.351, 0.5, tall * 0.25, 0.01, '#dff1ff'));
    });
  }
  // Saddledome
  const sd = extra.landmarks.find((l) => l.key === 'saddledome');
  if (sd) {
    const k = shapes.communities.findIndex((c) => c.rings.some((r) => inRing(r, sd.at[0], sd.at[1])));
    const h = k >= 0 ? tops[k]! : 0;
    const [x, z] = [sd.at[0] / U, sd.at[1] / U];
    out.push(box('solid', x, h, z, 2.2, 0.6, 2.2, '#d6dde7'));
    for (let j = -4; j <= 4; j++) out.push(box('solid', x + j * 0.25, h + 0.6 + j * j * 0.025, z, 0.25, 0.16, 2.1, '#c0c9d6'));
    out.push(box('solid', x, h + 0.25, z + 1.11, 2.2, 0.1, 0.02, '#c0392b'));
  }
  // airport (on the plate): runways, terminal, tower, planes
  const ap = extra.landmarks.find((l) => l.key === 'airport');
  if (ap) {
    const [x, z] = [ap.at[0] / U, ap.at[1] / U];
    out.push(box('solid', x - 0.8, 0.0, z, 0.7, 0.04, 15, '#6f7784'), box('solid', x + 2.6, 0.0, z - 1, 0.7, 0.04, 17, '#6f7784'), box('solid', x - 2.5, 0.0, z - 2.6, 9, 0.04, 0.6, '#6f7784'));
    for (let j = -6; j <= 6; j += 2) out.push(box('solid', x - 0.8, 0.045, z + j, 0.08, 0.01, 0.6, '#f3f6fa'));
    out.push(box('solid', x - 3.4, 0, z + 1.8, 2.6, 0.5, 1.1, '#e8ecf2'), box('glow', x - 3.4, 0.25, z + 2.36, 2.4, 0.15, 0.01, '#bfe3ff'));
    out.push(box('solid', x - 1.9, 0, z + 1.0, 0.3, 1.8, 0.3, '#e8ecf2'), box('solid', x - 1.9, 1.8, z + 1.0, 0.6, 0.35, 0.6, '#9fc6e0'));
    for (const [px, pz] of [[-3.8, 0.9], [-2.6, 0.9], [1.6, -3]] as const) {
      out.push(box('solid', x + px, 0.06, z + pz, 0.9, 0.18, 0.18, '#f3f6fa'), box('solid', x + px, 0.12, z + pz, 0.18, 0.06, 0.9, '#f3f6fa'), box('solid', x + px - 0.4, 0.18, z + pz, 0.12, 0.25, 0.06, '#d9534f'));
    }
  }
  // Fish Creek: a wooded valley on the plate
  const fc = extra.landmarks.find((l) => l.key === 'fish-creek');
  if (fc) for (let j = 0; j < 90; j++) tree(fc.at[0] / U - 25 + rnd(j, 41) * 46, fc.at[1] / U + (rnd(j, 43) - 0.5) * 6, 0, j, 1.1);
  // the Rockies on the north-west horizon
  for (let j = 0; j < 18; j++) {
    const x = -24 + j * (((shapes.width / U) * 0.8) / 18) + (rnd(j, 8) - 0.5) * 4;
    const z = -14 - rnd(j, 9) * 8 - (j < 6 ? (6 - j) * 1.6 : 0);
    const hh = 8 + rnd(j, 4) * 10 - j * 0.3;
    const steps = 7;
    for (let s = 0; s < steps; s++) {
      const w = (10 + rnd(j, 5) * 6) * (1 - s / steps) + 0.6;
      out.push(box('solid', x, -3 + s * (hh / steps), z, w, hh / steps + 0.01, w * 0.85, s >= steps - 2 ? '#f5f8fc' : ['#7f8fa8', '#8d9cb4', '#9babc0'][(s + j) % 3]!));
    }
  }
  return out;
}

/** Puffy voxel clouds drifting over unexplored communities (no lived-in community nearby). */
function Clouds({ shapes, tops }: { shapes: Shapes; tops: number[] }) {
  const parts = useMemo(() => {
    const lived = shapes.communities.filter((c) => LIVED[c.code]);
    const out: BoxPart[] = [];
    shapes.communities.forEach((c, k) => {
      if (LIVED[c.code]) return;
      if (lived.some((l) => Math.hypot(l.label[0] - c.label[0], l.label[1] - c.label[1]) < 2600)) return;
      const [x, z] = [c.label[0] / U, c.label[1] / U];
      const y = tops[k]! + 1.6 + hash(c.code, 5) * 0.8;
      const s = 1.1 + hash(c.code, 9) * 0.8;
      for (const [dx, dz, r] of [[-0.9, 0, 0.8], [0, -0.2, 1.1], [0.9, 0.1, 0.75], [0.2, 0.5, 0.7]] as const) {
        out.push(box('solid', x + dx * s, y, z + dz * s, 1.6 * r * s, 0.5 * r * s, 1.3 * r * s, '#e6ebf2'));
        out.push(box('solid', x + dx * s, y + 0.5 * r * s, z + dz * s, 1.2 * r * s, 0.5 * r * s, 1.0 * r * s, '#ffffff'));
        out.push(box('solid', x + dx * s, y + 1.0 * r * s, z + dz * s, 0.7 * r * s, 0.35 * r * s, 0.6 * r * s, '#ffffff'));
      }
    });
    return out;
  }, [shapes, tops]);
  const g = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (g.current) g.current.position.x = Math.sin(clock.elapsedTime * 0.08) * 0.6;
  });
  return (
    <group ref={g}>
      <BoxBatch parts={parts} castShadow={false} receiveShadow={false} />
    </group>
  );
}

/** Nose Hill: a big terraced hill. */
function NoseHill({ at }: { at: [number, number] }) {
  const geo = useMemo(() => new CylinderGeometry(1, 1, 1, 28, 1), []);
  const steps = 6;
  const colours = ['#a8d27a', '#9fcb72', '#b3d985', '#98c46b', '#aad37c', '#bde08f'];
  return (
    <group position={[at[0] / U, 0, at[1] / U]}>
      {colours.slice(0, steps).map((colour, i) => (
        <mesh key={i} geometry={geo} position={[0.4 * i, 0.35 + i * 0.7, -0.3 * i]} scale={[9 * (1 - i / (steps + 0.6)), 0.7, 7 * (1 - i / (steps + 0.6))]} castShadow receiveShadow>
          <meshStandardMaterial color={colour} roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

/** CTrain tracks and a train along the Red Line. */
function Ctrain({ shapes, heightAt }: { shapes: Shapes; heightAt: (x: number, z: number) => number }) {
  const parts = useMemo(() => {
    const out: BoxPart[] = [];
    for (const l of shapes.ctrain?.lines ?? []) {
      for (let i = 2; i < l.points.length; i += 2) {
        const [ax, az, bx, bz] = [l.points[i - 2]! / U, l.points[i - 1]! / U, l.points[i]! / U, l.points[i + 1]! / U];
        const len = Math.hypot(bx - ax, bz - az);
        const y = Math.max(heightAt((ax + bx) / 2, (az + bz) / 2), 0) + 0.06;
        out.push({ layer: 'solid', p: [(ax + bx) / 2, y, (az + bz) / 2], s: [len + 0.12, 0.08, 0.26], c: l.colour, r: [0, -Math.atan2(bz - az, bx - ax), 0] });
      }
    }
    return out;
  }, [shapes, heightAt]);
  const red = shapes.ctrain?.lines.find((l) => l.line.toLowerCase().includes('red')) ?? shapes.ctrain?.lines[0];
  const path = useMemo(() => {
    if (!red) return null;
    const pts: [number, number][] = [];
    for (let i = 0; i < red.points.length; i += 2) pts.push([red.points[i]! / U, red.points[i + 1]! / U]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    return { pts, cum, total: cum[cum.length - 1]! };
  }, [red]);
  const train = useRef<Group>(null);
  useFrame(({ clock }) => {
    const g = train.current;
    if (!g || !path) return;
    const u = (clock.elapsedTime / 50) % 2;
    const d = (u < 1 ? u : 2 - u) * path.total;
    let i = 1;
    while (i < path.cum.length - 1 && path.cum[i]! < d) i++;
    const [a, b] = [path.pts[i - 1]!, path.pts[i]!];
    const f = (d - path.cum[i - 1]!) / Math.max(1e-6, path.cum[i]! - path.cum[i - 1]!);
    const x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f;
    g.position.set(x, Math.max(heightAt(x, z), 0) + 0.12, z);
    g.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  return (
    <>
      <BoxBatch parts={parts} castShadow={false} />
      <group ref={train}>
        {[-0.9, 0, 0.9].map((dx) => (
          <mesh key={dx} position={[dx, 0.16, 0]} castShadow>
            <boxGeometry args={[0.82, 0.3, 0.34]} />
            <meshStandardMaterial color="#d9534f" />
          </mesh>
        ))}
        <mesh position={[0, 0.22, 0.172]}>
          <boxGeometry args={[2.5, 0.08, 0.01]} />
          <meshBasicMaterial color="#fff6d8" />
        </mesh>
      </group>
    </>
  );
}

/** Pins and names (HTML in a fixed container, see htmlPortal.ts); names only when zoomed in, near the middle. */
function Pins({ shapes, extra, tops, view, onPick }: { shapes: Shapes; extra: Extra; tops: number[]; view: View; onPick: (k: number) => void }) {
  const portal = useHtmlPortal();
  const all = shapes.communities.map((c, k) => ({ c, k }));
  const lived = all.filter(({ c }) => LIVED[c.code]);
  const frontier = all.filter(({ c }) => !LIVED[c.code] && lived.some((l) => Math.hypot(l.c.label[0] - c.label[0], l.c.label[1] - c.label[1]) < 2600));
  const dist = (c: Community) => Math.hypot(c.label[0] / U - view.x, c.label[1] / U - view.z);
  const near = (c: Community, r: number) => dist(c) < r;
  // the few closest to the middle of the view, within sight
  const nearest = (list: { c: Community; k: number }[], n: number) => list.filter(({ c }) => near(c, 420 / view.zoom)).sort((a, b) => dist(a.c) - dist(b.c)).slice(0, n);
  const showNames = view.zoom > 9;
  const showPins = view.zoom > 5;
  const radius = 220 / view.zoom;
  const nameStyle = 'whitespace-nowrap font-extrabold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]';
  return (
    <>
      {lived.map(({ c, k }) => {
        const [level, residents] = LIVED[c.code]!;
        const mine = c.code === MINE;
        if (!showPins && !mine) return null;
        return (
          <Html key={c.code} portal={portal} position={[c.label[0] / U, tops[k]! + 1.3, c.label[1] / U]} center zIndexRange={[20, 10]}>
            <button type="button" onClick={() => onPick(k)} style={{ pointerEvents: 'auto' }} className="flex flex-col items-center">
              <span className={`whitespace-nowrap rounded-xl px-2 py-0.5 text-center text-[10px] font-bold leading-tight shadow-md ${mine ? 'bg-orange-500 text-white ring-2 ring-orange-200' : 'bg-white text-slate-800'}`}>
                LV.{level}
                <span className="block text-[9px] font-semibold opacity-80">👥 {residents}</span>
              </span>
              <span className={`-mt-1 h-2 w-2 rotate-45 ${mine ? 'bg-orange-500' : 'bg-white'}`} />
              {(showNames || mine) && <span className={`mt-0.5 text-[11px] ${nameStyle}`}>{c.name}</span>}
            </button>
          </Html>
        );
      })}
      {showPins && nearest(frontier, 8).map(({ c, k }) => (
        <Html key={c.code} portal={portal} position={[c.label[0] / U, tops[k]! + 1.0, c.label[1] / U]} center zIndexRange={[19, 10]}>
          <button type="button" onClick={() => onPick(k)} style={{ pointerEvents: 'auto' }} className="flex flex-col items-center">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-sm font-black text-slate-700 shadow-md">?</span>
            {showNames && near(c, radius) && <span className={`mt-0.5 text-[10px] ${nameStyle}`}>{c.name}</span>}
          </button>
        </Html>
      ))}
      {showNames &&
        all
          .filter(({ c }) => !LIVED[c.code] && !frontier.some((f) => f.c.code === c.code) && near(c, radius))
          .sort((a, b) => dist(a.c) - dist(b.c))
          .slice(0, 8)
          .map(({ c, k }) => (
            <Html key={c.code} portal={portal} position={[c.label[0] / U, tops[k]! + 0.4, c.label[1] / U]} center zIndexRange={[18, 10]} style={{ pointerEvents: 'none' }}>
              <span className={`text-[10px] ${nameStyle}`}>{c.name}</span>
            </Html>
          ))}
      {extra.landmarks
        .filter((l) => l.key !== 'bow-river')
        .map((l) => (
          <Html key={l.key} portal={portal} position={[l.at[0] / U, l.key === 'calgary-tower' ? 9 : l.key === 'nose-hill' ? 5 : 2.2, l.at[1] / U]} center zIndexRange={[17, 10]} style={{ pointerEvents: 'none' }}>
            <span className="whitespace-nowrap rounded-full bg-sky-900/70 px-2 py-0.5 text-[10px] font-bold text-white shadow">{l.name}</span>
          </Html>
        ))}
    </>
  );
}

/** Camera helpers for the zoom buttons and the minimap, and the view the pins follow. */
function CameraRig({ apiRef, onView, start }: { apiRef: React.RefObject<CameraApi | null>; onView: (v: View) => void; start: { x: number; z: number; zoom: number } }) {
  const camera = useThree((s) => s.camera) as OrthoCam;
  const getState = useThree((s) => s.get);
  const controls = useThree((s) => s.controls) as unknown as { target: { x: number; z: number; set: (x: number, y: number, z: number) => void }; update: () => void } | null;
  const last = useRef<View>({ zoom: 0, x: 0, z: 0 });
  // start close to my community (once the controls exist)
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !controls) return;
    started.current = true;
    // the camera from the store (three objects are meant to be changed in place)
    const cam = getState().camera as OrthoCam;
    controls.target.set(start.x, 0, start.z);
    cam.position.set(start.x, 70, start.z + 90);
    cam.zoom = start.zoom;
    cam.updateProjectionMatrix();
    controls.update();
  }, [getState, controls, start]);
  useEffect(() => {
    apiRef.current = {
      zoomBy: (f) => {
        camera.zoom = Math.min(60, Math.max(2, camera.zoom * f));
        camera.updateProjectionMatrix();
      },
      goTo: (x, z) => {
        if (!controls) return;
        const dx = x - controls.target.x, dz = z - controls.target.z;
        controls.target.set(x, 0, z);
        camera.position.x += dx;
        camera.position.z += dz;
        controls.update();
      },
    };
  }, [apiRef, camera, controls]);
  useFrame(() => {
    if (!controls) return;
    const v = { zoom: camera.zoom, x: controls.target.x, z: controls.target.z };
    const l = last.current;
    if (Math.abs(v.zoom - l.zoom) / Math.max(1, l.zoom) > 0.08 || Math.hypot(v.x - l.x, v.z - l.z) > 3) {
      last.current = v;
      onView(v);
    }
  });
  return null;
}

/** Minimap: the city, lived-in communities, mine, and where the view is; tap to go there. */
function Minimap({ shapes, view, onGo }: { shapes: Shapes; view: View; onGo: (x: number, z: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 86;
  const H = Math.round((W * shapes.height) / shapes.width);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const s = W / shapes.width;
    ctx.clearRect(0, 0, W, H);
    for (const c of shapes.communities) {
      ctx.fillStyle = c.code === MINE ? '#f97316' : LIVED[c.code] ? '#84c85e' : '#e6d3a0';
      for (const r of c.rings) {
        ctx.beginPath();
        ctx.moveTo(r[0]! * s, r[1]! * s);
        for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i]! * s, r[i + 1]! * s);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(view.x * U * s, view.z * U * s, 5, 0, Math.PI * 2);
    ctx.stroke();
  }, [shapes, view, H]);
  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onGo(((e.clientX - r.left) / r.width) * (shapes.width / U), ((e.clientY - r.top) / r.height) * (shapes.height / U));
      }}
      className="rounded-xl bg-white/80 p-1 shadow-md"
      style={{ width: W + 8, height: H + 8 }}
    />
  );
}

function Fps() {
  const acc = useRef({ n: 0, t: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.n++;
    a.t += dt;
    if (a.t >= 1) {
      const el = document.getElementById('map3d-fps');
      if (el) el.textContent = `${Math.round(a.n / a.t)} fps`;
      a.n = 0;
      a.t = 0;
    }
  });
  return null;
}

export function WorldMap3dDraft() {
  const [shapes, setShapes] = useState<Shapes | null>(null);
  const [extra, setExtra] = useState<Extra | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    void fetch('/worldmap/calgary.json').then((r) => r.json()).then(setShapes);
    void fetch('/worldmap/water.json').then((r) => r.json()).then(setExtra);
  }, []);
  const world = useMemo(() => (shapes && extra ? buildWorld(shapes, extra) : null), [shapes, extra]);
  const decor = useMemo(() => (shapes && extra && world ? decorations(shapes, extra, world.tops) : []), [shapes, extra, world]);
  const tower = useMemo(() => observationTower(1), []);
  const heightAt = useMemo(
    () => (x: number, z: number) => {
      if (!shapes || !world) return 0;
      const k = shapes.communities.findIndex((c) => c.rings.some((r) => inRing(r, x * U, z * U)));
      return k >= 0 ? world.tops[k]! : 0;
    },
    [shapes, world],
  );
  const W = typeof window !== 'undefined' ? window.innerWidth : 390;
  const mine = shapes?.communities.find((c) => c.code === MINE) ?? null;
  const sx = mine ? mine.label[0] / U : 60;
  const sz = mine ? mine.label[1] / U : 80;
  const [view, setView] = useState<View>({ zoom: 13, x: 0, z: 0 });
  const api = useRef<CameraApi | null>(null);
  const startView = useMemo(() => ({ x: sx, z: sz, zoom: W / 30 }), [sx, sz, W]);
  const dnc = shapes ? shapes.communities.findIndex((c) => c.code === 'DNC') : -1;
  const nose = extra?.landmarks.find((l) => l.key === 'nose-hill');
  const pickedC = picked !== null && shapes ? shapes.communities[picked]! : null;
  const pickedS = pickedC ? LIVED[pickedC.code] : undefined;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-gradient-to-b from-sky-300 via-sky-100 to-sky-50">
      {world && shapes && extra && mine && (
        <Canvas dpr={[1, 1.5]} shadows gl={{ antialias: true }}>
          {/* seen from the south, tilted; starts close to my community (about 30 units = 7.5 km across) */}
          <OrthographicCamera makeDefault position={[sx, 70, sz + 90]} zoom={W / 30} near={-200} far={600} />
          <MapControls makeDefault target={[sx, 0, sz]} enableRotate={false} minZoom={2} maxZoom={60} zoomSpeed={1.6} screenSpacePanning />
          <hemisphereLight args={['#f4f9ff', '#d8c8a8', 1.5]} />
          <directionalLight
            position={[sx - 40, 90, sz + 40]}
            intensity={1.8}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-120}
            shadow-camera-right={120}
            shadow-camera-top={120}
            shadow-camera-bottom={-120}
            shadow-camera-far={400}
            shadow-bias={-0.0005}
          />
          <mesh
            geometry={world.pieces}
            castShadow
            receiveShadow
            onClick={(e: ThreeEvent<MouseEvent>) => {
              if (e.delta > 6 || e.faceIndex == null) return;
              e.stopPropagation();
              setPicked(world.triCommunity[e.faceIndex] ?? null);
            }}
          >
            <meshStandardMaterial vertexColors roughness={0.92} />
          </mesh>
          <mesh geometry={world.water}>
            <meshStandardMaterial color={WATER} roughness={0.35} metalness={0.05} side={DoubleSide} />
          </mesh>
          <BoxBatch parts={world.plate} castShadow={false} />
          <BoxBatch parts={world.edges} castShadow={false} receiveShadow={false} />
          <BoxBatch parts={world.mineEdge} castShadow={false} receiveShadow={false} />
          <BoxBatch parts={decor} />
          {nose && <NoseHill at={nose.at} />}
          {dnc >= 0 && (
            <group position={[shapes.communities[dnc]!.label[0] / U + 1.2, world.tops[dnc]!, shapes.communities[dnc]!.label[1] / U + 0.6]} scale={1.6}>
              <BoxBatch parts={tower} />
            </group>
          )}
          <Ctrain shapes={shapes} heightAt={heightAt} />
          <Clouds shapes={shapes} tops={world.tops} />
          <Pins shapes={shapes} extra={extra} tops={world.tops} view={view} onPick={setPicked} />
          <CameraRig apiRef={api} onView={setView} start={startView} />
          <Fps />
        </Canvas>
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-2 p-3">
        <div className="pointer-events-auto flex-1 rounded-full bg-white/95 px-4 py-2.5 text-sm text-slate-400 shadow-md">🔎 Find a community</div>
        <span className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/95 shadow-md">🏆</span>
      </div>
      <span id="map3d-fps" className="absolute left-3 top-16 rounded-full bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-white">
        …
      </span>
      <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-2">
        <button type="button" onClick={() => api.current?.zoomBy(1.4)} aria-label="Zoom in" className="h-11 w-11 rounded-2xl bg-white/95 text-2xl font-bold text-slate-700 shadow-md">
          +
        </button>
        <button type="button" onClick={() => api.current?.zoomBy(1 / 1.4)} aria-label="Zoom out" className="h-11 w-11 rounded-2xl bg-white/95 text-2xl font-bold text-slate-700 shadow-md">
          −
        </button>
        <button type="button" onClick={() => api.current?.goTo(sx, sz)} aria-label="My community" className="h-11 w-11 rounded-2xl bg-white/95 text-lg shadow-md">
          🏠
        </button>
      </div>
      {shapes && (
        <div className="absolute bottom-28 right-3">
          <Minimap shapes={shapes} view={view} onGo={(x, z) => api.current?.goTo(x, z)} />
        </div>
      )}
      <div className="absolute inset-x-3 bottom-3 rounded-3xl bg-white/95 p-3 shadow-lg">
        {pickedC ? (
          <>
            <p className="text-sm font-bold text-slate-800">📍 {pickedC.name}</p>
            <p className="text-xs text-slate-500">{pickedS ? `LV.${pickedS[0]} · ${pickedS[1]} residents` : 'Nobody lives here yet: be the first!'}</p>
          </>
        ) : (
          <>
            <p className="text-sm font-bold text-slate-800">🏘️ Grow your neighbourhood together</p>
            <p className="text-xs text-slate-500">3D draft 2 · tap a community · statuses are made up</p>
          </>
        )}
      </div>
    </div>
  );
}
