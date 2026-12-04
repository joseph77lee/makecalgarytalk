/**
 * City symbol buildings, first batch (M33 draft, operator decisions 2026-12-04): Calgary's best
 * known buildings as the signature landmarks of the communities they stand in. Voxel
 * reinterpretations of the operator's reference photos (docs/references, never committed): shapes,
 * colours and materials only, no logos, sign text or business names. Voxels (12 per tile), front
 * +z, roughly centred; not wired into the build map yet (shown in the gallery as drafts).
 */
import { asBob, asSway, type BoxPart } from '../boxes';
import { bench, IRON, LAMP, lamp, PAVING, smallTree, WOOD, WOOD_DARK } from './placeParts';
import { ART } from './samples';
import { gableRoof, pick, rnd, shade, vb, windowZ } from './voxel';

const G = ART.glass;
const GRASS = '#9fc874';
const ASPHALT = '#9aa1a8';
const CARS = ['#d9dde3', '#3c4452', '#b8433a', '#e9e4da', '#5a7fa8', '#2f3238'];

/** A spruce at (x, z). */
function spruce(x: number, z: number, h = 10): BoxPart[] {
  const r = h * 0.22;
  return [
    vb(x - 0.4, 0, z - 0.4, x + 0.4, h * 0.3, z + 0.4, ART.trunk),
    ...asSway([
      vb(x - r, h * 0.22, z - r, x + r, h * 0.5, z + r, ART.spruce[0]),
      vb(x - r * 0.7, h * 0.5, z - r * 0.7, x + r * 0.7, h * 0.76, z + r * 0.7, ART.spruce[1]),
      vb(x - r * 0.4, h * 0.76, z - r * 0.4, x + r * 0.4, h, z + r * 0.4, ART.spruce[0]),
    ]),
  ];
}

/** Parked cars in rows inside a lot (x0..x1, z0..z1). */
function parkedCars(x0: number, x1: number, z0: number, z1: number, seed: number): BoxPart[] {
  const parts: BoxPart[] = [];
  for (let z = z0 + 1; z + 2 < z1; z += 5) {
    parts.push(vb(x0, 0.3, z + 3.2, x1, 0.36, z + 3.4, '#f1efe9'));
    for (let x = x0 + 0.5; x + 1.6 < x1; x += 2.4) {
      if (rnd(seed, x, z) < 0.35) continue;
      const c = pick(CARS, rnd(seed + 1, x, z));
      parts.push(vb(x, 0.3, z, x + 1.6, 1.1, z + 2.8, c), vb(x + 0.2, 1.1, z + 0.7, x + 1.4, 1.6, z + 2.1, shade(c, -0.15)));
    }
  }
  return parts;
}

/** A round plan (three crossed boxes) centred at (cx, cz). */
const round = (cx: number, cz: number, y0: number, y1: number, r: number, c: string, layer: 'solid' | 'glow' = 'solid'): BoxPart[] => [
  vb(cx - r, y0, cz - r * 0.42, cx + r, y1, cz + r * 0.42, c, layer),
  vb(cx - r * 0.42, y0, cz - r, cx + r * 0.42, y1, cz + r, c, layer),
  vb(cx - r * 0.72, y0, cz - r * 0.72, cx + r * 0.72, y1, cz + r * 0.72, c, layer),
];

/**
 * BLN — Scotiabank Saddledome (4 × 4 tiles): an oval arena under one smooth saddle-shaped roof that
 * rises at its east and west ends and dips to the north and south, shaded by its slope, a thin red
 * band along the roof edge, ribbed concrete walls over a glass concourse, and a paved plaza with an
 * entrance canopy, lamps and trees.
 */
