import { Html, MapControls, OrthographicCamera } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BufferAttribute,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  Euler,
  BufferGeometry,
  type Group,
  type InstancedMesh,
  type OrthographicCamera as OrthoCam,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, type BoxPart } from '../../assets/boxes';
import { withLights, withSnow } from '../../assets/environmentParts';
import { building, house } from '../../assets/models';
import { LANDMARK_LIBRARY } from '../../assets/voxel/landmarkLibrary';
import { houseStyleFor, houseTypeFor } from '../../assets/voxel/houses';
import type { BuildingObject, ObjectOf } from '../../layout';
import { scenePalette } from '../../mood';
import { communitySteps } from '../../plan/buildingTree';
import { bandRing, inBandedRing, type BandedRing } from './bandedRing';
import { extent } from '../../assets/voxel/designFit';
import { apartmentBlock, glassOffice, monolithTower, slabTower } from '../../assets/voxel/designs';
import { condoTower, officeTower } from '../../assets/voxel/samples';
import { V } from '../../assets/voxel/voxel';
import { decodeTowns, type MapTown } from './towns';
import { MAX_ZOOM, detailedChunks } from './townLod';
import { BoxBatch } from '../BoxBatch';
import { skyLook, STARS, STARS_TILE, windVector } from '../sky';
import type { IslandEnvironment } from '../../types';
import { useLiveWeather } from '../../../weather';
import { playSound } from '../../../sound';
import { useHtmlPortal } from '../htmlPortal';
import { fittingNames, nameLines, PIN_LIFT, seasonOf, type Season } from './cityRules';
import { FirstFrame } from '../FirstFrame';
import { splashProgress } from '../../../common';
import { MeterProbe, MeterReadout } from '../../dev/RenderMeter';
import { METER_ON } from '../../dev/meterFlag';

/**
 * The World Map's diorama of Calgary (requirement.md v1.59 §9): the whole city as soft low-poly
 * land from real data (community pieces, other districts, parks, water, the city boundary),
 * lived-in communities showing their own island (built places at their island lots, houses,
 * trees), the airport with planes, the CTrain (at grade, bridges, tunnels) with stopping trains,
 * seasons by the server's Calgary day, Calgary's live weather and sun, names that never overlap.
 * Pure decoration and taps; the world-map module owns the search, cards and board.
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
type LandKind = 'airport' | 'industrial' | 'park' | 'open';
interface Land {
  /** the city boundary: the ground under everything */
  city: number[][];
  runways: { name: string; a: [number, number]; b: [number, number] }[];
  land: { name: string; kind: LandKind; rings: number[][] }[];
  /** park sites of 3 ha or more (river valley, district and neighbourhood parks) */
  parks: { name: string; kind: string; ring: number[] }[];
  water: { ring: number[] }[];
  landmarks: { key: string; name: string; at: [number, number] }[];
}
type View = { zoom: number; x: number; z: number };
type CameraApi = { zoomBy: (f: number) => void; goTo: (x: number, z: number) => void };
/** One instance of a shared low-poly shape. */
interface Item {
  p: [number, number, number];
  s: [number, number, number];
  c: string;
  r?: number;
}

/** Per community: development level and residents (set by CityDiorama from the server). */
let LIVED: Record<string, [number, number]> = {};
/** Per community: the build-map keys built (from the server). */
let BUILT: Record<string, string[]> = {};
/** Per community: the build-map keys under construction (from the server). */
let BUILDING: Record<string, string[]> = {};
/** My community's code ('' before I have one). */
let MINE = '';

/** Colours of the land, water and trees for a season; `snow` = snow lies (real weather). */
interface Palette {
  lived: string[];
  empty: string[];
  land: Record<LandKind, string[]>;
  ground: string[];
  water: string;
  crowns: string[];
  pines: string[];
  /** snow caps on trees and roofs */
  snow: boolean;
}
function paletteFor(season: Season, snow: boolean): Palette {
  if (snow)
    return {
      lived: ['#eef4f8', '#e7eef4'],
      empty: ['#f4f7fa', '#eef2f6'],
      land: { airport: ['#e3e8ec', '#dde3e8'], industrial: ['#eceff2', '#e6eaee'], park: ['#e4ece8', '#dde7e2'], open: ['#eef3f6', '#e8eef2'] },
      ground: ['#e9eff3', '#e3eaef'],
      water: '#b9d6e8',
      crowns: ['#9a8a7a', '#8f8070', '#a59585'],
      pines: ['#2f6b4a', '#376f50', '#2a6245'],
      snow: true,
    };
  if (season === 'winter')
    // a brown Calgary winter between snowfalls (chinooks)
    return {
      lived: ['#b9b98a', '#b2b383'],
      empty: ['#e2d3a8', '#ddcd9f'],
      land: { airport: ['#c9c9b6', '#c3c3b0'], industrial: ['#e1dccd', '#dbd6c6'], park: ['#a9ad7c', '#a2a675'], open: ['#c9c391', '#c3bd8a'] },
      ground: ['#c6c08e', '#bfba87'],
      water: '#8fbfdc',
      crowns: ['#9a8a7a', '#8f8070', '#a59585'],
      pines: ['#2f6b4a', '#376f50', '#2a6245'],
      snow: false,
    };
  if (season === 'fall')
    return {
      lived: ['#b8c96a', '#adc062'],
      empty: ['#ecd8a4', '#e7d29b'],
      land: { airport: ['#cdcfb7', '#c7c9b1'], industrial: ['#e6e0cf', '#e0dac9'], park: ['#a9b85e', '#a1b158'], open: ['#d2c983', '#ccc37c'] },
      ground: ['#ccc47e', '#c6be78'],
      water: '#4f9fd8',
      crowns: ['#e8a33d', '#d9692b', '#f2c94c', '#c94f2d', '#e5b84a'],
      pines: ['#3f7f55', '#467f58', '#357550'],
      snow: false,
    };
  if (season === 'spring')
    return {
      lived: ['#a7de7f', '#9cd876'],
      empty: ['#ece3b8', '#e8deb0'],
      land: { airport: ['#cbd4c3', '#c5cebd'], industrial: ['#e7e2d3', '#e1dccd'], park: ['#8ccd6c', '#84c665'], open: ['#c2e39a', '#bbde92'] },
      ground: ['#bde096', '#b5da8e'],
      water: '#58b0ea',
      crowns: ['#7fcf62', '#93d870', '#f4b6c8', '#6cc05a', '#fbe3ea'],
      pines: ['#3f8f5a', '#4a9a60', '#367f50'],
      snow: false,
    };
  return {
    lived: ['#93d36b', '#88cb62', '#9fda78'],
    empty: ['#f0e2b6', '#eddcae', '#f3e6bf'],
    land: { airport: ['#c9d1c4', '#c4ccbf'], industrial: ['#e8e2d3', '#e2dccc', '#ece7da'], park: ['#7cc062', '#74b95b', '#83c66a'], open: ['#b9dc8f', '#b2d688', '#c0e096'] },
    ground: ['#b6d98c', '#aed283'],
    water: '#4fa9e8',
    crowns: ['#5fb34e', '#4fa25a', '#6cc05a', '#58ad4c'],
    pines: ['#3f8f5a', '#4a9a60', '#367f50'],
    snow: false,
  };
}
/** The palette the world is being built with (set by buildWorld). */
let PAL: Palette = paletteFor('summer', false);
const SOIL = new Color('#c0905f');
const SOIL_DARK = new Color('#8a6040');
const ROOFS = ['#f4978e', '#b8a9e8', '#8ec5ea', '#f6d37a', '#f2a6c8'];
const BEVEL = 0.06;
/** Top of the city's ground (under the community and land pieces). */
const BASE_TOP = 0.18;
/** Owner value of the city ground's triangles. */
const CITY_OWNER = -100000;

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

/**
 * A raised piece cut from a ring: rounded edges, the top in `top` (with a soft wash of colour so
 * it is not flat), the sides earth getting darker downwards. `gap` metres are taken off all round.
 */
function piece(r: number[], h: number, bottom: number, top: Color[], gap: number): BufferGeometry | null {
  const [cx, cy] = centre(r);
  const radius = Math.sqrt(ringArea(r) / Math.PI);
  const f = gap > 0 ? Math.max(0.85, 1 - gap / radius) : 1;
  const pts: Vector2[] = [];
  for (let i = 0; i < r.length; i += 2) pts.push(new Vector2((cx + (r[i]! - cx) * f) / U, (cy + (r[i + 1]! - cy) * f) / U));
  const depth = Math.max(0.2, h - bottom - BEVEL * 2);
  const g = new ExtrudeGeometry(new Shape(pts), { depth, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelOffset: -BEVEL, bevelSegments: 2, curveSegments: 1 });
  g.rotateX(Math.PI / 2);
  // after the turn the top face is at +BEVEL; put it at h
  g.translate(0, h - BEVEL, 0);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  const colours = new Float32Array(pos.count * 3);
  const tmp = new Color();
  for (let v = 0; v < pos.count; v++) {
    const y = pos.getY(v);
    if (y > h - 0.02) {
      // top: a slow wash between the shades by position
      const x = pos.getX(v), z = pos.getZ(v);
      const t = (Math.sin(x * 0.35) + Math.cos(z * 0.29) + 2) / 4;
      tmp.copy(top[0]!).lerp(top[1] ?? top[0]!, t);
    } else if (y > h - BEVEL * 1.6) tmp.copy(top[0]!).multiplyScalar(0.86);
    else tmp.copy(SOIL).lerp(SOIL_DARK, Math.min(1, (h - y) / (h - bottom)));
    colours[v * 3] = tmp.r;
    colours[v * 3 + 1] = tmp.g;
    colours[v * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new BufferAttribute(colours, 3));
  g.clearGroups();
  return g;
}

function topOf(c: Community): number {
  return 0.75 + hash(c.code, 7) * 0.45 + (LIVED[c.code] ? 0.2 : 0);
}
function landTop(kind: LandKind, name: string): number {
  return (kind === 'airport' ? 0.35 : kind === 'industrial' ? 0.45 : kind === 'park' ? 0.4 : 0.3) + hash(name, 11) * 0.12;
}

interface World {
  pieces: BufferGeometry;
  /** owner of every triangle of `pieces`: community index, or −(land index + 1) */
  triOwner: Int32Array;
  water: BufferGeometry;
  parks: BufferGeometry;
  mineEdge: BoxPart[];
  tops: number[];
  landTops: number[];
}

function buildWorld(shapes: Shapes, land: Land, pal: Palette): World {
  PAL = pal;
  const tops = shapes.communities.map(topOf);
  const landTops = land.land.map((l) => landTop(l.kind, l.name));
  const geos: BufferGeometry[] = [];
  const owner: number[] = [];
  const add = (g: BufferGeometry | null, who: number) => {
    if (!g) return;
    geos.push(g);
    const n = g.getAttribute('position').count / 3;
    for (let t = 0; t < n; t++) owner.push(who);
  };
  const mineEdge: BoxPart[] = [];
  shapes.communities.forEach((c, k) => {
    const lived = !!LIVED[c.code];
    const shades = (lived ? PAL.lived : PAL.empty).map((s) => new Color(s));
    const i = Math.floor(hash(c.code, 3) * shades.length);
    const top = [shades[i]!, shades[(i + 1) % shades.length]!];
    for (const r of c.rings) {
      if (ringArea(r) < 20000) continue;
      add(piece(r, tops[k]!, -1.2, top, 0), k);
      if (c.code === MINE) {
        // a glowing orange rim just inside my community's edge
        const [cx, cy] = centre(r);
        const radius = Math.sqrt(ringArea(r) / Math.PI);
        const f = Math.max(0.85, 1 - 70 / radius);
        for (let j = 0; j < r.length; j += 2) {
          const n = (j + 2) % r.length;
          const ax = (cx + (r[j]! - cx) * f) / U, az = (cy + (r[j + 1]! - cy) * f) / U;
          const bx = (cx + (r[n]! - cx) * f) / U, bz = (cy + (r[n + 1]! - cy) * f) / U;
          const len = Math.hypot(bx - ax, bz - az);
          if (len > 0.01) mineEdge.push({ layer: 'glow', p: [(ax + bx) / 2, tops[k]! + 0.03, (az + bz) / 2], s: [len + 0.1, 0.07, 0.16], c: '#ff8a2a', r: [0, -Math.atan2(bz - az, bx - ax), 0] });
        }
      }
    }
  });
  land.land.forEach((l, j) => {
    const shades = PAL.land[l.kind].map((s) => new Color(s));
    for (const r of l.rings) if (ringArea(r) > 20000) add(piece(r, landTops[j]!, -1.2, shades, 0), -(j + 1));
  });
  // the ground under everything, from the city boundary: no holes between the pieces
  const ground = PAL.ground.map((c) => new Color(c));
  for (const r of land.city) add(piece(r, BASE_TOP, -1.5, ground, 0), CITY_OWNER);
  const pieces = mergeGeometries(geos)!;
  pieces.computeBoundingSphere();

  // water on top of whichever piece it lies in
  const heightAt = (x: number, y: number): number | null => {
    const k = shapes.communities.findIndex((c) => c.rings.some((r) => inRing(r, x, y)));
    if (k >= 0) return tops[k]!;
    const j = land.land.findIndex((l) => l.rings.some((r) => inRing(r, x, y)));
    if (j >= 0) return landTops[j]!;
    return land.city.some((r) => inRing(r, x, y)) ? BASE_TOP : null;
  };
  /**
   * A flat shape laid on the land: at the height of the highest piece it crosses, so it is never
   * buried under a neighbour (rivers and parks often straddle community lines). Null when it lies
   * mostly outside the city.
   */
  const laid = (ring: number[], lift: number): BufferGeometry | null => {
    let y: number | null = null;
    let inside = 0, seen = 0;
    const step = Math.max(2, (ring.length / 24) | 0) * 2;
    for (let i = 0; i < ring.length; i += step) {
      seen++;
      const h = heightAt(ring[i]!, ring[i + 1]!);
      if (h === null) continue;
      inside++;
      y = y === null ? h : Math.max(y, h);
    }
    const [cx, cy] = centre(ring);
    const hc = heightAt(cx, cy);
    if (hc !== null) y = y === null ? hc : Math.max(y, hc);
    if (y === null || inside < seen * 0.6) return null;
    const pts: Vector2[] = [];
    for (let i = 0; i < ring.length; i += 2) pts.push(new Vector2(ring[i]! / U, ring[i + 1]! / U));
    const g = new ShapeGeometry(new Shape(pts), 1);
    g.rotateX(Math.PI / 2);
    g.translate(0, y + lift, 0);
    g.deleteAttribute('uv');
    return g;
  };
  const waterGeos = land.water.map((w) => laid(w.ring, 0.04)).filter((g): g is BufferGeometry => g !== null);
  const water = mergeGeometries(waterGeos)!;
  const parkGeos = land.parks.map((pk) => laid(pk.ring, 0.02)).filter((g): g is BufferGeometry => g !== null);
  const parks = mergeGeometries(parkGeos)!;
  return { pieces, triOwner: Int32Array.from(owner), water, parks, mineEdge, tops, landTops };
}

/** Water pieces with their bounds, to keep trees and houses off lakes and rivers. */
let WET: BandedRing[] = [];
function onWater(x: number, y: number, margin = 40): boolean {
  return WET.some((g) => {
    const b = g.b;
    return x > b[0] - margin && x < b[2] + margin && y > b[1] - margin && y < b[3] + margin && (inBandedRing(g, x, y) || inBandedRing(g, x + margin, y) || inBandedRing(g, x - margin, y) || inBandedRing(g, x, y + margin) || inBandedRing(g, x, y - margin));
  });
}

/** Random points inside a ring's piece, away from its edge and off the water. */
function pointsInRing(r: number[], n: number, salt: number, margin = 110): [number, number][] {
  const out: [number, number][] = [];
  const [minX, minY, maxX, maxY] = bounds(r);
  for (let t = 0; t < n * 12 && out.length < n; t++) {
    const x = minX + rnd(salt, t) * (maxX - minX), y = minY + rnd(salt + 17, t) * (maxY - minY);
    if (inRing(r, x, y) && inRing(r, x + margin, y) && inRing(r, x - margin, y) && inRing(r, x, y + margin) && inRing(r, x, y - margin) && !onWater(x, y)) out.push([x / U, y / U]);
  }
  return out;
}
const biggest = (rings: number[][]) => rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));

