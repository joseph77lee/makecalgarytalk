/**
 * Detailed code-built houses (look pass, PLAN M7A): a wall tent, log cabins with real logs, frame
 * houses, a farmhouse, a brick house and a manor with a turret. Each house is merged into three
 * geometries — body (vertex colours), roof (one colour, so snow can whiten it) and windows (glow at
 * night) — so a house costs three draw calls however detailed it is. Pure geometry: no React.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface HouseGeometry {
  body: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
  windows: THREE.BufferGeometry;
  /** Footprint and height, for yards, wreaths, labels and the favourite star. */
  size: { w: number; d: number; h: number; top: number };
}

const C = {
  log: '#8a6240',
  logDark: '#6f4c31',
  plank: '#a77c52',
  canvas: '#efe6d3',
  canvasDark: '#d9ccb2',
  stone: '#8d8880',
  brick: '#9c4a36',
  trim: '#f1ebdf',
  door: '#4a3424',
  frame: '#efe6d3',
  deck: '#7a5a3c',
};

type Parts = { geo: THREE.BufferGeometry; colour: string }[];

function coloured(g: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const c = new THREE.Color(colour);
  const arr = new Float32Array(ng.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = c.r;
    arr[i + 1] = c.g;
    arr[i + 2] = c.b;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return ng;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rotY = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

/** A log or post: a cylinder along x, y or z. */
function cyl(r: number, len: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number, seg = 6): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** A gable roof: ridge along x, width w, depth d, rise h, base at y. */
function gable(w: number, d: number, h: number, x: number, y: number, z: number, alongZ = false): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(alongZ ? 0 : Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** A framed window on a wall facing +z (or rotated), with its glass in the windows geometry. */
function windowOn(body: Parts, glass: THREE.BufferGeometry[], x: number, y: number, z: number, rotY = 0, w = 0.42, h = 0.42) {
  body.push({ geo: box(w + 0.1, h + 0.1, 0.05, x, y, z, rotY), colour: C.frame });
  const off = 0.03;
  const gx = x + Math.sin(rotY) * off;
  const gz = z + Math.cos(rotY) * off;
  glass.push(box(w, h, 0.03, gx, y, gz, rotY));
}

function chimney(body: Parts, x: number, z: number, top: number, colour = C.stone) {
  body.push({ geo: box(0.36, top, 0.36, x, top / 2, z), colour });
  body.push({ geo: box(0.44, 0.1, 0.44, x, top, z), colour: '#6e6a64' });
}

/** Log walls: alternating courses, ends crossing at the corners. */
function logWalls(body: Parts, w: number, d: number, courses: number) {
  const r = 0.1;
  for (let i = 0; i < courses; i++) {
    const y = r + i * 2 * r * 0.95;
    const shade = i % 2 ? C.log : C.logDark;
    body.push({ geo: cyl(r, w + 0.3, 'x', 0, y, d / 2), colour: shade });
    body.push({ geo: cyl(r, w + 0.3, 'x', 0, y, -d / 2), colour: shade });
    body.push({ geo: cyl(r, d + 0.3, 'z', w / 2, y + r * 0.95, 0), colour: shade === C.log ? C.logDark : C.log });
    body.push({ geo: cyl(r, d + 0.3, 'z', -w / 2, y + r * 0.95, 0), colour: shade === C.log ? C.logDark : C.log });
  }
  // Fill behind the logs so no gaps show.
  body.push({ geo: box(w - 0.05, courses * 2 * r * 0.95, d - 0.05, 0, (courses * 2 * r * 0.95) / 2, 0), colour: C.logDark });
}

function porch(body: Parts, roofs: THREE.BufferGeometry[], w: number, d: number, postH: number) {
  body.push({ geo: box(w, 0.1, 0.8, 0, 0.05, d / 2 + 0.4), colour: C.deck });
  for (const px of [-w / 2 + 0.12, w / 2 - 0.12]) body.push({ geo: cyl(0.05, postH, 'y', px, postH / 2, d / 2 + 0.72), colour: C.trim });
  const g = box(w + 0.1, 0.08, 0.95, 0, postH + 0.05, d / 2 + 0.42);
  g.rotateX(0); // flat-ish lean-to roof
  roofs.push(g);
}

function plain(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (list.length === 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return g;
  }
  const flat = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.deleteAttribute('normal');
    return n;
  });
  const merged = mergeGeometries(flat);
  if (!merged) throw new Error('houseKit: could not merge');
  return merged;
}

function build(body: Parts, roofs: THREE.BufferGeometry[], glass: THREE.BufferGeometry[], size: HouseGeometry['size']): HouseGeometry {
  const merged = mergeGeometries(
    body.map((p) => {
      const g = coloured(p.geo, p.colour);
      g.deleteAttribute('normal');
      return g;
    }),
  );
  if (!merged) throw new Error('houseKit: could not merge the body');
  const roof = plain(roofs);
  const windows = plain(glass);
  for (const g of [merged, roof, windows]) g.computeVertexNormals();
  return { body: merged, roof, windows, size };
}

/**
 * The house for a level (Lv1 wall tent … Lv8 manor). `colour` paints the door and shutters of
 * cabins (Lv3) and the walls of frame houses (Lv4+); null keeps natural wood.
 */
export function buildHouse(level: number, colour: string | null): HouseGeometry {
  const body: Parts = [];
  const roofs: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const paint = colour ?? C.plank;

  if (level <= 1) {
    // Wall tent on a plank platform, with a stovepipe.
    body.push({ geo: box(2.1, 0.1, 2.4, 0, 0.05, 0), colour: C.deck });
    body.push({ geo: box(1.7, 0.6, 2.0, 0, 0.4, 0), colour: C.canvas });
    const r = gable(2.1, 1.9, 0.75, 0, 0.7, 0, true);
    roofs.push(r);
    body.push({ geo: gable(0.04, 1.7, 0.72, 0, 0.7, 1.0, true), colour: C.canvasDark });
    body.push({ geo: box(0.5, 0.7, 0.04, 0, 0.45, 1.02), colour: C.door });
    body.push({ geo: cyl(0.05, 0.9, 'y', 0.5, 1.4, -0.5), colour: '#4a4a4a' });
    return build(body, roofs, glass, { w: 1.9, d: 2.2, h: 1.0, top: 1.6 });
  }

  if (level <= 3) {
    // Log cabin; Lv3 adds a porch, painted door and shutters.
    const w = level === 2 ? 2.2 : 2.6;
    const d = level === 2 ? 1.8 : 2.0;
    const courses = level === 2 ? 6 : 7;
    const wallH = courses * 0.19;
    logWalls(body, w, d, courses);
    roofs.push(gable(w + 0.55, d + 0.5, 0.85, 0, wallH, 0));
    body.push({ geo: gable(w - 0.1, d - 0.05, 0.8, 0, wallH, 0), colour: C.logDark });
    body.push({ geo: box(0.48, 0.92, 0.06, -w * 0.18, 0.46, d / 2 + 0.11), colour: level === 3 && colour ? colour : C.door });
    windowOn(body, glass, w * 0.22, 0.72, d / 2 + 0.12);
    windowOn(body, glass, w / 2 + 0.12, 0.72, 0, Math.PI / 2);
    if (level === 3) {
      const shutter = colour ?? C.logDark;
      body.push({ geo: box(0.12, 0.46, 0.04, w * 0.22 - 0.3, 0.72, d / 2 + 0.14), colour: shutter });
      body.push({ geo: box(0.12, 0.46, 0.04, w * 0.22 + 0.3, 0.72, d / 2 + 0.14), colour: shutter });
      porch(body, roofs, w, d, wallH - 0.05);
    }
    chimney(body, -w / 2 - 0.12, -d * 0.2, wallH + 1.0);
    return build(body, roofs, glass, { w, d, h: wallH, top: wallH + 0.9 });
  }

  if (level === 4 || level === 5) {
    // Frame house with painted siding and white trim; Lv5 has two storeys and a porch.
    const w = 2.8;
    const d = 2.2;
    const h = level === 4 ? 1.5 : 2.6;
    body.push({ geo: box(w, h, d, 0, h / 2, 0), colour: paint });
    for (const [x, z] of [[-w / 2, d / 2], [w / 2, d / 2], [-w / 2, -d / 2], [w / 2, -d / 2]]) body.push({ geo: box(0.1, h, 0.1, x, h / 2, z), colour: C.trim });
    body.push({ geo: box(w + 0.05, 0.08, d + 0.05, 0, h, 0), colour: C.trim });
    roofs.push(gable(w + 0.5, d + 0.5, 1.0, 0, h, 0));
    body.push({ geo: gable(w - 0.05, d - 0.02, 0.95, 0, h, 0), colour: paint });
    body.push({ geo: box(0.5, 0.95, 0.06, 0, 0.48, d / 2 + 0.03), colour: C.door });
    windowOn(body, glass, -w * 0.3, 0.8, d / 2 + 0.03);
    windowOn(body, glass, w * 0.3, 0.8, d / 2 + 0.03);
    windowOn(body, glass, w / 2 + 0.03, 0.8, 0, Math.PI / 2);
    windowOn(body, glass, 0, h + 0.4, d / 2 - 0.15, 0, 0.3, 0.3);
    if (level === 5) {
      body.push({ geo: box(w + 0.05, 0.08, d + 0.05, 0, 1.3, 0), colour: C.trim });
      for (const x of [-w * 0.3, 0, w * 0.3]) windowOn(body, glass, x, 1.95, d / 2 + 0.03);
      porch(body, roofs, w, d, 1.2);
    }
    chimney(body, w * 0.3, -d * 0.15, h + 1.2, C.brick);
    return build(body, roofs, glass, { w, d, h, top: h + 1.0 });
  }

  if (level === 6) {
    // Farmhouse: two-storey block with a lower side wing and a veranda.
    const w = 3.0;
    const d = 2.3;
    const h = 2.6;
    body.push({ geo: box(w, h, d, 0, h / 2, 0), colour: paint });
    body.push({ geo: box(1.8, 1.5, 2.0, w / 2 + 0.85, 0.75, -0.1), colour: paint });
    roofs.push(gable(w + 0.5, d + 0.5, 1.1, 0, h, 0));
    roofs.push(gable(2.0, 1.6, 0.6, w / 2 + 0.95, 1.5, -0.1, true));
    body.push({ geo: gable(w - 0.05, d - 0.02, 1.05, 0, h, 0), colour: paint });
    body.push({ geo: box(w + 0.05, 0.08, d + 0.05, 0, 1.3, 0), colour: C.trim });
    body.push({ geo: box(0.5, 0.95, 0.06, -w * 0.15, 0.48, d / 2 + 0.03), colour: C.door });
    for (const x of [-w * 0.35, w * 0.2]) windowOn(body, glass, x, 0.8, d / 2 + 0.03);
    for (const x of [-w * 0.3, 0, w * 0.3]) windowOn(body, glass, x, 1.95, d / 2 + 0.03);
    windowOn(body, glass, w / 2 + 0.85, 0.8, 0.92, 0);
    porch(body, roofs, w, d, 1.2);
    chimney(body, -w * 0.3, 0, h + 1.3, C.brick);
    chimney(body, w * 0.3, 0, h + 1.3, C.brick);
    return build(body, roofs, glass, { w: w + 1.8, d, h, top: h + 1.1 });
  }

  // Lv7 brick house with a bay window; Lv8 adds a round corner turret (a landmark house).
  const w = 3.2;
  const d = 2.5;
  const h = 2.8;
  body.push({ geo: box(w, h, d, 0, h / 2, 0), colour: C.brick });
  body.push({ geo: box(w + 0.05, 0.1, d + 0.05, 0, 0.1, 0), colour: C.stone });
  body.push({ geo: box(w + 0.05, 0.08, d + 0.05, 0, 1.4, 0), colour: C.trim });
  roofs.push(gable(w + 0.5, d + 0.5, 1.2, 0, h, 0));
  body.push({ geo: gable(w - 0.05, d - 0.02, 1.15, 0, h, 0), colour: C.brick });
  // Bay window on the front.
  body.push({ geo: box(1.0, 1.2, 0.45, w * 0.25, 0.7, d / 2 + 0.22), colour: paint });
  glass.push(box(0.8, 0.6, 0.03, w * 0.25, 0.8, d / 2 + 0.46));
  roofs.push(box(1.1, 0.1, 0.55, w * 0.25, 1.35, d / 2 + 0.22));
  body.push({ geo: box(0.55, 1.0, 0.06, -w * 0.25, 0.5, d / 2 + 0.03), colour: paint });
  for (const x of [-w * 0.3, 0, w * 0.3]) windowOn(body, glass, x, 2.05, d / 2 + 0.03);
  windowOn(body, glass, w / 2 + 0.03, 0.85, 0, Math.PI / 2);
  windowOn(body, glass, w / 2 + 0.03, 2.05, 0, Math.PI / 2);
  chimney(body, -w * 0.35, -d * 0.1, h + 1.4, C.brick);
  if (level >= 8) {
    const tx = -w / 2 - 0.1;
    const tz = d / 2 - 0.1;
    body.push({ geo: cyl(0.7, h + 0.9, 'y', tx, (h + 0.9) / 2, tz, 8), colour: C.stone });
    const cone = new THREE.ConeGeometry(0.85, 1.4, 8);
    cone.translate(tx, h + 0.9 + 0.7, tz);
    roofs.push(cone);
    for (const y of [1.0, 2.2]) windowOn(body, glass, tx, y, tz + 0.7, 0, 0.3, 0.42);
    body.push({ geo: cyl(0.03, 0.9, 'y', tx, h + 2.6, tz), colour: C.door });
    body.push({ geo: box(0.4, 0.24, 0.02, tx + 0.2, h + 2.9, tz), colour: '#c23b2c' });
  }
  return build(body, roofs, glass, { w, d, h, top: h + (level >= 8 ? 2.4 : 1.2) });
}

/** Triangles of a built house (for the phone budget). */
export function triangles(g: HouseGeometry): number {
  return (g.body.attributes.position.count + g.roof.attributes.position.count + g.windows.attributes.position.count) / 3;
}