export function saddleArena(seed: number): BoxPart[] {
  const ROOF = '#a9bccd', RIM = '#c8372d', WALL = '#dcd6cc';
  const parts: BoxPart[] = [vb(-24, 0, -24, 24, 0.3, 24, '#c9c2b4')];
  for (const [x, z] of [[-24, -24], [18, -24], [-24, 18], [18, 18]] as const) parts.push(vb(x, 0.3, z, x + 6, 0.5, z + 6, GRASS));
  const a = 20, b = 17;
  const height = (x: number, z: number) => 12 + 8 * (x / a) ** 2 - 5.5 * (z / b) ** 2;
  const CORE = 6;
  // cells 2 voxels wide (east-west) and 1 deep (north-south), where the roof bends most
  for (let x = -a; x < a; x += 2)
    for (let z = -b; z < b; z += 1) {
      const cx = x + 1, cz = z + 0.5;
      const r = (cx / a) ** 2 + (cz / b) ** 2;
      if (r > 1) continue;
      const top = height(cx, cz);
      if (r > 0.8) {
        // the wall: glass concourse, ribbed concrete, the red band at the roof edge, lights under it
        parts.push(vb(x, 0.3, z, x + 2, 3.2, z + 1, G), vb(x, 3.2, z, x + 2, top - 0.7, z + 1, (x / 2) % 2 ? WALL : shade(WALL, -0.07)));
        parts.push(vb(x, top - 0.7, z, x + 2, top, z + 1, RIM), vb(x, 3.3, z, x + 2, 3.7, z + 1, '#ffd27a', 'glow'));
      } else {
        // one continuous roof surface in one colour (shading by row reads as seat rows)
        parts.push(vb(x, CORE, z, x + 2, top, z + 1, ROOF));
      }
    }
  parts.push(vb(-a * 0.82, 0.3, -b * 0.82, a * 0.82, CORE, b * 0.82, WALL));
  // entrance canopy, plaza
  parts.push(vb(-6, 3.2, 16, 6, 3.8, 20, '#5b6472'), vb(-5, 0.3, 16.6, 5, 2.8, 17, G), vb(-5, 2.9, 16.8, 5, 3.1, 17.1, LAMP, 'glow'));
  for (const x of [-14, -7, 7, 14]) parts.push(...lamp(x, 21.5, 8));
  parts.push(...smallTree(-21, 21, seed, 9), ...smallTree(21, 21, seed + 1, 9), ...smallTree(-21, -21, seed + 2, 9), ...smallTree(21, -21, seed + 3, 9));
  return parts;
}

/**
 * UOC — Olympic Oval (5 × 3 tiles): a long oval dome of pale triangulated panels on a glass base,
 * a blue glass link to a low campus building, lawns and trees.
 */
export function speedSkatingOval(seed: number): BoxPart[] {
  const P1 = '#eef3f8', P2 = '#d9e3ee', LINE = '#b8c6d6';
  const parts: BoxPart[] = [vb(-30, 0, -18, 30, 0.3, 18, GRASS), vb(-30, 0.3, 12, 30, 0.4, 18, PAVING)];
  const a = 24, b = 13;
  for (let x = -a; x < a; x += 2)
    for (let z = -b; z < b; z += 2) {
      const cx = x + 1, cz = z + 1;
      const dx = Math.max(0, Math.abs(cx) - (a - b));
      const r = Math.hypot(dx, cz) / b;
      if (r > 1) continue;
      const top = 3.4 + 9 * Math.sqrt(1 - r * r);
      const i = (x + a) / 2, j = (z + b) / 2;
      const c = (i - j) % 4 === 0 || (i + j) % 4 === 0 ? LINE : (i + j) % 2 ? P1 : P2;
      if (r > 0.86) {
        parts.push(vb(x, 0.3, z, x + 2, 3.4, z + 2, G), vb(x, 1.6, z, x + 2, 2.2, z + 2, '#bfe3ff', 'glow'), vb(x, 3.4, z, x + 2, top, z + 2, c));
      } else {
        parts.push(vb(x, top - 1.6, z, x + 2, top, z + 2, c));
      }
    }
  parts.push(vb(-a + b * 0.3, 0.3, -b * 0.75, a - b * 0.3, 8, b * 0.75, P2));
  // link bridge and campus building
  parts.push(vb(23, 3, -2, 27, 5.4, 2, '#4c80a8'), vb(26, 0.3, -12, 30, 7, 8, '#cfc6b6'), vb(26, 7, -12, 30, 7.6, 8, '#a59d90'));
  for (let z = -11; z < 8; z += 3) parts.push(vb(25.8, 2, z, 26, 5, z + 2, G));
  for (const [x, z] of [[-26, 14], [-18, 15], [-8, 15], [6, 15], [18, 14]] as const) parts.push(...smallTree(x, z, seed + x, 8));
  for (const [x, z] of [[-26, -14], [-16, -15], [12, -15]] as const) parts.push(...spruce(x, z, 9));
  return parts;
}