/** Many copies of one low-poly shape in one draw call. */
function Instances({ geometry, items, flat = true, shadow = true }: { geometry: BufferGeometry; items: Item[]; flat?: boolean; shadow?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3(), c = new Color();
    items.forEach((it, i) => {
      q.setFromEuler(e.set(0, it.r ?? 0, 0));
      m.compose(p.set(...it.p), q, s.set(...it.s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(it.c));
    });
    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [items]);
  if (items.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[geometry, undefined, items.length]} castShadow={shadow} receiveShadow frustumCulled={false}>
      <meshStandardMaterial flatShading={flat} roughness={0.9} />
    </instancedMesh>
  );
}

const GEO = {
  crown: new IcosahedronGeometry(1, 0),
  trunk: new CylinderGeometry(0.5, 0.6, 1, 5),
  pine: new ConeGeometry(1, 1, 6),
  puff: new IcosahedronGeometry(1, 1),
  peak: new ConeGeometry(1, 1, 5),
  roof: new CylinderGeometry(1, 1, 1, 3),
  cube: new CylinderGeometry(0.7071, 0.7071, 1, 4),
};
// shapes standing on y = 0 (the geometries above are centred)
GEO.crown.translate(0, 0, 0);
GEO.trunk.translate(0, 0.5, 0);
GEO.pine.translate(0, 0.5, 0);
GEO.peak.translate(0, 0.5, 0);
GEO.cube.rotateY(Math.PI / 4).translate(0, 0.5, 0);
GEO.roof.rotateZ(Math.PI / 2).rotateY(Math.PI / 2);

interface Decor {
  trunks: Item[];
  crowns: Item[];
  pines: Item[];
  walls: Item[];
  roofs: Item[];
  peaks: Item[];
  clouds: { x: number; z: number; y: number; s: number; n: number }[];
  boxes: BoxPart[];
  /** house windows and street lamps, lit at night */
  lights: BoxPart[];
}

function decorations(shapes: Shapes, land: Land, world: World): Decor {
  const heightOfPoint = (x: number, y: number): number => {
    const k = shapes.communities.findIndex((c) => c.rings.some((r) => inRing(r, x, y)));
    if (k >= 0) return world.tops[k]!;
    const j = land.land.findIndex((l) => l.rings.some((r) => inRing(r, x, y)));
    return j >= 0 ? world.landTops[j]! : BASE_TOP;
  };
  WET = land.water.map((w) => bandRing(w.ring));
  const d: Decor = { trunks: [], crowns: [], pines: [], walls: [], roofs: [], peaks: [], clouds: [], boxes: [], lights: [] };
  const GREENS = PAL.crowns;
  const tree = (x: number, z: number, y: number, n: number, big = 1) => {
    d.trunks.push({ p: [x, y, z], s: [0.09 * big, 0.25 * big, 0.09 * big], c: '#8b6a4b' });
    // bare branches in winter: a smaller, see-through-looking crown
    const bare = PAL.crowns[0] === '#9a8a7a';
    d.crowns.push({ p: [x, y + 0.42 * big, z], s: [0.3 * big * (bare ? 0.75 : 1), 0.32 * big * (bare ? 0.8 : 1), 0.3 * big * (bare ? 0.75 : 1)], c: GREENS[n % GREENS.length]!, r: n });
  };
  const pine = (x: number, z: number, y: number, n: number, big = 1) => {
    d.trunks.push({ p: [x, y, z], s: [0.07 * big, 0.15 * big, 0.07 * big], c: '#7a5a3e' });
    d.pines.push({ p: [x, y + 0.12 * big, z], s: [0.26 * big, 0.75 * big, 0.26 * big], c: PAL.pines[n % PAL.pines.length]!, r: n });
    // snow on the branches
    if (PAL.snow) d.pines.push({ p: [x, y + 0.5 * big, z], s: [0.16 * big, 0.3 * big, 0.16 * big], c: '#f7fafc', r: n });
  };

  shapes.communities.forEach((c, k) => {
    const s = LIVED[c.code];
    const h = world.tops[k]!;
    const r = biggest(c.rings);
    if (s) {
      // lived-in communities take the island's own trees (buildTowns)
    } else {
      pointsInRing(r, 2, k * 7 + 3).forEach(([x, z], i) => tree(x, z, h, k + i, 0.8));
    }
  });
  land.land.forEach((l, j) => {
    const h = world.landTops[j]!;
    const r = biggest(l.rings);
    const area = ringArea(r);
    if (l.kind === 'park') pointsInRing(r, Math.min(140, Math.round(area / 90000)), j * 31 + 9, 60).forEach(([x, z], i) => (i % 2 ? tree(x, z, h, i, 1.15) : pine(x, z, h, i, 1.2)));
    if (l.kind === 'open') pointsInRing(r, Math.min(18, Math.round(area / 700000)), j * 37 + 2, 60).forEach(([x, z], i) => tree(x, z, h, i, 0.9));
    if (l.kind === 'industrial')
      pointsInRing(r, Math.min(10, Math.round(area / 900000)), j * 41 + 4, 80).forEach(([x, z], i) => {
        const w = 0.6 + rnd(i, j) * 0.6;
        d.boxes.push(box('solid', x, h, z, w, 0.32, w * 0.7, ['#d9dde2', '#c9ced6', '#e3e6ea'][i % 3]!), box('solid', x, h + 0.32, z, w * 0.92, 0.04, w * 0.62, '#9aa3ae'));
      });
    if (l.kind === 'airport') {
      const y = h + 0.01;
      const strip = (ax: number, az: number, bx: number, bz: number, yy: number, w: number, t: number, c: string, layer: 'solid' | 'glow' = 'solid') =>
        d.boxes.push({ layer, p: [(ax + bx) / 2, yy + t / 2, (az + bz) / 2], s: [Math.hypot(bx - ax, bz - az), t, w], c, r: [0, -Math.atan2(bz - az, bx - ax), 0] });
      for (const rw of land.runways) {
        const [ax, az, bx, bz] = [rw.a[0] / U, rw.a[1] / U, rw.b[0] / U, rw.b[1] / U];
        const len = Math.hypot(bx - ax, bz - az);
        const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
        const [nx, nz] = [-uz, ux];
        // grass verge, asphalt, centre dashes, threshold bars, edge lights
        strip(ax, az, bx, bz, y, 1.1, 0.02, '#9fc77a');
        strip(ax, az, bx, bz, y + 0.02, 0.55, 0.03, '#4f5864');
        for (let t = 1.2; t < len - 1.2; t += 0.9) strip(ax + ux * t, az + uz * t, ax + ux * (t + 0.45), az + uz * (t + 0.45), y + 0.05, 0.04, 0.008, '#f3f6fa');
        for (const end of [0, len]) {
          const dirIn = end === 0 ? 1 : -1;
          for (let k = -2; k <= 2; k++) {
            const [cx, cz] = [ax + ux * (end + dirIn * 0.35) + nx * k * 0.09, az + uz * (end + dirIn * 0.35) + nz * k * 0.09];
            strip(cx - ux * 0.22, cz - uz * 0.22, cx + ux * 0.22, cz + uz * 0.22, y + 0.05, 0.05, 0.008, '#f3f6fa');
          }
        }
        for (let t = 0; t <= len; t += 1.4) for (const side of [-0.3, 0.3]) d.boxes.push(box('glow', ax + ux * t + nx * side, y + 0.05, az + uz * t + nz * side, 0.05, 0.04, 0.05, '#ffd98a'));
        // a parallel taxiway with links
        const off = 1.1;
        strip(ax + nx * off, az + nz * off, bx + nx * off, bz + nz * off, y + 0.02, 0.28, 0.025, '#69727e');
        for (let t = 2; t < len; t += 4) strip(ax + ux * t, az + uz * t, ax + ux * t + nx * off, az + uz * t + nz * off, y + 0.02, 0.24, 0.025, '#69727e');
      }
      // buildings where they stand at YYC (placed from the air photo, measured from where runway
      // 11/29 crosses 17R/35L): the terminal north-east of the crossing with its piers and gates,
      // the parkade and car parks north of it, the tower south of it, cargo and hangars to the west
      const r17R = land.runways.find((r) => r.name === '17R/35L');
      const r11 = land.runways.find((r) => r.name === '11/29');
      if (r17R && r11) {
        const [ax, az, bx, bz] = [r17R.a[0] / U, r17R.a[1] / U, r17R.b[0] / U, r17R.b[1] / U];
        const [cx1, cz1, dx1, dz1] = [r11.a[0] / U, r11.a[1] / U, r11.b[0] / U, r11.b[1] / U];
        // where the two runways cross
        const den = (ax - bx) * (cz1 - dz1) - (az - bz) * (cx1 - dx1);
        const tt = ((ax - cx1) * (cz1 - dz1) - (az - cz1) * (cx1 - dx1)) / den;
        const [ix, iz] = [ax + tt * (bx - ax), az + tt * (bz - az)];
        const at = (east: number, north: number): [number, number] => [ix + east, iz - north];
        const B = (east: number, north: number, w: number, hh: number, dd: number, c: string, yy = y) => {
          const [x, z] = at(east, north);
          d.boxes.push(box('solid', x, yy, z, w, hh, dd, c));
        };
        // apron around the terminal
        B(3.6, 3.4, 5.4, 0.03, 3.6, '#8b939d');
        // the curved terminal front with its white roof and glass
        for (let k = -4; k <= 4; k++) {
          const [x, z] = at(3.5 + k * 0.38, 4.2 - Math.abs(k) * 0.1);
          d.boxes.push(box('solid', x, y, z, 0.4, 0.42, 0.9, '#e8ecf1'), box('solid', x, y + 0.42, z, 0.42, 0.06, 0.92, '#f7f9fb'), box('glow', x, y + 0.22, z + 0.46, 0.36, 0.14, 0.01, '#bfe3ff'));
        }
        // the domestic piers (west) and the international pier (east), with jet bridges and planes
        const pier = (east: number, north: number, len: number, alongEast: boolean) => {
          const w = alongEast ? len : 0.34;
          const dd = alongEast ? 0.34 : len;
          B(east, north, w, 0.3, dd, '#e3e8ee');
          B(east, north, w * 1.02, 0.04, dd * 1.02, '#f5f7fa', y + 0.3);
          for (let g = 0; g < 4; g++) {
            const f = (g + 0.5) / 4 - 0.5;
            for (const side of [-1, 1]) {
              const [pe, pn] = alongEast ? [east + f * len, north + side * 0.75] : [east + side * 0.75, north + f * len];
              const [x, z] = at(pe, pn);
              const nose = alongEast ? side : 0;
              d.boxes.push(box('solid', x, y + 0.06, z, alongEast ? 0.16 : 0.85, 0.13, alongEast ? 0.85 : 0.16, '#f7f9fb'));
              d.boxes.push(box('solid', x, y + 0.1, z, alongEast ? 0.85 : 0.16, 0.03, alongEast ? 0.16 : 0.85, '#f7f9fb'));
              d.boxes.push(box('solid', x + (alongEast ? 0 : -side * 0.36), y + 0.14, z + (alongEast ? side * 0.36 : 0), 0.06, 0.2, 0.06, ['#2f6db5', '#c8102e', '#1f8a70', '#f2a33a'][(g + (side > 0 ? 1 : 0)) % 4]!));
              void nose;
            }
          }
        };
        pier(2.0, 2.8, 2.4, false);
        pier(3.3, 2.5, 2.6, false);
        pier(5.6, 3.3, 2.6, true);
        // parkade and car parks to the north, the hotel
        B(3.2, 5.4, 1.6, 0.55, 0.8, '#d4d9df');
        B(3.2, 5.4, 1.62, 0.04, 0.82, '#aeb6bf', y + 0.55);
        B(5.0, 5.6, 1.8, 0.03, 1.2, '#9aa2ab');
        B(1.6, 5.8, 1.4, 0.03, 1.0, '#9aa2ab');
        B(4.6, 4.7, 0.5, 0.9, 0.4, '#b9c6d3');
        // the control tower south of the terminal
        {
          const [x, z] = at(3.1, 0.6);
          d.boxes.push(box('solid', x, y, z, 0.28, 2.3, 0.28, '#eef1f5'), box('solid', x, y + 2.3, z, 0.66, 0.38, 0.66, '#7fb6dd'), box('solid', x, y + 2.68, z, 0.72, 0.06, 0.72, '#5d6672'));
        }
        // cargo and hangars west of 17R/35L, north of 11/29, and a row to the south-west
        for (let k = 0; k < 4; k++) {
          B(-1.9 - (k % 2) * 1.3, 3.2 + Math.floor(k / 2) * 1.4, 1.1, 0.6, 0.9, '#d7dce2');
          B(-1.9 - (k % 2) * 1.3, 3.2 + Math.floor(k / 2) * 1.4, 1.12, 0.07, 0.92, '#8f99a5', y + 0.6);
        }
        for (let k = 0; k < 3; k++) {
          B(-1.8 - k * 1.1, -0.9, 0.9, 0.5, 0.7, '#d0d6dd');
          B(-1.8 - k * 1.1, -0.9, 0.92, 0.06, 0.72, '#8f99a5', y + 0.5);
        }
        // fuel tanks
        for (let k = 0; k < 3; k++) B(-1.0 + k * 0.3, 6.0, 0.24, 0.3, 0.24, '#f1f3f5');
      }
    }
  });
  // trees in the city's parks (more in bigger ones), on whichever piece they stand
  land.parks.forEach((pk, j) => {
    const area = ringArea(pk.ring);
    const n = Math.min(40, Math.round(area / 60000));
    pointsInRing(pk.ring, n, j * 53 + 11, 30).forEach(([x, z], i) => {
      const y = heightOfPoint(x * U, z * U) + 0.02;
      if (i % 3 === 0) pine(x, z, y, i + j, 0.9);
      else tree(x, z, y, i + j, 0.95);
    });
  });
  // clouds: one for every few communities, spread over the city (they drift with the wind)
  shapes.communities.forEach((c, k) => {
    if (hash(c.code, 21) > 0.4) return;
    d.clouds.push({ x: c.label[0] / U, z: c.label[1] / U, y: 2.6 + hash(c.code, 5) * 1.2, s: 0.8 + hash(c.code, 9) * 0.7, n: k });
  });
  return d;
}