/**
 * MEA — CF Chinook Centre (5 × 4 tiles): a cream office block of banded windows crowned by a blue
 * glass oval drum and a tall blue spire, a round glass hall beside it, the wide pale roof with a
 * glass pyramid skylight and rows of roof domes, solar panels over one wing, a dark glass front with
 * white pylons and a covered footbridge, and a parking lot.
 */
export function bigShoppingCentre(seed: number): BoxPart[] {
  const ROOF = '#d3d6d9', CREAM = '#efe6d2', DARKG = '#3b4b5e', BLUE = '#3a64b8';
  const parts: BoxPart[] = [vb(-30, 0, -24, 30, 0.3, 24, ASPHALT)];
  // the mall: wide flat roof, a dark glass front with white pylons
  parts.push(vb(-26, 0.3, -12, 28, 7, 14, '#c9cdd1'), vb(-26, 7, -12, 28, 7.6, 14, ROOF));
  parts.push(vb(-20, 0.6, 14, 24, 6.4, 14.4, DARKG), vb(-19, 2, 14.4, 23, 5, 14.6, '#ffe7a8', 'glow'));
  for (const x of [-20, -4, 12, 24]) parts.push(vb(x - 1, 0.3, 13.6, x + 1, 9, 15.8, '#f1efe9'));
  // glass pyramid skylight and roof domes
  for (let k = 0; k < 4; k++) parts.push(vb(-2 + k, 7.6 + k * 1.1, 0 + k, 10 - k, 8.7 + k * 1.1, 8 - k, k % 2 ? G : ART.glassDark));
  for (let x = -20; x < 26; x += 4) for (let z = -8; z < 12; z += 4) if (rnd(seed, x, z) > 0.35 && !(x > -4 && x < 12 && z > -2 && z < 10)) parts.push(vb(x, 7.6, z, x + 1, 8.3, z + 1, '#eef0f2'));
  // solar wing on the right
  parts.push(vb(14, 7.6, -11, 27, 8, 0, '#2c3e66'));
  for (let x = 14; x < 27; x += 2.2) parts.push(vb(x, 8, -11, x + 0.2, 8.1, 0, '#6d7f9f'));
  // the office block with its blue oval drum and spire
  parts.push(vb(-26, 0.3, -22, -6, 18, -12, CREAM), vb(-26.4, 18, -22.4, -5.6, 18.6, -11.6, '#cfc6b2'));
  for (let y = 3; y < 17; y += 2.2) {
    parts.push(vb(-25, y, -11.9, -7, y + 1.2, -11.7, G));
    if (rnd(seed + 1, y) > 0.45) parts.push(vb(-23, y + 0.2, -11.7, -18, y + 1, -11.6, '#ffe7a8', 'glow'));
  }
  parts.push(...round(-16, -17, 18.6, 23, 7, BLUE), ...round(-16, -17, 23, 23.6, 6.4, G), ...round(-16, -17, 20, 21.4, 7.1, '#9fc4ff', 'glow'));
  parts.push(vb(-9.6, 18.6, -18, -8.8, 34, -17.2, BLUE), vb(-9.4, 34, -17.8, -9, 37, -17.4, '#9fc4ff', 'glow'));
  // round glass hall beside the office
  parts.push(...round(1, -14, 7.6, 9, 6.4, '#d8d4cc'), ...round(1, -14, 9, 11.4, 6, G), ...round(1, -14, 11.4, 12, 6.2, '#e8e4dc'), ...round(1, -14, 9.4, 10.6, 5.6, '#ffe7a8', 'glow'));
  // covered footbridge out front, parking behind
  parts.push(vb(-2, 4, 15.8, 2, 6.4, 24, '#e9ebee'), vb(-1.6, 4.4, 15.8, 1.6, 6, 24, G), vb(-1.4, 0.3, 21, -0.6, 4, 21.8, '#c9cdd1'), vb(0.6, 0.3, 21, 1.4, 4, 21.8, '#c9cdd1'));
  parts.push(...parkedCars(-4, 28, -24, -12.5, seed));
  for (const x of [8, 20]) parts.push(...lamp(x, 19, 7));
  return parts;
}

/**
 * SET — South Health Campus (4 × 3 tiles): a large hospital block whose front is a pixel mosaic
 * from golden yellow at the bottom to blue at the top, tan brick towers between the panels, rooftop
 * plant, a blue entrance canopy, a green glass link and young trees.
 */
export function mosaicHospital(seed: number): BoxPart[] {
  const BRICK = '#b49a7c', DARK = '#59626e';
  const parts: BoxPart[] = [vb(-24, 0, -18, 24, 0.3, 18, GRASS), vb(-24, 0.3, 10, 24, 0.4, 18, '#c9c2b4')];
  parts.push(vb(-21, 0.3, -14, 21, 22, 6, DARK), vb(-21.4, 22, -14.4, 21.4, 23, 6.4, '#8f96a0'));
  // the mosaic panels on the front
  const YEL = ['#f2c94c', '#e9b949', '#f5d77a'], BLU = ['#3d7fd0', '#5b95dd', '#a8c8ef', '#2f6cbc'];
  const panels: [number, number][] = [[-13, -5], [1, 15]];
  for (const [x0, x1] of panels)
    for (let x = x0; x < x1; x += 2)
      for (let y = 2; y < 21; y += 2) {
        const t = (y - 2) / 19 + (rnd(seed, x, y) - 0.5) * 0.35;
        const c = t < 0.45 ? pick(YEL, rnd(seed + 1, x, y)) : t < 0.6 ? pick(['#f2c94c', '#a8c8ef'], rnd(seed + 2, x, y)) : pick(BLU, rnd(seed + 3, x, y));
        parts.push(vb(x, y, 6, x + 2, y + 2, 6.4, c));
      }
  // brick towers and the glass in between
  for (const [x0, x1, h] of [[-21, -14, 24], [-4, 0, 22], [16, 21, 22]] as const) {
    parts.push(vb(x0, 0.3, 4, x1, h, 7, BRICK), vb(x0 - 0.2, h, 3.8, x1 + 0.2, h + 0.6, 7.2, shade(BRICK, -0.15)));
    for (let y = 3; y < h - 2; y += 3) parts.push(vb(x0 + 1, y, 7, x1 - 1, y + 1.4, 7.2, G));
  }
  for (let y = 3; y < 21; y += 3) parts.push(vb(-20, y, -14.2, 20, y + 1, -14, '#ffe7a8', 'glow'));
  // rooftop plant
  for (const x of [-16, -8, 2, 10]) parts.push(vb(x, 23, -10, x + 4, 25, -6, '#b5bac0'), vb(x + 1, 25, -9, x + 1.6, 27, -8.4, '#9aa1ab'));
  // entrance canopy and green link
  parts.push(vb(-20, 3.4, 7, -10, 4, 11, '#3a6fb0'), vb(-19, 0.3, 6.6, -11, 3, 7, G), vb(-19, 3, 6.8, -11, 3.3, 7.1, LAMP, 'glow'));
  parts.push(vb(4, 0.3, 7, 14, 3.6, 10, '#7cc87a'), vb(4.5, 0.6, 9.9, 13.5, 3.2, 10.1, G));
  for (const x of [-20, -6, 18]) parts.push(...smallTree(x, 15, seed + x, 8));
  parts.push(...bench(-2, 14), ...bench(8, 14));
  return parts;
}

/**
 * LPK — Mount Royal University's carillon tower (2 × 2 tiles): two tall white fins with the bells
 * hung between them, lit blue at night, on a small plaza in front of a low glass wing among spruces.
 */