/** Island tiles to map units: one tile is about 45 m, so a community's town reads at the starting zoom. */
const TILE = 0.18;

/** Which of a community's build-map steps stand at a development level (draft rule). */
function builtSteps(code: string, persona: string | null, level: number): { key: string; tiles: [number, number] }[] {
  const steps = communitySteps(code, persona);
  const take = (track: string, upTo: number) => steps.filter((st) => st.track === track && st.step >= 1 && st.step <= upTo);
  const out = [...steps.filter((st) => st.track === 'root'), ...take('community', [0, 2, 4, 6, 6][level] ?? 6), ...take('persona', [0, 0, 1, 2, 3][level] ?? 3), ...take('nature', [0, 0, 0, 1, 2][level] ?? 2)];
  const items = out.filter((st) => st.tiles[0] > 0).map((st) => ({ key: st.key, tiles: st.tiles }));
  // level 4: the community's signature landmark (the downtown observation tower, …)
  if (level >= 4) {
    const lm = Object.entries(LANDMARK_LIBRARY).find(([, m]) => m.code === code && !(m as { order?: number }).order);
    if (lm) items.push({ key: lm[0], tiles: lm[1].tiles as [number, number] });
  }
  return items;
}

/**
 * The lived-in communities' towns, built from the island models (requirement §7.6, §20.4: the same
 * asset keys): their built places in the middle, houses around them, shrunk to the map's scale.
 * `simple` is a light version (one coloured block per building) for when the map is zoomed out.
 * Each town is kept apart (M32), so only the towns on screen are drawn with the full models at
 * the closest zoom.
 */
function buildTowns(shapes: Shapes, world: World, plans: Record<string, MapTown>, snow: boolean, lightsOn: boolean) {
  const personas: Record<string, string | null> = Object.fromEntries(Object.entries(plans).map(([c, pl]) => [c, pl.persona]));
  const palette = scenePalette(snow);
  let detail: BoxPart[] = [];
  let simple: BoxPart[] = [];
  const chunks = new Map<string, TownChunk>();
  /** island trees to draw with the map's shared tree shapes: x, y, z, tile size */
  const treeAt: [number, number, number, number][] = [];
  const put = (parts: BoxPart[], x: number, y: number, z: number, w: number, d: number, colour: string) => {
    for (const b of parts) detail.push({ ...b, p: [x + b.p[0] * TILE, y + b.p[1] * TILE, z + b.p[2] * TILE], s: [b.s[0] * TILE, b.s[1] * TILE, b.s[2] * TILE] });
    const top = Math.max(...parts.map((b) => b.p[1] + b.s[1] / 2)) * TILE;
    simple.push(box('solid', x, y, z, w * TILE * 0.85, Math.max(0.04, top), d * TILE * 0.85, colour));
  };
  const layTown = (c: Community, k: number) => {
    const st = LIVED[c.code];
    if (!st) return;
    const [level, residents] = st;
    const y = world.tops[k]!;
    const plan = plans[c.code];
    if (plan) {
      // the island's own layout, laid over the community: the plan's tiles are the community's
      // shape scaled (x east, z south), so its bounds map onto the community's bounds
      const [tx0, tz0, tx1, tz1] = plan.bounds;
      let mx0 = Infinity, mz0 = Infinity, mx1 = -Infinity, mz1 = -Infinity;
      for (const r of c.rings) {
        const [a, b, e, f] = bounds(r);
        mx0 = Math.min(mx0, a / U);
        mz0 = Math.min(mz0, b / U);
        mx1 = Math.max(mx1, e / U);
        mz1 = Math.max(mz1, f / U);
      }
      const sx = (mx1 - mx0) / (tx1 - tx0), sz = (mz1 - mz0) / (tz1 - tz0);
      const sc = (sx + sz) / 2;
      const at = (tx: number, tz: number): [number, number] => [mx0 + (tx - tx0) * sx, mz0 + (tz - tz0) * sz];
      const putScaled = (parts: BoxPart[], x: number, z: number, w: number, d: number, colour: string) => {
        for (const b of parts) detail.push({ ...b, p: [x + b.p[0] * sc, y + b.p[1] * sc, z + b.p[2] * sc], s: [b.s[0] * sc, b.s[1] * sc, b.s[2] * sc] });
        const top = Math.max(...parts.map((b) => b.p[1] + b.s[1] / 2)) * sc;
        simple.push(box('solid', x, y, z, w * sc * 0.85, Math.max(0.04, top), d * sc * 0.85, colour));
      };
      const keys = BUILT[c.code] ?? builtSteps(c.code, plan.persona, level).map((b) => b.key);
      keys.forEach((key, n) => {
        const it = { key };
        const lot = plan.lots[key];
        if (!lot) return;
        const [x, z] = at(lot.x + lot.w / 2, lot.z + lot.d / 2);
        const item = { assetKey: `building.${it.key}`, buildingKey: it.key, id: it.key, x: 0, z: 0, stage: 0, w: lot.w, d: lot.d, facing: lot.face ?? 0, variant: (k + n) % 4, title: '', level: 1, next: null, upgrade: null, persona: plan.persona } as unknown as BuildingObject;
        putScaled(building(item, { palette, snow }), x, z, lot.w, lot.d, '#e8e2d6');
      });
      // houses on the plan's own house lots, as many as the community has grown
      const style = houseStyleFor(c.code);
      const homes = Math.min(plan.houses.length, 8 + residents * 4);
      for (let h = 0; h < homes; h++) {
        const t = plan.houses[h]!;
        const [x, z] = at(t.x + 0.5, t.z + 0.5);
        const item = { houseType: houseTypeFor(style, k * 97 + h), colorIndex: (k + h) % 6, facing: (k + h) % 4 } as unknown as ObjectOf<'house'>;
        putScaled(house(item), x, z, 1, 1, ROOFS[(k + h) % ROOFS.length]!);
      }
      // the island's trees
      for (const t of plan.trees) {
        const [x, z] = at(t.x + 0.5, t.z + 0.5);
        if (onWater(x * U, z * U, 10)) continue;
        treeAt.push([x, y, z, sc]);
      }
      return;
    }
    const ring = c.rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
    // candidate spots on a 40 m grid, nearest the community's middle first, inside it and dry
    const [lx, lz] = [c.label[0] / U, c.label[1] / U];
    const spots: [number, number][] = [];
    for (let dx = -40; dx <= 40; dx++)
      for (let dz = -40; dz <= 40; dz++) {
        const [x, z] = [lx + dx * 0.2, lz + dz * 0.2];
        if (inRing(ring, x * U, z * U) && !onWater(x * U, z * U, 30)) spots.push([x, z]);
      }
    spots.sort((a, b) => Math.hypot(a[0] - lx, a[1] - lz) - Math.hypot(b[0] - lx, b[1] - lz));
    const taken: [number, number, number, number][] = [];
    // houses spread over the whole community (a fixed shuffle), places gather in the middle
    const scattered = [...spots].sort((a, b) => rnd(a[0] * 31 + k, a[1] * 17) - rnd(b[0] * 31 + k, b[1] * 17));
    const place = (w: number, d: number, spread = false): [number, number] | null => {
      const [hw, hd] = [(w * TILE) / 2 + 0.03, (d * TILE) / 2 + 0.03];
      for (const [x, z] of spread ? scattered : spots) {
        const r: [number, number, number, number] = [x - hw, z - hd, x + hw, z + hd];
        if (taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) continue;
        if (!inRing(ring, r[0] * U, r[1] * U) || !inRing(ring, r[2] * U, r[3] * U) || !inRing(ring, r[0] * U, r[3] * U) || !inRing(ring, r[2] * U, r[1] * U)) continue;
        taken.push(r);
        return [x, z];
      }
      return null;
    };
    builtSteps(c.code, personas[c.code] ?? null, level).forEach((it, n) => {
      const [w, d] = it.tiles;
      const at = place(w, d);
      if (!at) return;
      const item = { assetKey: `building.${it.key}`, buildingKey: it.key, id: it.key, x: 0, z: 0, stage: 0, w, d, facing: 0, variant: (k + n) % 4, title: '', level: 1, next: null, upgrade: null, persona: personas[c.code] ?? null } as unknown as BuildingObject;
      put(building(item, { palette, snow }), at[0], y, at[1], w, d, '#e8e2d6');
    });
    // houses: a few per resident, in the community's own style
    const style = houseStyleFor(c.code);
    const homes = Math.min(80, 8 + residents * 4);
    for (let h = 0; h < homes; h++) {
      const at = place(1, 1, true);
      if (!at) break;
      const item = { houseType: houseTypeFor(style, k * 97 + h), colorIndex: (k + h) % 6, facing: (k + h) % 4 } as unknown as ObjectOf<'house'>;
      put(house(item), at[0], y, at[1], 1, 1, ROOFS[(k + h) % ROOFS.length]!);
    }
  };
  shapes.communities.forEach((c, k) => {
    detail = [];
    simple = [];
    layTown(c, k);
    if (detail.length === 0 && simple.length === 0) return;
    // the town's ground area: every part's footprint
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of simple.length > 0 ? simple : detail) {
      x0 = Math.min(x0, b.p[0] - b.s[0] / 2);
      x1 = Math.max(x1, b.p[0] + b.s[0] / 2);
      z0 = Math.min(z0, b.p[2] - b.s[2] / 2);
      z1 = Math.max(z1, b.p[2] + b.s[2] / 2);
    }
    chunks.set(c.code, { key: c.code, bounds: [x0, z0, x1, z1], detail, simple });
  });
  for (const ch of chunks.values()) ch.detail = withLights(withSnow(ch.detail, snow), lightsOn);
  return { chunks: [...chunks.values()], treeAt };
}