export function carillonTower(seed: number): BoxPart[] {
  const FIN = '#f1f4f7', BELL = '#8a7a52';
  const parts: BoxPart[] = [vb(-12, 0, -12, 12, 0.3, 12, '#c9c2b4'), vb(-12, 0.3, -12, 12, 0.4, -6, GRASS)];
  // low wing behind
  parts.push(vb(-11, 0.3, -11, 11, 6, -5, '#d8d4cc'), vb(-11.2, 6, -11.2, 11.2, 6.6, -4.8, '#a7a29a'), vb(-10, 1, -5, 10, 5, -4.8, G));
  // the fins
  for (const x0 of [-4.6, 2]) {
    parts.push(vb(x0, 0.3, -2, x0 + 2.6, 30, 2.4, FIN), vb(x0 + 0.4, 30, -1.6, x0 + 2.2, 34, 2, FIN));
    parts.push(vb(x0 + (x0 < 0 ? 2.6 : -0.2), 4, -1.2, x0 + (x0 < 0 ? 2.8 : 0), 29, 1.6, '#9fd4ff', 'glow'));
  }
  // bells and frame between the fins
  parts.push(vb(-2, 26, -1.4, 2, 26.4, 1.8, IRON), vb(-2, 33, -1.4, 2, 33.4, 1.8, IRON));
  for (const [y, s] of [[27, 1.2], [29.2, 0.9], [31.2, 0.7]] as const) parts.push(vb(-s, y, 0.2 - s * 0.6, s, y + 1.6, 0.2 + s * 0.6, BELL));
  // plaza
  parts.push(vb(-8, 0.3, 4, 8, 0.45, 11, PAVING), ...bench(-6, 7), ...bench(6, 7), ...lamp(-9, 10, 7), ...lamp(9, 10, 7));
  for (const [x, z, h] of [[-9, 2, 10], [9, 1, 10], [-9, 9, 9], [9, 9, 9]] as const) parts.push(...spruce(x, z, h));
  void seed;
  return parts;
}

/** A giraffe facing +x at (x, z). */
const giraffe = (x: number, z: number): BoxPart[] => [
  vb(x - 1.4, 2.6, z - 0.6, x + 1.4, 4.2, z + 0.6, '#e8b04a'), vb(x - 1.2, 0.3, z - 0.5, x - 0.8, 2.6, z - 0.1, '#e8b04a'), vb(x + 0.8, 0.3, z + 0.1, x + 1.2, 2.6, z + 0.5, '#e8b04a'),
  vb(x + 0.8, 4.2, z - 0.3, x + 1.4, 7.6, z + 0.3, '#e8b04a'), vb(x + 1.1, 7.2, z - 0.4, x + 2.2, 8, z + 0.4, '#e8b04a'),
  vb(x - 0.6, 3.2, z + 0.6, x + 0.2, 3.8, z + 0.65, '#9a5b2e'), vb(x + 0.9, 5.4, z + 0.3, x + 1.3, 6, z + 0.35, '#9a5b2e'),
];
/** A zebra facing +x at (x, z). */
const zebra = (x: number, z: number): BoxPart[] => [
  vb(x - 1.2, 1, z - 0.5, x + 1.2, 2.2, z + 0.5, '#f4f1ea'), vb(x - 0.6, 1, z - 0.52, x - 0.2, 2.2, z + 0.52, '#2f3238'), vb(x + 0.2, 1, z - 0.52, x + 0.6, 2.2, z + 0.52, '#2f3238'),
  vb(x - 1, 0.3, z - 0.4, x - 0.7, 1, z - 0.1, '#2f3238'), vb(x + 0.7, 0.3, z + 0.1, x + 1, 1, z + 0.4, '#2f3238'), vb(x + 1, 1.8, z - 0.3, x + 1.9, 2.6, z + 0.3, '#f4f1ea'),
];
/** An elephant facing +x at (x, z). */
const elephant = (x: number, z: number): BoxPart[] => [
  vb(x - 1.8, 1.2, z - 1, x + 1.6, 3.6, z + 1, '#9c9a96'), vb(x - 1.6, 0.3, z - 0.9, x - 0.9, 1.2, z - 0.2, '#8a8884'), vb(x + 0.8, 0.3, z + 0.2, x + 1.5, 1.2, z + 0.9, '#8a8884'),
  vb(x + 1.6, 2.2, z - 0.8, x + 2.8, 3.8, z + 0.8, '#9c9a96'), vb(x + 2.4, 0.8, z - 0.25, x + 2.9, 2.4, z + 0.25, '#8a8884'), vb(x + 1.7, 2.4, z - 1.3, x + 2.1, 3.6, z + 1.3, '#a9a7a3'),
];
/** A penguin at (x, z). */
const penguin = (x: number, z: number): BoxPart[] => [vb(x - 0.35, 0.3, z - 0.3, x + 0.35, 1.5, z + 0.3, '#2f3238'), vb(x - 0.25, 0.4, z + 0.28, x + 0.25, 1.2, z + 0.34, '#f4f1ea'), vb(x - 0.1, 1.1, z + 0.3, x + 0.1, 1.25, z + 0.5, '#e9a23b')];

/**
 * BRD — Calgary Zoo (6 × 4 tiles): the zoo's wooded island between two arms of the Bow River,
 * winding paths, the orange cone-roofed pavilion, blue-roofed animal houses, a savanna with giraffes
 * and zebras, elephants by their pond, a penguin pool, and the glass front gate with its bronze bears
 * by the footbridge from the north bank. The animals bob gently so the zoo looks alive.
 */
export function zooIsland(seed: number): BoxPart[] {
  const RIVER = '#8ec5ea', SAND = '#dcc79c', PATH = '#e6dccb', BRONZE = '#6b5a4a';
  const parts: BoxPart[] = [vb(-36, 0, -24, 36, 0.2, 24, RIVER), vb(-34, 0.2, -18, 34, 0.3, 17, GRASS)];
  // river banks, shallows and a gravel bar
  parts.push(vb(-34, 0.2, -19, 34, 0.26, -18, '#d9cfb8'), vb(-30, 0.2, 17, 30, 0.26, 18, '#d9cfb8'), vb(16, 0.2, 19.5, 30, 0.28, 22.5, '#d9cfb8'));
  // north bank with the entry and a footbridge to the island
  parts.push(vb(-36, 0.2, -24, 36, 0.4, -22.5, '#b8c8a0'), vb(-27, 0.4, -24, -11, 0.5, -22.6, PATH));
  parts.push(vb(-21, 1.4, -22.6, -17, 1.8, -18, '#c8a27a'), vb(-21, 1.8, -22.6, -20.7, 2.8, -18, WOOD_DARK), vb(-17.3, 1.8, -22.6, -17, 2.8, -18, WOOD_DARK));
  // paths across the island
  const path = (x0: number, z0: number, x1: number, z1: number) => parts.push(vb(Math.min(x0, x1), 0.3, Math.min(z0, z1), Math.max(x0, x1), 0.4, Math.max(z0, z1), PATH));
  path(-21, -18, -17, 6); path(-30, 4, 30, 7); path(-3, -14, 1, 14); path(14, -12, 18, 7); path(-17, -14, 16, -11);
  // the glass front gate with its wide warm-wood roof and the bronze bears
  parts.push(vb(-30, 0.3, -17, -22, 6, -11, G), vb(-29.6, 1.6, -11.05, -22.4, 4.6, -10.9, '#ffe7a8', 'glow'), vb(-31.5, 6, -18.5, -20.5, 6.9, -9.5, '#c9874a'), vb(-31.5, 6.9, -18.5, -20.5, 7.2, -9.5, shade('#c9874a', -0.2)));
  parts.push(vb(-15, 0.4, -16, -13, 4.2, -14.6, BRONZE), vb(-14.9, 4.2, -15.9, -13.1, 5.4, -14.7, BRONZE), vb(-12.6, 0.4, -15.6, -11.8, 2, -14.8, BRONZE));
  // the orange cone-roofed pavilion
  parts.push(...round(-8, 0, 0.3, 4, 6, '#f4f1ea'), ...round(-8, 0, 4, 5.4, 6.4, '#e8833a'), ...round(-8, 0, 5.4, 6.8, 4.6, '#e8833a'), ...round(-8, 0, 6.8, 8, 2.8, '#e8833a'), ...round(-8, 0, 8, 9, 1.2, '#f4f1ea'));
  parts.push(...round(-8, 0, 1.4, 3, 6.05, '#ffe7a8', 'glow'));
  // blue-roofed animal houses
  parts.push(vb(4, 0.3, 9, 14, 4.6, 15, '#f1efe9'), ...gableRoof(4, 14, 9, 15, 4.6, '#5b8fd6', '#f1efe9', 0.6), vb(5, 1.2, 15, 13, 3.2, 15.2, '#ffe7a8', 'glow'));
  parts.push(vb(-30, 0.3, 9, -22, 4, 15, '#e9e4da'), ...gableRoof(-30, -22, 9, 15, 4, '#5b8fd6', '#e9e4da', 0.6));
  // savanna with giraffes and zebras
  parts.push(vb(18.5, 0.3, -16, 33, 0.45, 3, SAND), ...fenceRing(18.5, -16, 33, 3));
  parts.push(...asBob([...giraffe(23, -11), ...giraffe(28, -6), ...zebra(22, -2), ...zebra(26, 0), ...zebra(30, -13)]));
  // elephants by their pond
  parts.push(vb(-2, 0.3, 9, 3.4, 0.36, 15, SAND), vb(2.5, 0.3, -9, 12, 0.4, -1, SAND), vb(5, 0.32, -7, 10, 0.42, -3, RIVER));
  parts.push(...asBob([...elephant(4.5, -2.4), ...elephant(9.5, -7.6)]));
  // penguin pool
  parts.push(vb(-20, 0.3, 9.5, -14, 0.5, 15, '#e9e4da'), vb(-19.4, 0.5, 10, -14.6, 0.55, 14.4, '#7fc4e8'));
  parts.push(...asBob([penguin(-18.6, 13.2), penguin(-17.4, 12.6), penguin(-15.6, 13.8), penguin(-16.4, 10.8)].flat()));
  // woods along the river, lamps
  for (const [x, z] of [[-33, -15], [-33, -4], [-33, 7], [-26, 1], [-14, -6], [-12, 8], [0, -16], [8, -15], [12, 2], [-24, 16], [-6, 16], [20, 13], [30, 12], [33, 7], [24, 8]] as const) {
    parts.push(...(rnd(seed, x, z) > 0.45 ? smallTree(x, z, seed + x, 9) : spruce(x, z, 10)));
  }
  for (const [x, z] of [[-19, 2], [0, 4], [16, 4]] as const) parts.push(...lamp(x, z, 7));
  return parts;
}