/** `?tour` on the dev server (M33 prototype): the illustrated "tourist map" towns. */
const TOUR = import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('tour');

/** Houses a community has on the tourist map, as a share of its free land, by development level. */
const TOUR_FILL = [0, 0.2, 0.4, 0.62, 0.82];
const TOUR_GRID = 0.3; // map units between house spots
/** Downtown tower models on the map, relative to the island's tile size. */
const TOWER_SCALE = 1.8;
const WALLS = ['#f6efe3', '#efe6d6', '#f3e9e2', '#e9eef2', '#f2ecd9'];

/**
 * The tourist-map towns (M33 prototype; requirement.md v1.59 §9 replacement under review): every
 * lived-in community fills with small houses from its middle out as it grows (one shared house
 * shape, drawn instanced, in the community's own roof colours, snow-capped in winter); its places
 * stand out enlarged: the Welcome sign from level 1, the Community Hall from 2, persona places
 * from 3 and the signature landmark, three and a half times its size, at level 4; a crane where
 * something is being built.
 */
function buildTourTowns(shapes: Shapes, world: World, plans: Record<string, MapTown>, snow: boolean, lightsOn: boolean) {
  const palette = scenePalette(snow);
  const walls: Item[] = [], roofs: Item[] = [];
  const heroes: BoxPart[] = [];
  /** the communities' own trees: x, y, z, size */
  const treeAt: [number, number, number, number][] = [];
  shapes.communities.forEach((c, k) => {
    const st = LIVED[c.code];
    const plan = plans[c.code];
    if (!st || !plan || st[0] <= 0) return;
    const level = Math.min(4, st[0]);
    const y = world.tops[k]!;
    const [tx0, tz0, tx1, tz1] = plan.bounds;
    let mx0 = Infinity, mz0 = Infinity, mx1 = -Infinity, mz1 = -Infinity;
    for (const r of c.rings) {
      const [a, b, e, f] = bounds(r);
      mx0 = Math.min(mx0, a / U);
      mz0 = Math.min(mz0, b / U);
      mx1 = Math.max(mx1, e / U);
      mz1 = Math.max(mz1, f / U);
    }
    const sx = (mx1 - mx0) / (tx1 - tx0), sz = (mz1 - mz0) / (tz1 - tz0);
    const sc = (sx + sz) / 2;
    const at = (tx: number, tz: number): [number, number] => [mx0 + (tx - tx0) * sx, mz0 + (tz - tz0) * sz];
    // enlarged places, in the order they come with the community's growth
    const keys = Object.keys(plan.lots);
    const pick = (pred: (key: string) => boolean, n: number) => keys.filter(pred).slice(0, n);
    // at most two enlarged places a community, so they read on their own (operator, 2026-12-04):
    // the Welcome sign at level 1, the Hall from 2, a persona place at 3, the landmark at 4
    const landmark = pick((key) => key.startsWith('landmark.') && !key.startsWith('landmark-'), 1);
    const hall = pick((key) => key === 'community-hall', 1);
    const hero: { key: string; scale: number }[] =
      level >= 4 && landmark.length ? [{ key: landmark[0]!, scale: 2 }, ...hall.map((key) => ({ key, scale: 1.1 }))]
      : level >= 3 ? [...hall.map((key) => ({ key, scale: 1.3 })), ...pick((key) => key.startsWith('place.'), 1).map((key) => ({ key, scale: 1.6 }))]
      : level >= 2 ? hall.map((key) => ({ key, scale: 1.4 }))
      : pick((key) => key === 'welcome-sign', 1).map((key) => ({ key, scale: 1.8 }));
    const keepClear: [number, number, number][] = [];
    // where each enlarged place stands: its lot, nudged away from the ones placed before it
    const spots0 = hero.map(({ key, scale }) => {
      const lot = plan.lots[key]!;
      const [w0, d0] = (lot.face ?? 0) % 2 ? [lot.d, lot.w] : [lot.w, lot.d];
      return { at: at(lot.x + lot.w / 2, lot.z + lot.d / 2), r: (Math.hypot(w0, d0) * sc * scale) / 2 };
    });
    for (let i = 1; i < spots0.length; i++)
      for (let j = 0; j < i; j++) {
        const a = spots0[i]!, b = spots0[j]!;
        let dx = a.at[0] - b.at[0], dz = a.at[1] - b.at[1];
        const dist = Math.hypot(dx, dz) || 1e-3;
        if (dist >= a.r + b.r) continue;
        if (dist < 1e-2) [dx, dz] = [1, 0];
        const push = (a.r + b.r - dist) / Math.hypot(dx, dz);
        a.at = [a.at[0] + dx * push, a.at[1] + dz * push];
      }
    hero.forEach(({ key, scale }, n) => {
      const lot = plan.lots[key]!;
      const [x, z] = spots0[n]!.at;
      // The map is always seen from the south: places show their front (+z) to the camera whatever
      // way their island lot faces (operator, 2026-12-04). An odd turn stored the lot's size swapped.
      const [w, d] = (lot.face ?? 0) % 2 ? [lot.d, lot.w] : [lot.w, lot.d];
      const item = { assetKey: `building.${key}`, buildingKey: key, id: key, x: 0, z: 0, stage: 0, w, d, facing: 0, variant: (k + n) % 4, title: '', level: 1, next: null, upgrade: null, persona: plan.persona } as unknown as BuildingObject;
      const s = sc * scale;
      for (const b of building(item, { palette, snow })) heroes.push({ ...b, p: [x + b.p[0] * s, y + b.p[1] * s, z + b.p[2] * s], s: [b.s[0] * s, b.s[1] * s, b.s[2] * s] });
      keepClear.push([x, z, (Math.max(w, d) * s) / 2 + TOUR_GRID * 0.6]);
    });
    // a crane over the first place being built
    const site = (BUILDING[c.code] ?? []).map((key) => plan.lots[key]).find((l) => l);
    if (site) {
      const [x, z] = at(site.x + site.w / 2, site.z + site.d / 2);
      const h = 1.1;
      heroes.push(box('solid', x, y, z, 0.07, h, 0.07, '#f2b134'), box('solid', x + 0.22, y + h, z, 0.6, 0.06, 0.06, '#f2b134'), box('solid', x - 0.12, y + h - 0.12, z, 0.14, 0.12, 0.12, '#5b6472'));
      keepClear.push([x, z, 0.35]);
    }
    // houses on a grid inside the community, from its middle out, off the water and the places
    const ring = c.rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
    const g = bandRing(ring);
    const [lx, lz] = [c.label[0] / U, c.label[1] / U];
    const spots: [number, number][] = [];
    for (let x = mx0 + TOUR_GRID / 2; x < mx1; x += TOUR_GRID)
      for (let z = mz0 + TOUR_GRID / 2; z < mz1; z += TOUR_GRID) {
        // a little jitter so rows do not look like a grid
        const jx = x + (rnd(x * 7.1, z * 3.3) - 0.5) * TOUR_GRID * 0.5, jz = z + (rnd(x * 2.7, z * 9.1) - 0.5) * TOUR_GRID * 0.5;
        if (!inBandedRing(g, jx * U, jz * U) || onWater(jx * U, jz * U, 25)) continue;
        if (keepClear.some(([hx, hz, r]) => Math.hypot(jx - hx, jz - hz) < r)) continue;
        spots.push([jx, jz]);
      }
    spots.sort((a, b) => Math.hypot(a[0] - lx, a[1] - lz) - Math.hypot(b[0] - lx, b[1] - lz));
    const n = Math.round(spots.length * TOUR_FILL[level]!);
    // the island's trees, more of them as the community grows
    plan.trees.forEach((t, i) => {
      if (i % 8 >= level) return;
      const [x, z] = at(t.x + 0.5, t.z + 0.5);
      if (!onWater(x * U, z * U, 10) && !keepClear.some(([hx, hz, r]) => Math.hypot(x - hx, z - hz) < r)) treeAt.push([x, y, z, sc * 1.4]);
    });
    if (plan.persona === 'downtown') {
      // downtown: our tower models, tallest kinds in the middle, apartment blocks around them,
      // spaced so each one reads (operator, 2026-12-04: boxes everywhere were too much)
      const placed: [number, number, number][] = [];
      const put = (fn: (seed: number) => BoxPart[], x: number, z: number, room: number, seedN: number) => {
        const parts = fn(seedN);
        const e = extent(parts);
        const m = sc * TOWER_SCALE;
        for (const b of parts) heroes.push({ ...b, p: [x + (b.p[0] - e.cx / V) * m, y + b.p[1] * m, z + (b.p[2] - e.cz / V) * m], s: [b.s[0] * m, b.s[1] * m, b.s[2] * m] });
        placed.push([x, z, room]);
      };
      const free = (x: number, z: number, room: number) => placed.every(([px, pz, pr]) => Math.hypot(x - px, z - pz) >= room + pr);
      const towers = [officeTower, glassOffice, condoTower, slabTower, monolithTower];
      const maxTowers = [0, 3, 6, 10, 14][level]!, maxBlocks = [0, 4, 6, 8, 10][level]!;
      let t = 0, bl = 0;
      for (const [x, z] of spots) {
        if (t < maxTowers && free(x, z, sc * 0.45 * TOWER_SCALE)) put(towers[(t + k) % towers.length]!, x, z, sc * 0.45 * TOWER_SCALE, k * 31 + t++);
        else if (t >= maxTowers && bl < maxBlocks && free(x, z, sc * 0.38 * TOWER_SCALE)) put(apartmentBlock, x, z, sc * 0.38 * TOWER_SCALE, k * 17 + bl++);
        if (t >= maxTowers && bl >= maxBlocks) break;
      }
      return;
    }
    const roofBase = ROOFS[Math.floor(hash(c.code, 3) * ROOFS.length)]!;
    const roofAlt = ROOFS[Math.floor(hash(c.code, 5) * ROOFS.length)]!;
    for (let i = 0; i < n; i++) {
      const [x, z] = spots[i]!;
      const big = rnd(x * 5.3, z * 1.7) > 0.8 ? 1.25 : 1;
      const r = Math.floor(rnd(x, z) * 4) * (Math.PI / 2);
      walls.push({ p: [x, y, z], s: [0.15 * big, 0.11 * big, 0.15 * big], c: lightsOn ? '#ffe7a8' : WALLS[i % WALLS.length]!, r });
      roofs.push({ p: [x, y + 0.11 * big, z], s: [0.12 * big, 0.1 * big, 0.12 * big], c: snow ? '#f7f9fc' : i % 3 === 0 ? roofAlt : roofBase, r: r + Math.PI / 4 });
    }
  });
  return { walls, roofs, treeAt, heroes: withLights(withSnow(heroes, snow), lightsOn) };
}