/** A low wooden fence around a rectangle. */
function fenceRing(x0: number, z0: number, x1: number, z1: number): BoxPart[] {
  const c = WOOD;
  return [vb(x0, 0.4, z0, x1, 1.4, z0 + 0.3, c), vb(x0, 0.4, z1 - 0.3, x1, 1.4, z1, c), vb(x0, 0.4, z0, x0 + 0.3, 1.4, z1, c), vb(x1 - 0.3, 0.4, z0, x1, 1.4, z1, c)];
}

/**
 * EAG — Heritage Park's main street (4 × 3 tiles): a row of old-west false-front shops in white,
 * mint, cream and red with striped awnings over a wooden boardwalk, a gravel street, hitching
 * rails, lamps and tall trees.
 */
export function pioneerMainStreet(seed: number): BoxPart[] {
  const parts: BoxPart[] = [vb(-24, 0, -18, 24, 0.3, 18, GRASS), vb(-24, 0.3, -2, 24, 0.4, 8, '#d8c9a8'), vb(-24, 0.3, -5, 24, 0.9, -2, WOOD)];
  const SHOPS: [string, string, number][] = [['#f4f1ea', '#3f7d5a', 9], ['#b9d8c2', '#f4f1ea', 11], ['#efe0b8', '#b5523b', 10], ['#b5523b', '#f4f1ea', 12]];
  SHOPS.forEach(([wall, trim, h], i) => {
    const x0 = -23 + i * 11.5, x1 = x0 + 10.5;
    parts.push(vb(x0, 0.3, -16, x1, h, -5, wall));
    parts.push(...gableRoof(x0, x1, -16, -5, h, '#8a7a6a', wall, 0.4));
    // the false front, taller than the roof
    parts.push(vb(x0, h, -5.4, x1, h + 4, -5, wall), vb(x0 - 0.3, h + 4, -5.6, x1 + 0.3, h + 4.6, -4.8, trim));
    parts.push(...windowZ(x0 + 1.5, x0 + 4, 5, 7.6, -4.9, G), ...windowZ(x1 - 4, x1 - 1.5, 5, 7.6, -4.9, G));
    parts.push(vb(x0 + 4.4, 0.9, -5, x1 - 4.4, 4.6, -4.8, WOOD_DARK), vb(x0 + 1.5, 1.6, -4.85, x0 + 4, 3.6, -4.75, '#ffe7a8', 'glow'));
    // striped awning on posts
    for (let x = x0; x < x1; x += 1.5) parts.push(vb(x, 4.6, -5, x + 1.5, 5.2, -2.2, (x - x0) % 3 < 1.5 ? trim : '#f8f4ec'));
    parts.push(vb(x0 + 0.3, 0.9, -2.6, x0 + 0.7, 4.6, -2.2, WOOD_DARK), vb(x1 - 0.7, 0.9, -2.6, x1 - 0.3, 4.6, -2.2, WOOD_DARK));
  });
  // hitching rails, lamps, trees
  for (const x of [-18, 0, 18]) parts.push(vb(x - 3, 1.6, 9, x + 3, 1.9, 9.3, WOOD_DARK), vb(x - 3, 0.3, 9, x - 2.7, 1.9, 9.3, WOOD_DARK), vb(x + 2.7, 0.3, 9, x + 3, 1.9, 9.3, WOOD_DARK));
  for (const x of [-12, 6, 22]) parts.push(...lamp(x, 11, 8));
  for (const [x, z] of [[-20, 14], [-6, 15], [12, 14], [-20, -15], [20, -15]] as const) parts.push(...smallTree(x, z, seed + x, 11));
  return parts;
}