/** One community's town on the map: full models and the light version (M32). */
interface TownChunk {
  /** The community's code. */
  key: string;
  /** Its ground area: x0, z0, x1, z1 in map units. */
  bounds: [number, number, number, number];
  detail: BoxPart[];
  simple: BoxPart[];
}

/** Nose Hill: a big terraced hill on its park, in the season's grass colours (green, golden, brown or snowy). */
function NoseHill({ at, y, grass }: { at: [number, number]; y: number; grass: string[] }) {
  const geo = useMemo(() => new CylinderGeometry(1, 1.04, 1, 30, 1), []);
  const steps = 6;
  // six terraces, alternating a little darker and lighter than the season's open-grass colour
  const colours = useMemo(() => [0, 1, 2, 3, 4, 5].map((i) => new Color(grass[i % grass.length]!).multiplyScalar(i % 2 ? 0.95 : 1.03).getStyle()), [grass]);
  return (
    <group position={[at[0] / U, y, at[1] / U]}>
      {colours.slice(0, steps).map((colour, i) => (
        <mesh key={i} geometry={geo} position={[0.35 * i, 0.3 + i * 0.55, -0.25 * i]} scale={[8 * (1 - i / (steps + 0.8)), 0.55, 6.3 * (1 - i / (steps + 0.8))]} castShadow receiveShadow>
          <meshStandardMaterial color={colour} roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

/** A line as a path: points, running distance, and a sampler (position and heading at a distance). */
function linePath(points: number[]) {
  const pts: [number, number][] = [];
  for (let i = 0; i < points.length; i += 2) pts.push([points[i]! / U, points[i + 1]! / U]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  const at = (d: number): [number, number, number] => {
    const dd = Math.min(total, Math.max(0, d));
    let lo = 1, hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! < dd) lo = mid + 1;
      else hi = mid;
    }
    const [a, b] = [pts[lo - 1]!, pts[lo]!];
    const f = (dd - cum[lo - 1]!) / Math.max(1e-6, cum[lo]! - cum[lo - 1]!);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
  };
  /** Distance along the line of the point nearest to (x, z). */
  const project = (x: number, z: number): number => {
    let best = Infinity, bestD = 0;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1]!, pts[i]!];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
      const e = Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
      if (e < best) {
        best = e;
        bestD = cum[i - 1]! + t * Math.sqrt(len2);
      }
    }
    return bestD;
  };
  return { total, at, project };
}

/**
 * CTrain sizes on one scale, about 2.5× the real ones so they read on the map: a car of about
 * 60 m (real ~25 m), the track about 30 m wide (real double track ~12 m).
 */
const CAR = 0.24;
const CAR_GAP = 0.025;
const TRACK_HALF = 0.06;
const RAIL_GAUGE = 0.028;
const SPEED = 1.1; // units per second at cruising speed
const DWELL = 2.5; // seconds at each station

/**
 * Where a train is at time t: it runs station to station, easing out of and into each one, waits
 * at the platform, and turns back at the end of the line.
 */
function trainSchedule(stops: number[]) {
  const legs: { from: number; to: number; start: number; run: number }[] = [];
  let t = 0;
  const order = [...stops, ...stops.slice(1, -1).reverse()];
  for (let i = 0; i < order.length; i++) {
    const from = order[i]!, to = order[(i + 1) % order.length]!;
    const run = Math.max(1.5, Math.abs(to - from) / SPEED);
    legs.push({ from, to, start: t, run });
    t += run + DWELL;
  }
  const cycle = t;
  return {
    cycle,
    at(time: number): { d: number; dir: number } {
      const tt = ((time % cycle) + cycle) % cycle;
      let leg = legs[legs.length - 1]!;
      for (const l of legs) if (tt >= l.start) leg = l;
      const into = tt - leg.start;
      const dir = Math.sign(leg.to - leg.from) || 1;
      if (into >= leg.run) return { d: leg.to, dir };
      const f = into / leg.run;
      const eased = f * f * (3 - 2 * f); // gentle start and stop
      return { d: leg.from + (leg.to - leg.from) * eased, dir };
    },
  };
}

/** CTrain: ballast and rails, platforms with canopies in the line colour, and three-car trains that stop at every station. */
/** Chaikin corner cutting: rounds a polyline's corners (units, [x, z] pairs). */
function smoothLine(pts: [number, number][], rounds = 3): [number, number][] {
  let out = pts;
  for (let r = 0; r < rounds; r++) {
    const next: [number, number][] = [out[0]!];
    for (let i = 0; i < out.length - 1; i++) {
      const [a, b] = [out[i]!, out[i + 1]!];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    next.push(out[out.length - 1]!);
    out = next;
  }
  return out;
}

/** Points every `step` units along a polyline. */
function resample(pts: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [pts[0]!];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = step - carry;
    while (t <= len) {
      out.push([a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len]);
      t += step;
    }
    carry = len - (t - step);
  }
  const last = pts[pts.length - 1]!;
  if (Math.hypot(last[0] - out[out.length - 1]![0], last[1] - out[out.length - 1]![1]) > 0.01) out.push(last);
  return out;
}

/** A polyline (units) as a path: running distance, sampler, nearest point. */
function unitPath(pts: [number, number][]) {
  const flat: number[] = [];
  for (const [x, z] of pts) flat.push(x * U, z * U);
  return linePath(flat);
}

/** Per-point side normals of a polyline (mitred, so ribbons stay even round curves). */
function sideNormals(pts: [number, number][]): [number, number][] {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dz) || 1;
    return [-dz / l, dx / l];
  });
}

/**
 * A box-section ribbon along a polyline (top, bottom and both sides), skipping segments where
 * `skip` is true: one smooth mesh, so curves never zigzag.
 */
function ribbon(pts: [number, number][], offset: number, half: number, yTopAt: number | number[], thick: number, skip?: boolean[]): BufferGeometry {
  const nrm = sideNormals(pts);
  const L = (i: number, side: number): [number, number] => [pts[i]![0] + nrm[i]![0] * (offset + side * half), pts[i]![1] + nrm[i]![1] * (offset + side * half)];
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const yAt = (i: number) => (typeof yTopAt === 'number' ? yTopAt : yTopAt[i]!);
  for (let i = 0; i < pts.length - 1; i++) {
    if (skip?.[i] && skip?.[i + 1]) continue;
    const [l0, r0, l1, r1] = [L(i, 1), L(i, -1), L(i + 1, 1), L(i + 1, -1)];
    const [t0, t1] = [yAt(i), yAt(i + 1)];
    const [b0, b1] = [t0 - thick, t1 - thick];
    quad([l0[0], t0, l0[1]], [l1[0], t1, l1[1]], [r1[0], t1, r1[1]], [r0[0], t0, r0[1]]);
    quad([r0[0], b0, r0[1]], [r1[0], b1, r1[1]], [l1[0], b1, l1[1]], [l0[0], b0, l0[1]]);
    quad([l0[0], b0, l0[1]], [l1[0], b1, l1[1]], [l1[0], t1, l1[1]], [l0[0], t0, l0[1]]);
    quad([r0[0], t0, r0[1]], [r1[0], t1, r1[1]], [r1[0], b1, r1[1]], [r0[0], b0, r0[1]]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}

/**
 * CTrain as an elevated guideway (reference: docs/references/ctrain, BOW-01, VIA-02): one smooth
 * concrete deck per line at one height above all the land, so it never sinks into a higher
 * community or breaks at a step; piers down to the ground, and over the rivers the same deck is
 * the bridge. Where the Blue Line shares the Red Line's track downtown (7 Avenue) it runs on the
 * Red Line's track and the shared stations are one platform with both line colours. Three-car
 * trains stop at every station.
 */
function Ctrain({ shapes, heightAt, sections, lit }: { shapes: Shapes; heightAt: (x: number, z: number) => number; sections: { kind: string; points: number[] }[]; lit: boolean }) {
  const lines = useMemo(() => {
    const raw = (shapes.ctrain?.lines ?? []).map((l) => {
      const pts: [number, number][] = [];
      for (let i = 0; i < l.points.length; i += 2) pts.push([l.points[i]! / U, l.points[i + 1]! / U]);
      return { line: l, pts: resample(smoothLine(pts), 0.12) };
    });
    const red = raw.find((r) => r.line.line === 'Red');
    const redPath = red ? unitPath(red.pts) : null;
    return raw.map((r) => {
      // the Blue Line snaps onto the Red Line's track where they run side by side (within 90 m)
      let pts = r.pts;
      let shared = pts.map(() => false);
      if (redPath && r !== red) {
        const snapped = pts.map(([x, z]) => {
          const [px, pz] = redPath.at(redPath.project(x, z));
          return Math.hypot(px - x, pz - z) < 0.36 ? ([px, pz] as [number, number]) : null;
        });
        shared = snapped.map((v) => v !== null);
        pts = pts.map((p, i) => snapped[i] ?? p);
      }
      const path = unitPath(pts);
      return { line: r.line, pts, shared, path };
    });
  }, [shapes]);

  /**
   * The track's height and kind at every point (OpenStreetMap tags, docs/references/ctrain):
   * - at grade (most of it, e.g. the Crowchild Trail median to Tuscany): on a low ballast bank at the
   *   highest ground beside it, smoothed over about 1 km, filled down to the ground, no piers;
   * - bridge (ways tagged bridge, rivers included): lifted onto a concrete deck on piers, with ramps;
   * - tunnel (ways tagged tunnel, runs of 180 m or more): no track, ramps down to portals, trains hidden.
   */
  const profiles = useMemo(() => {
    const ways = (kind: string) =>
      sections.filter((x) => x.kind === kind).map((x) => {
        const pts: [number, number][] = [];
        for (let k = 0; k < x.points.length; k += 2) pts.push([x.points[k]! / U, x.points[k + 1]! / U]);
        return pts;
      });
    const near = (list: [number, number][][], x: number, z: number, r: number) =>
      list.some((pts) => {
        for (let k = 1; k < pts.length; k++) {
          const [a, b] = [pts[k - 1]!, pts[k]!];
          const dx = b[0] - a[0], dz = b[1] - a[1];
          const l2 = dx * dx + dz * dz || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
          if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < r) return true;
        }
        return false;
      });
    const tunnels = ways('tunnel');
    const bridges = ways('bridge');
    const runs = (flags: boolean[], min: number) => {
      for (let k = 0; k < flags.length; ) {
        if (!flags[k]) {
          k++;
          continue;
        }
        let e = k;
        while (e < flags.length && flags[e]) e++;
        if (e - k < min) for (let q = k; q < e; q++) flags[q] = false;
        k = e;
      }
      return flags;
    };
    return lines.map((l) => {
      const n = l.pts.length;
      const nrm = sideNormals(l.pts);
      const under = runs(l.pts.map(([x, z]) => near(tunnels, x, z, 0.12)), 6);
      const bridge = l.pts.map(([x, z]) => near(bridges, x, z, 0.1));
      // the ground beside the track (both sides and the middle)
      const hi: number[] = [], lo: number[] = [];
      l.pts.forEach(([x, z], k) => {
        const hs = [-0.12, 0, 0.12].map((o) => heightAt(x + nrm[k]![0] * o, z + nrm[k]![1] * o));
        hi.push(Math.max(...hs));
        lo.push(Math.min(...hs));
      });
      const W = 8;
      const peak = hi.map((_, k) => Math.max(...hi.slice(Math.max(0, k - W), k + W + 1)));
      const grade = peak.map((_, k) => {
        const part = peak.slice(Math.max(0, k - W), k + W + 1);
        return Math.max(part.reduce((a, b) => a + b, 0) / part.length, hi[k]!) + 0.03;
      });
      // distance in points to the nearest flagged point (for ramps)
      const distTo = (flags: boolean[], k: number, reach: number) => {
        for (let d = 0; d <= reach; d++) if (flags[k - d] || flags[k + d]) return d;
        return Infinity;
      };
      const ease = (f: number) => f * f * (3 - 2 * f);
      const LIFT = 0.28, RAMP = 6;
      const lift = l.pts.map((_, k) => {
        const d = distTo(bridge, k, RAMP);
        return d === Infinity ? 0 : LIFT * ease(1 - d / (RAMP + 1));
      });
      const y = l.pts.map((_, k) => {
        if (under[k]) return lo[k]! - 0.2;
        const d = distTo(under, k, RAMP);
        const top = grade[k]! + lift[k]!;
        if (d === Infinity) return top;
        return lo[k]! - 0.02 + (top - lo[k]! + 0.02) * ease(d / RAMP);
      });
      const portals: { i: number; outward: number }[] = [];
      for (let k = 1; k < n; k++) if (under[k] !== under[k - 1]) portals.push({ i: under[k] ? k : k - 1, outward: under[k] ? -1 : 1 });
      const lifted = lift.map((v) => v > 0.12);
      return { under, y, lo, lifted, portals };
    });
  }, [lines, sections, heightAt]);

  /** Stations: projected onto their line; stations of both lines close together become one. */
  const stations = useMemo(() => {
    const raw = (shapes.ctrain as { stations?: { name: string; at: [number, number]; lines: string[] }[] } | undefined)?.stations ?? [];
    const out: { x: number; z: number; ang: number; colours: string[]; d: Record<string, number> }[] = [];
    for (const st of raw) {
      const main = lines.find((l) => st.lines.includes(l.line.line) && l.line.line === 'Red') ?? lines.find((l) => st.lines.includes(l.line.line));
      if (!main) continue;
      const dMain = main.path.project(st.at[0] / U, st.at[1] / U);
      const [x, z, ang] = main.path.at(dMain);
      const near = out.find((o) => Math.hypot(o.x - x, o.z - z) < 0.5);
      const colours = st.lines.map((n) => lines.find((l) => l.line.line === n)?.line.colour).filter((c): c is string => !!c);
      if (near) {
        for (const c of colours) if (!near.colours.includes(c)) near.colours.push(c);
        continue;
      }
      out.push({ x, z, ang, colours, d: {} });
    }
    // every line stops at every station on its track (shared ones included)
    for (const st of out) for (const l of lines) {
      const d = l.path.project(st.x, st.z);
      const [px, pz] = l.path.at(d);
      if (Math.hypot(px - st.x, pz - st.z) < 0.3) st.d[l.line.line] = d;
    }
    return out;
  }, [shapes, lines]);

  const schedules = useMemo(
    () =>
      lines.map((l) => {
        const stops = stations.map((s) => s.d[l.line.line]).filter((d): d is number => d !== undefined && d > 0.5 && d < l.path.total - 0.5).sort((a, b) => a - b);
        return trainSchedule([0, ...stops, l.path.total]);
      }),
    [lines, stations],
  );

  const geos = useMemo(() => {
    const bank: BufferGeometry[] = [];
    const deck: BufferGeometry[] = [];
    const rails: BufferGeometry[] = [];
    lines.forEach((l, li) => {
      const pr = profiles[li]!;
      const gone = l.pts.map((_, k) => pr.under[k]! || (l.line.line !== 'Red' && l.shared[k]!));
      // at grade: a ballast bank down to the ground; lifted: a thin concrete deck
      const bankThick = Math.max(...l.pts.map((_, k) => (gone[k] || pr.lifted[k] ? 0 : pr.y[k]! - pr.lo[k]! + 0.03)), 0.05);
      bank.push(ribbon(l.pts, 0, TRACK_HALF, pr.y, bankThick, gone.map((g, k) => g || pr.lifted[k]!)));
      deck.push(ribbon(l.pts, 0, TRACK_HALF, pr.y, 0.05, gone.map((g, k) => g || !pr.lifted[k])));
      for (const side of [-RAIL_GAUGE, RAIL_GAUGE]) rails.push(ribbon(l.pts, side, 0.006, pr.y.map((v) => v + 0.012), 0.012, gone));
    });
    return { bank: mergeGeometries(bank)!, deck: mergeGeometries(deck)!, rails: mergeGeometries(rails)! };
  }, [lines, profiles]);

  const parts = useMemo(() => {
    const out: BoxPart[] = [];
    lines.forEach((l, li) => {
      const pr = profiles[li]!;
      // piers only under lifted (bridge) sections
      for (let k = 2; k < l.pts.length; k += 3) {
        if (!pr.lifted[k] || pr.under[k] || (l.line.line !== 'Red' && l.shared[k])) continue;
        const [x, z] = l.pts[k]!;
        const a = l.pts[k - 1]!, b = l.pts[Math.min(l.pts.length - 1, k + 1)]!;
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const g = heightAt(x, z);
        const top = pr.y[k]! - 0.05;
        if (top - g < 0.04) continue;
        out.push({ layer: 'solid', p: [x, (g + top - 0.02) / 2, z], s: [0.04, top - 0.02 - g, 0.04], c: '#b8bcc3' });
        out.push({ layer: 'solid', p: [x, top - 0.01, z], s: [0.05, 0.02, 0.14], c: '#aeb3bb', r: [0, -ang, 0] });
      }
      // tunnel portals: a concrete frame round a dark mouth, a grassy mound over it
      for (const pt of pr.portals) {
        const [x, z] = l.pts[pt.i]!;
        const a = l.pts[Math.max(0, pt.i - 1)]!, b = l.pts[Math.min(l.pts.length - 1, pt.i + 1)]!;
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const rot: [number, number, number] = [0, -ang, 0];
        const [nx, nz] = [-Math.sin(ang), Math.cos(ang)];
        const g = pr.lo[pt.i]!;
        const [cx, cz] = [x - Math.cos(ang) * pt.outward * 0.05, z - Math.sin(ang) * pt.outward * 0.05];
        out.push({ layer: 'solid', p: [cx, g + 0.06, cz], s: [0.1, 0.12, 0.13], c: '#2b2f36', r: rot });
        for (const side of [-0.085, 0.085]) out.push({ layer: 'solid', p: [cx + nx * side, g + 0.07, cz + nz * side], s: [0.12, 0.14, 0.035], c: '#b9bcc2', r: rot });
        out.push({ layer: 'solid', p: [cx, g + 0.15, cz], s: [0.13, 0.035, 0.21], c: '#c4c7cc', r: rot });
        const [mx, mz] = [x - Math.cos(ang) * pt.outward * 0.2, z - Math.sin(ang) * pt.outward * 0.2];
        out.push({ layer: 'solid', p: [mx, g + 0.04, mz], s: [0.26, 0.08, 0.3], c: PAL.land.open[0]!, r: rot });
      }
    });
    // stations (about 250 m platforms, to the same scale as the track and trains)
    for (const st of stations) {
      const where = lines.map((l, li) => ({ l, li, d: st.d[l.line.line] })).find((w) => w.d !== undefined);
      const pr = where ? profiles[where.li]! : null;
      const k = where && pr ? Math.min(where.l.pts.length - 1, Math.round(where.d! / 0.12)) : -1;
      const rot: [number, number, number] = [0, -st.ang, 0];
      if (pr && pr.under[k]) {
        // an underground station: a small glass entrance pavilion at street level
        const g = heightAt(st.x, st.z);
        out.push({ layer: 'solid', p: [st.x, g + 0.05, st.z], s: [0.18, 0.1, 0.12], c: '#cfe3f2', r: rot });
        out.push({ layer: 'solid', p: [st.x, g + 0.11, st.z], s: [0.2, 0.02, 0.14], c: '#f4f6f8', r: rot });
        st.colours.forEach((c, ci) => out.push({ layer: 'solid', p: [st.x, g + 0.125 + ci * 0.015, st.z], s: [0.18, 0.012, 0.12], c, r: rot }));
        continue;
      }
      const y = pr && k >= 0 ? pr.y[k]! : heightAt(st.x, st.z) + 0.05;
      const [nx, nz] = [-Math.sin(st.ang), Math.cos(st.ang)];
      for (const side of [-1, 1]) {
        const [px, pz] = [st.x + nx * side * 0.1, st.z + nz * side * 0.1];
        out.push({ layer: 'solid', p: [px, y - 0.01, pz], s: [1.0, 0.04, 0.07], c: '#e4e6ea', r: rot });
        out.push({ layer: 'solid', p: [px, y + 0.11, pz], s: [0.8, 0.015, 0.08], c: '#f4f6f8', r: rot });
        st.colours.forEach((c, ci) => {
          const off = side * (0.04 + ci * 0.012);
          out.push({ layer: 'solid', p: [px + nx * off, y + 0.1, pz + nz * off], s: [0.8, 0.012, 0.01], c, r: rot });
        });
        for (const along of [-0.35, 0.35]) out.push({ layer: 'solid', p: [px + Math.cos(st.ang) * along, y + 0.05, pz + Math.sin(st.ang) * along], s: [0.015, 0.11, 0.015], c: '#9aa1ab' });
      }
    }
    return out;
  }, [lines, stations, heightAt, profiles]);

  // three trains on the Red Line and two on the Blue, spread over the timetable
  const trains = useMemo(() => lines.flatMap((l, li) => Array.from({ length: l.line.line === 'Red' ? 3 : 2 }, (_, n) => ({ li, offset: (schedules[li]!.cycle * n) / (l.line.line === 'Red' ? 3 : 2) }))), [lines, schedules]);
  const refs = useRef<(Group | null)[]>([]);
  useFrame(({ clock }) => {
    trains.forEach((tr, ti) => {
      const { path } = lines[tr.li]!;
      const { d, dir } = schedules[tr.li]!.at(clock.elapsedTime + tr.offset);
      for (let c = 0; c < 3; c++) {
        const g = refs.current[ti * 3 + c];
        if (!g) continue;
        const cd = d - dir * (c * (CAR + CAR_GAP) + CAR / 2);
        const [x, z, ang] = path.at(cd);
        const pr = profiles[tr.li]!;
        const k = Math.min(pr.y.length - 1, Math.max(0, Math.round(cd / 0.12)));
        g.visible = !pr.under[k];
        g.position.set(x, pr.y[k]! + 0.012, z);
        g.rotation.y = -ang;
      }
    });
  });
  return (
    <>
      <mesh geometry={geos.bank} receiveShadow>
        <meshStandardMaterial color="#a39d92" roughness={0.95} />
      </mesh>
      <mesh geometry={geos.deck} castShadow receiveShadow>
        <meshStandardMaterial color="#c9ccd2" roughness={0.85} />
      </mesh>
      <mesh geometry={geos.rails}>
        <meshStandardMaterial color="#5b6068" roughness={0.5} />
      </mesh>
      <BoxBatch parts={parts} />
      {trains.flatMap((_, ti) =>
        [0, 1, 2].map((c) => (
          <group
            key={`${ti}-${c}`}
            ref={(g) => {
              refs.current[ti * 3 + c] = g;
            }}
          >
            <mesh position={[0, 0.04, 0]} castShadow>
              <boxGeometry args={[CAR, 0.07, 0.065]} />
              <meshStandardMaterial color="#f4f5f7" roughness={0.5} />
            </mesh>
            <mesh position={[0, 0.015, 0]}>
              <boxGeometry args={[CAR + 0.004, 0.016, 0.067]} />
              <meshStandardMaterial color="#c8102e" />
            </mesh>
            <mesh position={[0, 0.055, 0]}>
              <boxGeometry args={[CAR - 0.03, 0.02, 0.068]} />
              {lit ? <meshBasicMaterial color="#ffe2a0" toneMapped={false} /> : <meshStandardMaterial color="#2c3440" roughness={0.3} />}
            </mesh>
          </group>
        )),
      )}
    </>
  );
}

/** A small airliner: fuselage, wings, tail (nose towards +x). */
function Airliner({ tail }: { tail: string }) {
  return (
    <group>
      <mesh castShadow>
        <boxGeometry args={[1.0, 0.14, 0.14]} />
        <meshStandardMaterial color="#f7f9fb" />
      </mesh>
      <mesh position={[0.05, -0.02, 0]} castShadow>
        <boxGeometry args={[0.22, 0.03, 1.0]} />
        <meshStandardMaterial color="#e9edf2" />
      </mesh>
      <mesh position={[-0.42, 0.02, 0]}>
        <boxGeometry args={[0.12, 0.02, 0.38]} />
        <meshStandardMaterial color="#e9edf2" />
      </mesh>
      <mesh position={[-0.42, 0.14, 0]}>
        <boxGeometry args={[0.16, 0.22, 0.03]} />
        <meshStandardMaterial color={tail} />
      </mesh>
    </group>
  );
}

/**
 * Planes at YYC: one comes in from the south and lands on 35L, rolling out and turning off; one
 * runs down 35R and takes off to the north. They take turns, so the airport always looks busy.
 */
function AirportTraffic({ runways, y }: { runways: Land['runways']; y: number }) {
  const lander = useRef<Group>(null);
  const landerPitch = useRef<Group>(null);
  const leaver = useRef<Group>(null);
  const leaverPitch = useRef<Group>(null);
  const r35L = runways.find((r) => r.name === '17R/35L');
  const r35R = runways.find((r) => r.name === '17L/35R');
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // runway "a" is the north end, "b" the south end; both planes fly north
    const fly = (g: Group | null, pitch: Group | null, rw: typeof r35L, phase: number, landing: boolean) => {
      if (!g || !pitch || !rw) return;
      const [ax, az, bx, bz] = [rw.a[0] / U, rw.a[1] / U, rw.b[0] / U, rw.b[1] / U];
      const len = Math.hypot(ax - bx, az - bz);
      const [ux, uz] = [(ax - bx) / len, (az - bz) / len];
      const period = 28;
      const k = ((t + phase) % period) / period;
      let along = 0, height = 0, nose = 0;
      let visible = true;
      if (landing) {
        if (k < 0.4) {
          // the approach: down the glide path from 14 units out
          const f = k / 0.4;
          along = -14 * (1 - f) + 0.8 * f;
          height = 3 * (1 - f) + 0.08;
          nose = -0.08;
        } else if (k < 0.65) {
          // the roll-out, slowing down
          const f = (k - 0.4) / 0.25;
          along = 0.8 + (len * 0.6 - 0.8) * (1 - (1 - f) * (1 - f));
          height = 0.08;
        } else visible = false;
      } else {
        if (k < 0.3) {
          // the take-off run, speeding up
          const f = k / 0.3;
          along = 0.5 + len * 0.55 * f * f;
          height = 0.08;
        } else if (k < 0.55) {
          // lift-off and climb out to the north
          const f = (k - 0.3) / 0.25;
          along = 0.5 + len * 0.55 + 16 * f;
          height = 0.08 + 4 * f * f;
          nose = 0.18;
        } else visible = false;
      }
      g.visible = visible;
      g.position.set(bx + ux * along, y + 0.05 + height, bz + uz * along);
      g.rotation.y = -Math.atan2(uz, ux);
      pitch.rotation.z = nose;
    };
    fly(lander.current, landerPitch.current, r35L, 0, true);
    fly(leaver.current, leaverPitch.current, r35R, 14, false);
  });
  return (
    <>
      <group ref={lander}>
        <group ref={landerPitch}>
          <Airliner tail="#c8102e" />
        </group>
      </group>
      <group ref={leaver}>
        <group ref={leaverPitch}>
          <Airliner tail="#2f6db5" />
        </group>
      </group>
    </>
  );
}