/**
 * VAR — Market Mall's front (4 × 3 tiles): a tall pale-stone entrance block with a big glass front
 * between two brick wings, burgundy canopies over the side doors, a flat roof with units, a parking
 * lot with cars, lamps and young trees.
 */
export function mallFrontEntrance(seed: number): BoxPart[] {
  const STONE_F = '#d9cbb0', BRICK = '#9b4f3a', CANOPY = '#7a2e2a';
  const parts: BoxPart[] = [vb(-24, 0, -18, 24, 0.3, 18, ASPHALT), vb(-24, 0.3, 2, 24, 0.5, 4, '#e2d9c8')];
  parts.push(vb(-24, 0.3, -18, 24, 7, 2, BRICK), vb(-24, 7, -18, 24, 7.6, 2, '#c9c4ba'));
  // the stone entrance block
  parts.push(vb(-10, 0.3, -6, 10, 11.5, 2.6, STONE_F), vb(-10.4, 11.5, -6.4, 10.4, 12.3, 3, shade(STONE_F, -0.12)));
  parts.push(vb(-3.4, 0.6, 2.6, 3.4, 9, 2.8, G), vb(-3, 1.4, 2.8, 3, 8.4, 2.9, '#ffe7a8', 'glow'));
  for (const x of [-8.6, 4.2]) {
    parts.push(vb(x, 0.6, 2.6, x + 4.4, 5.8, 2.8, G), vb(x - 0.6, 5.8, 2.6, x + 5, 6.4, 5, CANOPY));
    parts.push(vb(x + 0.4, 6.8, 2.6, x + 4, 8.2, 2.8, G));
  }
  for (const x of [-20, -15, 13, 18]) parts.push(vb(x, 1.4, 2, x + 3, 4.4, 2.2, G));
  for (let i = 0; i < 6; i++) parts.push(vb(-20 + i * 7, 7.6, -14 + (i % 2) * 6, -17.6 + i * 7, 8.8, -12 + (i % 2) * 6, '#b5bac0'));
  parts.push(...parkedCars(-23, 23, 5, 17, seed));
  for (const x of [-12, 12]) parts.push(...lamp(x, 4.6, 7), ...smallTree(x + (x < 0 ? -6 : 6), 3.2, seed + x, 7));
  return parts;
}

/** The first batch with their communities and footprints (gallery drafts until wired, M33). */
export const CITY_SYMBOL_DRAFTS: { code: string; label: string; tiles: [number, number]; build: (seed: number) => BoxPart[] }[] = [
  { code: 'BLN', label: 'Saddle-roof arena', tiles: [4, 4], build: saddleArena },
  { code: 'UOC', label: 'Speed-skating oval', tiles: [5, 3], build: speedSkatingOval },
  { code: 'MEA', label: 'Big shopping centre', tiles: [5, 4], build: bigShoppingCentre },
  { code: 'SET', label: 'Mosaic hospital', tiles: [4, 3], build: mosaicHospital },
  { code: 'LPK', label: 'University carillon tower', tiles: [2, 2], build: carillonTower },
  { code: 'BRD', label: 'Zoo island', tiles: [6, 4], build: zooIsland },
  { code: 'EAG', label: 'Pioneer main street', tiles: [4, 3], build: pioneerMainStreet },
  { code: 'VAR', label: 'Mall front entrance', tiles: [4, 3], build: mallFrontEntrance },
];