/**
 * Community names at the middle of their land, one size at every zoom; only the names that fit
 * show (fittingNames), fading in and out. My community's tag and the picked community's pin.
 */
function Pins({ shapes, tops, zoom, picked, names, onPick }: { shapes: Shapes; tops: number[]; zoom: number; picked: number | null; names: boolean; onPick: (k: number) => void }) {
  const portal = useHtmlPortal();
  const nameStyle = 'whitespace-nowrap text-center font-extrabold leading-[14px] text-slate-800 [text-shadow:0_0_2px_#fff,0_0_3px_#fff,0_1px_3px_rgba(255,255,255,0.9)]';
  const areas = useMemo(() => shapes.communities.map((c) => c.rings.reduce((a, r) => a + ringArea(r), 0)), [shapes]);
  // recomputed only in steps of zoom (about 12 %), never while panning
  const step = Math.round(Math.log(zoom) / Math.log(1.12));
  const shown = useMemo(() => fittingNames(shapes, tops, areas, Math.pow(1.12, step), picked, MINE), [shapes, tops, areas, step, picked]);
  const named = shapes.communities.map((c, k) => ({ c, k })).filter(({ c }) => c.code !== MINE);
  const pickedC = picked !== null ? shapes.communities[picked] : undefined;
  const status = pickedC ? LIVED[pickedC.code] : undefined;
  const mineK = shapes.communities.findIndex((c) => c.code === MINE);
  return (
    <>
      {named.map(({ c, k }) => (
        <Html key={`n-${c.code}`} portal={portal} position={[c.label[0] / U, tops[k]! + 0.35, c.label[1] / U]} center zIndexRange={[16, 10]} style={{ pointerEvents: 'none' }}>
          <span className={`block text-[12px] transition-opacity duration-200 ${nameStyle}`} style={{ opacity: names && shown.has(k) ? 1 : 0 }}>
            {nameLines(c.name).map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </span>
        </Html>
      ))}
      {mineK >= 0 && picked !== mineK && (
        <Html portal={portal} position={[shapes.communities[mineK]!.label[0] / U, tops[mineK]! + 1.1, shapes.communities[mineK]!.label[1] / U]} center zIndexRange={[20, 10]}>
          <button type="button" onClick={() => onPick(mineK)} style={{ pointerEvents: 'auto' }} className="whitespace-nowrap rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-md ring-2 ring-orange-200">
            🏠 {shapes.communities[mineK]!.name}
          </button>
        </Html>
      )}
      {pickedC && picked !== null && (
        // always on top of the names (their room is kept free by fittingNames)
        <Html portal={portal} position={[pickedC.label[0] / U, tops[picked]! + PIN_LIFT, pickedC.label[1] / U]} center zIndexRange={[9000, 8990]} style={{ zIndex: 9000 }}>
          <div className="flex flex-col items-center" style={{ pointerEvents: 'none' }}>
            <div className={`whitespace-nowrap rounded-2xl px-3 py-1.5 text-center shadow-lg ${pickedC.code === MINE ? 'bg-orange-500 text-white' : 'bg-white text-slate-800'}`}>
              <div className="text-[12px] font-extrabold">{pickedC.name}</div>
              <div className="text-[11px] font-semibold opacity-80">{status ? `LV.${status[0]} · 👥 ${status[1]}` : 'Nobody yet · be the first!'}</div>
            </div>
            <span className={`-mt-1.5 h-3 w-3 rotate-45 ${pickedC.code === MINE ? 'bg-orange-500' : 'bg-white'}`} />
          </div>
        </Html>
      )}
    </>
  );
}

/** Camera helpers for the zoom buttons and the minimap, and the view the pins follow. */
function CameraRig({ apiRef, onView, start }: { apiRef: React.RefObject<CameraApi | null>; onView: (v: View) => void; start: { x: number; z: number; zoom: number } }) {
  const camera = useThree((s) => s.camera) as OrthoCam;
  const getState = useThree((s) => s.get);
  const controls = useThree((s) => s.controls) as unknown as { target: { x: number; z: number; set: (x: number, y: number, z: number) => void }; update: () => void } | null;
  const last = useRef<View>({ zoom: 0, x: 0, z: 0 });
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !controls) return;
    started.current = true;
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
        camera.zoom = Math.min(MAX_ZOOM, Math.max(2, camera.zoom * f));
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


/** The five puffs of one cloud (offsets and sizes), relative to its middle. */
const PUFFS: [number, number, number, number][] = [[-0.9, 0, 0, 0.75], [0, 0.25, -0.1, 1.0], [0.9, 0.05, 0.1, 0.7], [0.3, -0.1, 0.5, 0.6], [-0.4, 0.45, 0.2, 0.55]];

/**
 * Clouds drifting with the real wind and wrapping round the city; more and greyer when it is
 * cloudy (`cloudiness` 0–1), whiter on clear days.
 */
function CloudLayer({ clouds, width, height, wind, cloudiness }: { clouds: Decor['clouds']; width: number; height: number; wind: { x: number; z: number; strength: number }; cloudiness: number }) {
  const ref = useRef<InstancedMesh>(null);
  const shown = Math.max(4, Math.round(clouds.length * (0.35 + 0.65 * cloudiness)));
  const grey = new Color('#ffffff').lerp(new Color('#9aa3b2'), cloudiness * 0.8);
  const shade = grey.clone().multiplyScalar(0.92);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < shown * PUFFS.length; i++) mesh.setColorAt(i, PUFFS[i % PUFFS.length]![1] > 0.2 ? grey : shade);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });
  const m = useMemo(() => new Matrix4(), []);
  const q = useMemo(() => new Quaternion(), []);
  const v = useMemo(() => new Vector3(), []);
  const sc = useMemo(() => new Vector3(), []);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    // about 0.35 units (90 m) a second in a strong wind, a slow drift when calm
    const t = clock.elapsedTime * (0.12 + wind.strength * 0.35);
    const dirLen = Math.hypot(wind.x, wind.z) || 1;
    const [dx, dz] = [wind.x / dirLen, wind.z / dirLen];
    const wrap = (a: number, span: number) => ((a % span) + span) % span;
    let i = 0;
    for (let c = 0; c < shown; c++) {
      const cl = clouds[c]!;
      const cx = wrap(cl.x + dx * t * (0.8 + (cl.n % 5) * 0.08) + 10, width + 20) - 10;
      const cz = wrap(cl.z + dz * t * (0.8 + (cl.n % 5) * 0.08) + 10, height + 20) - 10;
      const bob = Math.sin(clock.elapsedTime * 0.3 + cl.n) * 0.08;
      for (const [ox, oy, oz, r] of PUFFS) {
        m.compose(v.set(cx + ox * cl.s * 1.4, cl.y + oy * cl.s + bob, cz + oz * cl.s * 1.4), q, sc.set(r * cl.s * 1.3, r * cl.s * 0.9, r * cl.s * 1.2));
        mesh.setMatrixAt(i++, m);
      }
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[GEO.puff, undefined, clouds.length * PUFFS.length]} frustumCulled={false}>
      <meshStandardMaterial flatShading roughness={1} transparent opacity={0.94} />
    </instancedMesh>
  );
}

/**
 * The weather over the whole screen, whatever the zoom or where you drag: rain, snow or both
 * falling slanted by the wind, wind streaks on windy days, lightning flashes in a storm and a haze
 * in fog. A 2D layer over the map (a map shows a whole city, so the weather covers the whole view).
 */
function ScreenWeather({ weather, wind, night }: { weather: IslandEnvironment['weather']; wind: { x: number; z: number; strength: number }; night: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rain = weather === 'rain' || weather === 'thunderstorm' || weather === 'mix';
    const snow = weather === 'snow' || weather === 'mix';
    const windy = wind.strength > 0.6;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0;
    const resize = () => {
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    // the wind pushes sideways on screen (east is to the right on this map)
    const side = wind.x * 2.2;
    const drops = Array.from({ length: rain ? (weather === 'thunderstorm' ? 320 : 240) : 0 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 9 + Math.random() * 6, l: 9 + Math.random() * 8 }));
    const flakes = Array.from({ length: snow ? 170 : 0 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 0.6 + Math.random() * 0.9, r: 1.2 + Math.random() * 1.8, ph: Math.random() * 6.3 }));
    const streaks = Array.from({ length: windy ? 9 : 0 }, () => ({ x: Math.random() * W, y: Math.random() * H, len: 60 + Math.random() * 90, v: 5 + Math.random() * 4 }));
    let flash = 0;
    let raf = 0;
    let t = 0;
    const frame = () => {
      t += 1;
      ctx.clearRect(0, 0, W, H);
      if (weather === 'fog') {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
        ctx.fillRect(0, 0, W, H);
      }
      if (rain) {
        ctx.strokeStyle = night > 0.5 ? 'rgba(190, 205, 230, 0.45)' : 'rgba(120, 150, 190, 0.5)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (const d of drops) {
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + side * 1.5, d.y + d.l);
          d.y += d.v;
          d.x += side;
          if (d.y > H) {
            d.y = -d.l;
            d.x = Math.random() * W;
          }
          if (d.x > W) d.x -= W;
          if (d.x < 0) d.x += W;
        }
        ctx.stroke();
      }
      if (snow) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        for (const f of flakes) {
          ctx.beginPath();
          ctx.arc(f.x + Math.sin(t * 0.03 + f.ph) * 6, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
          f.y += f.v;
          f.x += side * 0.35;
          if (f.y > H) {
            f.y = -4;
            f.x = Math.random() * W;
          }
          if (f.x > W) f.x -= W;
          if (f.x < 0) f.x += W;
        }
      }
      if (windy) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1.4;
        const dir = Math.sign(wind.x) || 1;
        for (const s2 of streaks) {
          ctx.beginPath();
          ctx.moveTo(s2.x, s2.y);
          ctx.quadraticCurveTo(s2.x + dir * s2.len * 0.5, s2.y - 6, s2.x + dir * s2.len, s2.y);
          ctx.stroke();
          s2.x += dir * s2.v;
          if (s2.x > W + 150 || s2.x < -150) {
            s2.x = dir > 0 ? -s2.len : W + s2.len;
            s2.y = Math.random() * H;
          }
        }
      }
      if (weather === 'thunderstorm') {
        if (flash <= 0 && Math.random() < 0.004) flash = 1;
        if (flash > 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${flash * 0.55})`;
          ctx.fillRect(0, 0, W, H);
          flash -= 0.08;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [weather, wind.x, wind.strength, night]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" />;
}

/** Camera controls for the world-map UI. */
export interface CityCamera {
  zoomBy: (factor: number) => void;
  /** Glide to a community and zoom in on it. */
  focus: (code: string) => void;
}

export interface CityStatus {
  level: number;
  residents: number;
  built: string[];
  /** Build-map keys under construction (M33 tourist map: a crane). */
  building?: string[];
}

interface CityDioramaProps {
  /** The World Map shapes (public/worldmap/calgary.json). */
  shapes: Shapes;
  statuses: Record<string, CityStatus>;
  /** My community's code, or null. */
  myCode: string | null;
  /** The community picked in the UI (its pin shows), or null. */
  picked: string | null;
  onPick: (code: string | null) => void;
  names: boolean;
  /** The server's Calgary day (YYYY-MM-DD): the season; '' before it is known. */
  calgaryDay: string;
  /** Where the camera starts (my community, else downtown). */
  startCode: string | null;
  cameraRef: React.RefObject<CityCamera | null>;
}


export function CityDiorama({ shapes, statuses, myCode, picked, onPick, names, calgaryDay, startCode, cameraRef }: CityDioramaProps) {
  // module state the builders read (set before the memos below run)
  const lived = useMemo(() => Object.fromEntries(Object.entries(statuses).filter(([, s]) => s.level > 0).map(([c, s]) => [c, [s.level, s.residents] as [number, number]])), [statuses]);
  const builtByCode = useMemo(() => Object.fromEntries(Object.entries(statuses).map(([c, s]) => [c, s.built])), [statuses]);
  LIVED = lived;
  BUILT = builtByCode;
  BUILDING = Object.fromEntries(Object.entries(statuses).map(([c, s]) => [c, s.building ?? []]));
  MINE = myCode ?? '';
  const livedKey = Object.keys(lived).sort().join(',');
  const builtKey = JSON.stringify(builtByCode);

  const [land, setLand] = useState<Land | null>(null);
  const [sections, setSections] = useState<{ kind: string; points: number[] }[]>([]);
  // every community's town plan in one file (M32); null until it has loaded
  const [plans, setPlans] = useState<Record<string, MapTown> | null>(null);
  useEffect(() => {
    if (land) splashProgress('data'); // first-load bar (M32)
  }, [land]);
  useEffect(() => {
    void fetch('/worldmap/land.json').then((r) => r.json()).then(setLand);
    void fetch('/worldmap/ctrain_sections.json').then((r) => r.json()).then((d: { sections: { kind: string; points: number[] }[] }) => setSections(d.sections));
  }, []);
  useEffect(() => {
    if (!livedKey) return;
    void fetch('/worldmap/towns.json')
      .then((r) => r.json())
      .then((d: unknown) => setPlans(decodeTowns(d)))
      // without the file, towns are laid on the community's own shape
      .catch(() => setPlans({}));
  }, [livedKey]);

  // Calgary's live weather and sun; the season from the server's Calgary day
  const live = useLiveWeather();
  const env: IslandEnvironment = useMemo(() => ({ sun: live.sun, weather: live.weather.state, wind: live.weather.wind, windFromDeg: live.weather.windFromDeg, snowCover: live.weather.snowCover }), [live]);
  const season = seasonOf(calgaryDay);
  const pal = useMemo(() => paletteFor(season, env.snowCover), [season, env.snowCover]);
  const look = useMemo(() => skyLook(env), [env]);
  const wind = useMemo(() => windVector(env), [env]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const world = useMemo(() => (land ? buildWorld(shapes, land, pal) : null), [shapes, land, pal, livedKey, myCode]);
  const decor = useMemo(() => (land && world ? decorations(shapes, land, world) : null), [shapes, land, world]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tour = useMemo(() => (TOUR && world && decor && plans ? buildTourTowns(shapes, world, plans, pal.snow, look.lightsOn) : null), [shapes, world, decor, plans, pal.snow, look.lightsOn, builtKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const towns = useMemo(() => (!TOUR && world && decor && plans ? buildTowns(shapes, world, plans, pal.snow, look.lightsOn) : null), [shapes, world, decor, plans, pal.snow, look.lightsOn, builtKey]);
  const townTrees = useMemo(() => {
    const at = towns?.treeAt ?? tour?.treeAt;
    if (!at) return null;
    const trunks: Item[] = [], crowns: Item[] = [];
    at.forEach(([x, y, z, sc], i) => {
      trunks.push({ p: [x, y, z], s: [0.08 * sc, 0.3 * sc, 0.08 * sc], c: '#8b6a4b' });
      crowns.push({ p: [x, y + 0.5 * sc, z], s: [0.32 * sc, 0.34 * sc, 0.32 * sc], c: pal.crowns[i % pal.crowns.length]!, r: i });
    });
    return { trunks, crowns };
  }, [towns, tour, pal]);
  const heightAt = useMemo(
    () => (x: number, z: number) => {
      if (!world || !land) return 0;
      const k = shapes.communities.findIndex((c) => c.rings.some((r) => inRing(r, x * U, z * U)));
      if (k >= 0) return world.tops[k]!;
      const j = land.land.findIndex((l) => l.rings.some((r) => inRing(r, x * U, z * U)));
      return j >= 0 ? world.landTops[j]! : BASE_TOP;
    },
    [shapes, world, land],
  );
  const W = typeof window !== 'undefined' ? window.innerWidth : 390;
  const start = shapes.communities.find((c) => c.code === (startCode ?? 'DNC')) ?? shapes.communities[0]!;
  const sx = start.label[0] / U;
  const sz = start.label[1] / U;
  const [view, setView] = useState<View>({ zoom: 13, x: 0, z: 0 });
  const api = useRef<CameraApi | null>(null);
  useEffect(() => {
    cameraRef.current = {
      zoomBy: (f) => api.current?.zoomBy(f),
      focus: (code) => {
        const c = shapes.communities.find((x) => x.code === code);
        if (c) api.current?.goTo(c.label[0] / U, c.label[1] / U);
      },
    };
  }, [cameraRef, shapes]);
  // full models only for the chunks on screen when zoomed in; light blocks for the rest (M32)
  const H = typeof window !== 'undefined' ? window.innerHeight : 844;
  const detailKeys = useMemo(() => (towns ? detailedChunks(towns.chunks, view, { w: W, h: H }) : new Set<string>()), [towns, view, W, H]);
  const detailKey = [...detailKeys].sort().join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lightTowns = useMemo(() => (towns ? towns.chunks.filter((c) => !detailKeys.has(c.key)).flatMap((c) => c.simple) : []), [towns, detailKey]);
  const startView = useMemo(() => ({ x: sx, z: sz, zoom: W / 30 }), [sx, sz, W]);
  const airportJ = land ? land.land.findIndex((l) => l.kind === 'airport') : -1;
  const nose = land?.landmarks.find((l) => l.key === 'nose-hill');
  const pickedK = picked ? shapes.communities.findIndex((c) => c.code === picked) : -1;

  return (
    <div className="relative isolate h-full w-full overflow-hidden" style={{ background: `linear-gradient(to bottom, ${look.bg[0]}, ${look.bg[1]}, ${look.bg[2]})` }}>
      {/* stars behind the map at night */}
      <div className="pointer-events-none absolute inset-0 transition-opacity duration-700" style={{ backgroundImage: STARS, backgroundSize: STARS_TILE, opacity: look.starsOpacity }} />
      {METER_ON && <MeterReadout lowQuality={false} />}
      {world && decor && land && (
        <Canvas dpr={[1, 1.5]} shadows gl={{ antialias: true }} aria-label="Calgary World Map">
          <FirstFrame />
          {METER_ON && <MeterProbe />}
          <OrthographicCamera makeDefault position={[sx, 70, sz + 90]} zoom={W / 30} near={-200} far={600} />
          <MapControls makeDefault target={[sx, 0, sz]} enableRotate={false} minZoom={2} maxZoom={MAX_ZOOM} zoomSpeed={1.6} screenSpacePanning />
          <hemisphereLight args={[look.hemiSky, look.hemiGround, look.ambientIntensity * 1.15]} />
          <directionalLight
            position={[sx + look.lightDir[0] * 100, Math.max(20, look.lightDir[1] * 100), sz + look.lightDir[2] * 100]}
            color={look.sunColor}
            intensity={look.sunIntensity * 1.1}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-130}
            shadow-camera-right={130}
            shadow-camera-top={130}
            shadow-camera-bottom={-130}
            shadow-camera-far={420}
            shadow-bias={-0.0005}
          />
          <mesh
            geometry={world.pieces}
            castShadow
            receiveShadow
            onClick={(e: ThreeEvent<MouseEvent>) => {
              if (e.delta > 6 || e.faceIndex == null) return;
              e.stopPropagation();
              const who = world.triOwner[e.faceIndex];
              playSound('ui-select');
              onPick(who !== undefined && who >= 0 ? shapes.communities[who]!.code : null);
            }}
          >
            <meshStandardMaterial vertexColors roughness={0.92} />
          </mesh>
          <mesh geometry={world.parks} receiveShadow>
            <meshStandardMaterial color={pal.land.park[0]} roughness={0.95} side={DoubleSide} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
          <mesh geometry={world.water} receiveShadow>
            <meshStandardMaterial color={pal.water} roughness={pal.snow ? 0.6 : 0.25} metalness={0.1} side={DoubleSide} />
          </mesh>
          <BoxBatch parts={world.mineEdge} castShadow={false} receiveShadow={false} />
          <BoxBatch parts={decor.boxes} />
          {look.lightsOn && <BoxBatch parts={decor.lights} castShadow={false} receiveShadow={false} />}
          <Instances geometry={GEO.trunk} items={decor.trunks} />
          <Instances geometry={GEO.crown} items={decor.crowns} />
          {townTrees && (
            <>
              <Instances geometry={GEO.trunk} items={townTrees.trunks} />
              <Instances geometry={GEO.crown} items={townTrees.crowns} />
            </>
          )}
          <Instances geometry={GEO.pine} items={decor.pines} />
          <CloudLayer clouds={TOUR ? decor.clouds.filter((_, i) => i % 3 === 0) : decor.clouds} width={shapes.width / U} height={shapes.height / U} wind={wind} cloudiness={look.cloudiness} />
          {nose && <NoseHill at={nose.at} y={heightAt(nose.at[0] / U, nose.at[1] / U)} grass={pal.land.open} />}
          {tour && (
            <>
              <Instances geometry={GEO.cube} items={tour.walls} shadow={false} />
              <Instances geometry={GEO.peak} items={tour.roofs} shadow={false} />
              <BoxBatch parts={tour.heroes} />
            </>
          )}
          {towns && <BoxBatch parts={lightTowns} castShadow={false} />}
          {towns?.chunks.filter((c) => detailKeys.has(c.key)).map((c) => <BoxBatch key={c.key} parts={c.detail} />)}
          <Ctrain shapes={shapes} heightAt={heightAt} sections={sections} lit={look.lightsOn} />
          {airportJ >= 0 && <AirportTraffic runways={land.runways} y={world.landTops[airportJ]!} />}
          <Pins names={names} shapes={shapes} tops={world.tops} zoom={view.zoom} picked={pickedK >= 0 ? pickedK : null} onPick={(k) => onPick(shapes.communities[k]!.code)} />
          <CameraRig apiRef={api} onView={setView} start={startView} />
        </Canvas>
      )}
      <ScreenWeather weather={env.weather} wind={wind} night={look.nightness} />
    </div>
  );
}
