/**
 * Starter places of the community track (requirement.md v1.55 §7.6c): the real recreation places a
 * community has, as little scenes rather than bare fields, and the small touches between them.
 * Generic, no brands or sign text. Voxels (12 per tile), front towards +z, centred on the lot.
 *
 * Seasonal looks (§7.6c): a place keeps its lot and name all year and only its look changes.
 * `summer = true` draws the look outside the ice season (outdoor rinks become ball hockey, the
 * snowman corner a lemonade stand, the backyard rink a garden, the splash park turns its water on).
 * Nets, flags and leaves are `sway` so they move with the real wind (§10.4).
 */
import { asBob, asSway, type BoxPart } from '../boxes';
import { extent, VOXEL_DESIGNS } from './designFit';
import { bench, fence, FLOWERS, ICE, IRON, lamp, PAVING, smallTree, WOOD, WOOD_DARK } from './placeParts';
import { ART } from './samples';
import { gableRoof, pick, rnd, shade, V, vb, vmove, windowZ } from './voxel';

const GRASS = '#93cb6c';
const LINE = '#f4f1ea';
const CONCRETE = '#cfc9bd';
const SAND = '#ecd9a6';

/** The grass under a lot of hx × hz voxels (half sizes). */
const grass = (hx: number, hz: number, c = GRASS): BoxPart => vb(-hx, 0, -hz, hx, 0.3, hz, c);

/** A thin painted line (y on top of a surface). */
const line = (x0: number, z0: number, x1: number, z1: number, y: number, c = LINE): BoxPart => vb(x0, y, z0, x1, y + 0.05, z1, c);

/** A square outline (a painted circle in voxel style) centred at (x, z). */
const ring = (x: number, z: number, r: number, y: number, c = LINE): BoxPart[] => [
  line(x - r, z - r, x + r, z - r + 0.3, y, c),
  line(x - r, z + r - 0.3, x + r, z + r, y, c),
  line(x - r, z - r, x - r + 0.3, z + r, y, c),
  line(x + r - 0.3, z - r, x + r, z + r, y, c),
];

/** A ball basket with coloured balls. */
const ballBin = (x: number, z: number, ball: string): BoxPart[] => [
  vb(x - 1.2, 0.3, z - 1.2, x + 1.2, 1.8, z + 1.2, IRON),
  vb(x - 1, 1.8, z - 1, x + 1, 2.4, z + 1, ball),
];

/** A small flag on a pole, moving with the wind. */
const flag = (x: number, z: number, c: string, h = 5): BoxPart[] => [vb(x - 0.2, 0.3, z - 0.2, x + 0.2, h, z + 0.2, '#fbf8f2'), ...asSway([vb(x + 0.2, h - 1.6, z - 0.1, x + 2, h - 0.4, z + 0.1, c)])];

// --- Real places --------------------------------------------------------------------------------

/** Basketball court (2 × 2): a terracotta court with lines, two hoops with nets, a bench, a ball bin, a lamp. */
export function basketballCourt(seed: number): BoxPart[] {
  const court = pick(['#d9845f', '#6f9ccf', '#5f9a7a'], rnd(seed, 1));
  const y = 0.45;
  const parts: BoxPart[] = [grass(12, 12), vb(-11, 0.3, -8.5, 11, y, 6.5, court)];
  parts.push(line(-11, -8.5, 11, -8.2, y), line(-11, 6.2, 11, 6.5, y), line(-11, -8.5, -10.7, 6.5, y), line(10.7, -8.5, 11, 6.5, y), line(-0.15, -8.5, 0.15, 6.5, y));
  parts.push(...ring(0, -1, 2, y));
  for (const s of [-1, 1]) {
    const x = s * 11;
    // the key (painted lane) and the hoop: post, backboard, rim and a net that moves in the wind
    parts.push(vb(x - s * 4.2, y, -3.2, x, y + 0.04, 1.2, shade(court, -0.12)), line(x - s * 4.2, -3.2, x - s * 4, 1.2, y));
    parts.push(vb(x + s * 0.2 - 0.3, 0.3, -1.3, x + s * 0.2 + 0.3, 8, -0.7, IRON));
    parts.push(vb(x - 0.2, 6.4, -2.6, x + 0.2, 9, 0.6, '#fbf8f2'), vb(x - s * 0.25 - 0.1, 6.8, -1.4, x - s * 0.25 + 0.1, 7.8, -0.6, '#e0453c'));
    parts.push(vb(x - s * 2.2, 6.6, -1.9, x - s * 0.4, 6.9, -0.1, '#e8743c'));
    parts.push(...asSway([vb(x - s * 2, 5.4, -1.7, x - s * 0.6, 6.6, -0.3, '#fbf8f2')]));
  }
  parts.push(...bench(-5, 9.4), ...ballBin(4, 9.4, '#e8743c'), ...lamp(10.5, 9.5, 10), ...smallTree(-10.4, 9.6, seed, 7));
  return parts;
}

/** Pickleball courts (2 × 2): two small green courts with low nets inside a low fence. */
export function pickleballCourts(seed: number): BoxPart[] {
  const y = 0.45;
  const parts: BoxPart[] = [grass(12, 12), vb(-11, 0.3, -10, 11, 0.4, 8, '#5d7f9c')];
  for (const [x0, x1] of [[-10.4, -0.6], [0.6, 10.4]]) {
    const cx = (x0 + x1) / 2;
    parts.push(vb(x0, 0.4, -9, x1, y, 7, '#6fae7d'), line(x0, -9, x1, -8.7, y), line(x0, 6.7, x1, 7, y), line(x0, -9, x0 + 0.3, 7, y), line(x1 - 0.3, -9, x1, 7, y));
    parts.push(line(x0, -3.6, x1, -3.3, y), line(x0, 1.3, x1, 1.6, y), line(cx - 0.15, -9, cx + 0.15, -3.6, y), line(cx - 0.15, 1.6, cx + 0.15, 7, y));
    // the low net between the kitchen lines
    parts.push(vb(x0 - 0.3, y, -1.3, x0, 2, -0.7, IRON), vb(x1, y, -1.3, x1 + 0.3, 2, -0.7, IRON), vb(x0, 0.8, -1.08, x1, 1.6, -0.92, '#3a3f48'), vb(x0, 1.6, -1.12, x1, 1.8, -0.88, LINE));
  }
  parts.push(...fence(-11, -10, 11, -10, '#2f5e45', 3), ...fence(-11, -10, -11, 8, '#2f5e45', 3), ...fence(11, -10, 11, 8, '#2f5e45', 3));
  parts.push(...bench(-5, 10), ...ballBin(5, 10, '#d9f06a'), ...smallTree(10, 10.4, seed, 6));
  return parts;
}

/** Volleyball court (2 × 2): a sand court with a net on two posts, a ball and a cooler. */
export function volleyballCourt(seed: number): BoxPart[] {
  const parts: BoxPart[] = [grass(12, 12), vb(-11, 0.3, -9, 11, 0.7, 7, SAND)];
  parts.push(line(-10, -8, 10, -7.7, 0.7, '#3d6fb8'), line(-10, 5.7, 10, 6, 0.7, '#3d6fb8'), line(-10, -8, -9.7, 6, 0.7, '#3d6fb8'), line(9.7, -8, 10, 6, 0.7, '#3d6fb8'));
  parts.push(vb(-0.4, 0.7, -9.6, 0.4, 7.6, -8.8, WOOD), vb(-0.4, 0.7, 6.8, 0.4, 7.6, 7.6, WOOD));
  parts.push(...asSway([vb(-0.1, 5, -8.8, 0.1, 7, 6.8, '#3a3f48')]), vb(-0.15, 7, -8.8, 0.15, 7.3, 6.8, LINE));
  parts.push(vb(4, 0.7, 2, 5.2, 1.9, 3.2, '#fbf8f2'), vb(4.3, 1.9, 2.3, 4.9, 2, 2.9, '#e9c46a'));
  parts.push(vb(-9, 0.3, 8.6, -6, 2.2, 10.6, '#3d6fb8'), vb(-9.1, 2.2, 8.5, -5.9, 2.6, 10.7, LINE));
  parts.push(...bench(4, 9.6), ...smallTree(10, 10, seed, 7));
  return parts;
}

/** Splash park (2 × 2): a spray pad with a mushroom sprayer, a hoop arch and a bucket tower; water on in summer. */
export function splashPark(seed: number, summer = false): BoxPart[] {
  const pad = '#b9d6e8';
  const parts: BoxPart[] = [grass(12, 12), vb(-10, 0.3, -10, 10, 0.5, 8, pad)];
  for (let i = 0; i < 6; i++) parts.push(vb(-9 + i * 3, 0.5, -9, -7.6 + i * 3, 0.55, 7, shade(pad, i % 2 ? 0.06 : -0.04)));
  // mushroom sprayer, hoop arch and bucket tower
  parts.push(vb(-6.4, 0.5, -5.4, -5.6, 5, -4.6, '#e9c46a'), vb(-9, 5, -8, -3, 6, -2, '#ef9b7f'));
  parts.push(vb(2, 0.5, -6.4, 2.8, 6, -5.6, '#9fd0bd'), vb(7.2, 0.5, -6.4, 8, 6, -5.6, '#9fd0bd'), vb(2, 6, -6.4, 8, 6.8, -5.6, '#9fd0bd'));
  parts.push(vb(4.6, 0.5, 2.6, 5.4, 9, 3.4, '#b9a6e2'), vb(3.6, 8, 2, 6.4, 9.6, 4, '#e3a1a6'), vb(3, 6.4, 2.6, 4.6, 7.6, 3.4, '#e9c46a'));
  if (summer) {
    // water springing up and down (§7.6c summer look)
    const W = '#5fb3ea';
    parts.push(vb(-8.6, 1.5, -7.6, -3.4, 5, -2.4, W, 'jet'));
    parts.push(vb(4, 0.5, -6.6, 6.2, 6, -5.4, W, 'jet'));
    parts.push(vb(3, 0.5, 2, 4.6, 6.4, 4, W, 'jet'));
    for (const [x, z, h] of [[-2, 1, 4.4], [-4.4, 4, 3.4], [1, -1.4, 5], [-6.6, 0.6, 3.8], [6, 5, 3.6]]) parts.push(vb(x - 0.7, 0.5, z - 0.7, x + 0.7, h, z + 0.7, W, 'jet'));
  } else {
    parts.push(vb(-9, 0.5, 5, -6, 1.2, 7.6, '#f7fbff'), vb(6, 0.5, -9, 9, 1, -7, '#f7fbff'));
  }
  parts.push(...bench(-4, 10), ...bench(5, 10), ...smallTree(10.4, 10.2, seed, 7), ...smallTree(-10.4, 10.2, seed + 1, 6));
  return parts;
}

/** Skate park (3 × 2): a concrete bowl area with two quarter pipes, a fun box with a rail, a bench and a lamp. */
export function skatePark(seed: number): BoxPart[] {
  const C = CONCRETE;
  const parts: BoxPart[] = [grass(18, 12), vb(-17, 0.3, -10, 17, 0.6, 8, C)];
  // quarter pipes: stepped slopes at both ends, coping on top
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x0 = s * (16.5 - i * 1.2);
      parts.push(vb(Math.min(x0, x0 - s * 1.2), 0.6, -8.5, Math.max(x0, x0 - s * 1.2), 0.6 + (5 - i) * 1.1, 6.5, shade(C, -0.02 * i)));
    }
    parts.push(vb(s * 16.5 - 0.4, 6.1, -8.5, s * 16.5 + 0.4, 6.5, 6.5, IRON));
  }
  // fun box with a ledge and a rail, painted pastel stripes
  parts.push(vb(-4, 0.6, -3, 4, 2.6, 2, shade(C, -0.06)), vb(-4, 2.6, -3, 4, 2.8, -2.4, IRON));
  parts.push(vb(-9, 0.6, 4.6, -8.6, 2.6, 5, IRON), vb(-1, 0.6, 4.6, -0.6, 2.6, 5, IRON), vb(-9, 2.6, 4.6, -0.6, 3, 5, IRON));
  for (const [i, c] of ['#ef9b7f', '#9fd0bd', '#b9a6e2'].entries()) parts.push(vb(-4 + i * 2.7, 1.2, 2, -2 + i * 2.7, 2.2, 2.05, c));
  parts.push(...bench(10, 10), ...lamp(-16.4, 9.6, 11), ...smallTree(16.4, 9.8, seed, 7), ...smallTree(-12, 10.2, seed + 1, 6));
  return parts;
}

/** Library (3 × 2): a low modern library with a big window band, a book-coloured panel, a reading bench and a bike rack. */
export function library(seed: number): BoxPart[] {
  const wall = pick(['#e9dccb', '#f3dcc0', '#e4ecdc'], rnd(seed, 2));
  const roof = pick(['#93b8db', '#a8c69a', '#c79a76'], rnd(seed, 3));
  const parts: BoxPart[] = [grass(18, 12), vb(-16, 0.3, 2, 16, 0.5, 11, PAVING)];
  parts.push(vb(-14, 0.3, -10, 14, 11, 2, wall));
  parts.push(...windowZ(-12, 6, 2.5, 8.5, 2, ART.glass));
  // a panel of book spines beside the door
  for (let i = 0; i < 6; i++) parts.push(vb(7.6 + i * 0.9, 2, 2, 8.4 + i * 0.9, 8.5 - (i % 3) * 0.8, 2.3, pick(['#ef9b7f', '#e9c46a', '#93b8db', '#a8c69a', '#e3a1a6'], rnd(seed, i))));
  parts.push(vb(11, 0.3, 2, 13.4, 6, 2.3, ART.door), vb(10, 6.4, 2, 14.4, 7.2, 4.6, roof));
  // a flat roof with a coloured edge and a skylight (a modern branch library)
  parts.push({ ...vb(-15, 11, -11, 15, 12, 3, roof), tag: 'roof' as const }, vb(-15.2, 12, 2.4, 15.2, 12.6, 3.2, shade(roof, -0.15)));
  parts.push(vb(-6, 12, -7, 2, 13.4, -2, '#cfe6f2'), vb(-6.2, 13.4, -7.2, 2.2, 13.7, -1.8, shade(roof, -0.1)));
  parts.push(...bench(-6, 8.6), ...bench(2, 8.6));
  for (let i = 0; i < 3; i++) parts.push(vb(-15 + i * 1.6, 0.5, 6, -14.6 + i * 1.6, 2.4, 9, IRON));
  parts.push(...smallTree(16, 9, seed, 8), ...smallTree(-16.4, 4, seed + 1, 7));
  return parts;
}

/** Soccer field (3 × 3): a striped pitch with lines, two goals with nets, corner flags, a short bleacher and a lamp. */
export function soccerField(seed: number): BoxPart[] {
  const parts: BoxPart[] = [grass(18, 18, '#8cc867')];
  for (let i = 0; i < 8; i++) parts.push(vb(-16, 0.3, -15 + i * 3.5, 16, 0.4, -11.5 + i * 3.5, i % 2 ? '#7fbf5c' : '#8fcb67'));
  const y = 0.4;
  parts.push(line(-16, -15, 16, -14.7, y), line(-16, 12.7, 16, 13, y), line(-16, -15, -15.7, 13, y), line(15.7, -15, 16, 13, y), line(-0.15, -15, 0.15, 13, y));
  parts.push(...ring(0, -1, 3.5, y));
  for (const s of [-1, 1]) {
    const x = s * 16;
    parts.push(line(x - s * 4.5, -6, x - s * 4.2, 4, y), line(Math.min(x, x - s * 4.5), -6, Math.max(x, x - s * 4.5), -5.7, y), line(Math.min(x, x - s * 4.5), 3.7, Math.max(x, x - s * 4.5), 4, y));
    // the goal: white frame and a net that moves in the wind
    parts.push(vb(x - 0.3, y, -3.6, x + 0.3, 4.4, -3.2, '#fbf8f2'), vb(x - 0.3, y, 1.2, x + 0.3, 4.4, 1.6, '#fbf8f2'), vb(x - 0.3, 4.4, -3.6, x + 0.3, 4.8, 1.6, '#fbf8f2'));
    parts.push(...asSway([vb(x + s * 2, y, -3.4, x + s * 2.2, 3.6, 1.4, '#f4f7f9'), vb(Math.min(x, x + s * 2.2), 4.2, -3.4, Math.max(x, x + s * 2.2), 4.3, 1.4, '#f4f7f9')]));
    parts.push(...flag(s * 16, -15, '#e9c46a'), ...flag(s * 16, 13, '#e9c46a'));
  }
  // a short wooden bleacher and a lamp on the near side
  for (let i = 0; i < 3; i++) parts.push(vb(-8, 0.3, 14.4 + i * 1.1, 8, 1.4 + i * 1.2, 15.6 + i * 1.1, i % 2 ? WOOD : WOOD_DARK));
  parts.push(...lamp(-17, 16, 12), ...lamp(17, 16, 12), ...smallTree(12.5, 16.5, seed, 6));
  return parts;
}

/** Ball diamond (3 × 3, compact): a dirt infield with bases and a mound, a backstop, two dugout benches and a small scoreboard. */
export function ballDiamondCompact(seed: number): BoxPart[] {
  const DIRT = '#d6a774';
  const parts: BoxPart[] = [grass(18, 18, '#8cc867')];
  // outfield arc stripes and a low outfield fence at the back
  for (let i = 0; i < 6; i++) parts.push(vb(-16 + i * 2, 0.3, -16 + i * 1.5, 16 - i * 2, 0.35, -14 + i * 1.5, i % 2 ? '#7fbf5c' : '#8fcb67'));
  parts.push(...fence(-16, -16, 16, -16, '#4f8a6a', 3));
  // infield: a diamond of dirt (stepped squares), bases, pitcher's mound and home plate
  const hz = 10;
  for (let i = 0; i < 9; i++) parts.push(vb(-i, 0.35, hz - 18 + i, i, 0.5, hz - i, DIRT));
  for (let i = 0; i < 5; i++) parts.push(vb(-i * 0.8, 0.5, hz - 13 + i * 0.8, i * 0.8, 0.55, hz - 5 - i * 0.8, '#7fbf5c'));
  for (const [x, z] of [[8, hz - 9], [0, hz - 17], [-8, hz - 9]]) parts.push(vb(x - 0.8, 0.5, z - 0.8, x + 0.8, 0.8, z + 0.8, '#fbf8f2'));
  parts.push(vb(-1.4, 0.5, hz - 10.4, 1.4, 1.1, hz - 7.6, shade(DIRT, -0.08)), vb(-0.7, 0.5, hz - 0.7, 0.7, 0.7, hz + 0.7, '#fbf8f2'));
  // backstop behind home plate and two dugout benches with roofs
  parts.push(...fence(-5, hz + 4, 5, hz + 4, IRON, 8), ...fence(-5, hz + 4, -7, hz + 1, IRON, 6), ...fence(5, hz + 4, 7, hz + 1, IRON, 6));
  for (const s of [-1, 1]) parts.push(...bench(s * 12, hz + 2), vb(s * 12 - 3, 3.4, hz + 1, s * 12 + 3, 3.8, hz + 3.4, '#93b8db'), vb(s * 12 - 2.8, 0.3, hz + 3, s * 12 - 2.4, 3.4, hz + 3.4, IRON), vb(s * 12 + 2.4, 0.3, hz + 3, s * 12 + 2.8, 3.4, hz + 3.4, IRON));
  // a small hand-turned scoreboard beyond the fence
  parts.push(vb(10, 0.3, -17.6, 10.6, 6, -17, IRON), vb(15, 0.3, -17.6, 15.6, 6, -17, IRON), vb(9.6, 6, -17.8, 16, 10, -17, '#2f5e45'));
  for (let i = 0; i < 3; i++) parts.push(vb(10.6 + i * 1.9, 7, -16.95, 11.8 + i * 1.9, 9, -16.9, '#fbf8f2'));
  parts.push(...smallTree(-15.6, 16, seed, 7), ...lamp(16.5, 15.5, 12));
  return parts;
}

/** Outdoor rink in summer (3 × 2): the same boards around a sport court with two ball hockey nets. */
export function outdoorRinkSummer(winter: BoxPart[]): BoxPart[] {
  const parts = winter.map((b) => (b.c === ICE ? { ...b, c: '#9fb3c4' } : b.c === '#c8e6f4' ? { ...b, c: '#e9c46a' } : b));
  for (const s of [-1, 1]) {
    const x = s * 12;
    parts.push(vb(x - 0.6, 0.6, -2, x + 0.6, 2.6, -1.6, '#e0453c'), vb(x - 0.6, 0.6, 1.6, x + 0.6, 2.6, 2, '#e0453c'), vb(x - 0.6, 2.2, -2, x + 0.6, 2.6, 2, '#e0453c'));
    parts.push(...asSway([vb(x + s * 0.6, 0.6, -1.8, x + s * 1.6, 2.4, 1.8, '#f4f1ea')]));
  }
  parts.push(vb(-1, 0.6, -0.4, 0, 1.2, 0.6, '#e8743c'));
  return parts;
}

/** Top of a surface that counts as ground for snow: courts, fields, sand and their lines (voxels). */
const GROUND_TOP = 0.8 / V;

/**
 * Courts and fields under real snow (v1.55 §7.6c): flat surfaces on the ground are tagged `ground`,
 * so snow covers them fully when it lies; rink ice and the models' own water stay as they are.
 */
export function underSnow(parts: BoxPart[]): BoxPart[] {
  return parts.map((b) => (b.layer === 'solid' && !b.tag && b.c !== ICE && b.p[1] + b.s[1] / 2 <= GROUND_TOP ? { ...b, tag: 'ground' } : b));
}

// --- Small touches ------------------------------------------------------------------------------

/** Little Free Library (1 × 1): a tiny house of books on a post, with a flower pot. */
export function littleFreeLibrary(seed: number): BoxPart[] {
  const c = pick(ART.roofs, rnd(seed, 4));
  const parts: BoxPart[] = [grass(6, 6), vb(-0.6, 0.3, -0.6, 0.6, 4.4, 0.6, WOOD_DARK)];
  parts.push(vb(-2.4, 4.4, -1.8, 2.4, 8, 1.8, pick(ART.walls, rnd(seed, 5))));
  parts.push(vb(-1.8, 4.9, 1.8, 1.8, 7.4, 2, '#cfe6f2'));
  for (let i = 0; i < 5; i++) parts.push(vb(-1.6 + i * 0.7, 5, 1.2, -1.1 + i * 0.7, 6.8 - (i % 2) * 0.5, 1.7, pick(FLOWERS, rnd(seed, i + 7))));
  parts.push(...gableRoof(-2.9, 2.9, -2.3, 2.3, 8, c, c, 0.4).map((b) => ({ ...b, tag: 'roof' as const })));
  parts.push(vb(2.4, 0.3, 2.4, 4.4, 1.8, 4.4, '#c4694f'), ...asSway([vb(2.6, 1.8, 2.6, 4.2, 3, 4.2, '#79b85a')]), vb(3, 3, 3, 3.8, 3.6, 3.8, pick(FLOWERS, rnd(seed, 3))));
  return parts;
}

/** Community mailbox (1 × 1): a grey cluster mailbox on a small concrete pad (no logo). */
export function communityMailbox(seed: number): BoxPart[] {
  const parts: BoxPart[] = [grass(6, 6), vb(-4, 0.3, -2.6, 4, 0.6, 3.4, CONCRETE)];
  parts.push(vb(-3, 0.6, -1.8, 3, 1.2, 1.8, '#9aa2ad'), vb(-3.2, 1.2, -2, 3.2, 7.4, 2, '#d9dde3'), vb(-3.4, 7.4, -2.2, 3.4, 8, 2.2, '#b7bec8'));
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) parts.push(vb(-2.6 + c * 1.8, 1.8 + r * 1.4, 2, -1.2 + c * 1.8, 2.9 + r * 1.4, 2.15, '#c3c9d1'));
  parts.push(vb(3.6, 0.3, 3, 4.8, 3.6, 4.2, '#e46a5c'), ...smallTree(-4.4, 4.4, seed, 5));
  return parts;
}

/** Bench with flower pots (1 × 1). */
export function flowerBench(seed: number): BoxPart[] {
  const parts: BoxPart[] = [grass(6, 6), vb(-5, 0.3, -1, 5, 0.5, 3, PAVING), ...bench(0, 1)];
  for (const x of [-4.2, 4.2]) {
    parts.push(vb(x - 1, 0.5, 0, x + 1, 2, 2, '#c4694f'));
    parts.push(...asSway([vb(x - 0.9, 2, 0.1, x + 0.9, 3.2, 1.9, '#79b85a')]), vb(x - 0.4, 3.2, 0.6, x + 0.4, 3.8, 1.4, pick(FLOWERS, rnd(seed, x))));
  }
  return parts;
}

/** Bird-feeder tree (1 × 1): a leafy tree with a hanging feeder and two birds. */
export function birdFeederTree(seed: number): BoxPart[] {
  const parts: BoxPart[] = [grass(6, 6), ...smallTree(0, 0, seed, 11)];
  parts.push(vb(2.6, 5.4, -0.1, 2.8, 7.4, 0.1, IRON), vb(1.8, 4.4, -0.8, 3.6, 5.4, 0.8, WOOD), vb(1.6, 5.4, -1, 3.8, 5.8, 1, '#c4694f'));
  // two birds, one on the feeder and one on the ground, bobbing a little
  parts.push(...asBob([vb(3.6, 4.6, -0.3, 4.4, 5.2, 0.3, '#e46a5c'), vb(4.3, 4.8, -0.1, 4.7, 5, 0.1, '#e9c46a')]));
  parts.push(...asBob([vb(-3.4, 0.3, 3, -2.6, 0.8, 3.6, '#5b7fb8'), vb(-2.7, 0.5, 3.1, -2.4, 0.7, 3.3, '#e9c46a')]));
  return parts;
}

/** Bus stop (2 × 1): a glass shelter with a bench and a sign pole (no text). */
export function busStop(seed: number): BoxPart[] {
  const parts: BoxPart[] = [grass(12, 6), vb(-11, 0.3, -1, 11, 0.5, 5, PAVING), vb(-11, 0.3, 5, 11, 0.6, 6, '#bdb6aa')];
  parts.push(vb(-6, 0.5, -1, -5.6, 8, -0.6, IRON), vb(5.6, 0.5, -1, 6, 8, -0.6, IRON), vb(-6, 0.5, 2.6, -5.6, 8, 3, IRON), vb(5.6, 0.5, 2.6, 6, 8, 3, IRON));
  parts.push(vb(-5.6, 1.4, -0.9, 5.6, 7.4, -0.7, '#cfe6f2', 'ghost'), vb(-5.9, 1.4, -0.6, -5.7, 7.4, 2.6, '#cfe6f2', 'ghost'));
  parts.push(vb(-6.6, 8, -1.4, 6.6, 8.6, 3.4, pick(['#93b8db', '#a8c69a', '#ef9b7f'], rnd(seed, 6))));
  parts.push(...bench(0, 0.6), vb(8.8, 0.5, 2.6, 9.2, 9, 3, IRON), vb(8, 7.6, 2.5, 10, 9.4, 3.1, '#3d6fb8'), vb(8.4, 8, 3.1, 9.6, 9, 3.15, '#fbf8f2'));
  return parts;
}

/** Snowman corner (2 × 2): a snowman with a sled and snow piles; in summer a lemonade stand under an umbrella. */
export function snowmanCorner(seed: number, summer = false): BoxPart[] {
  if (summer) {
    const parts: BoxPart[] = [grass(12, 12), vb(-6, 0.3, -3, 6, 4.4, 1, '#fbf8f2'), vb(-6.2, 4.4, -3.2, 6.2, 4.8, 1.2, '#e9c46a')];
    for (let i = 0; i < 6; i++) parts.push(vb(-5.8 + i * 2, 0.4, 1, -4.2 + i * 2, 4.2, 1.1, i % 2 ? '#e9c46a' : '#fbf8f2'));
    parts.push(vb(-3, 4.8, -2, -2, 6.4, -1, '#f2e27a'), vb(-1, 4.8, -2, 0, 5.8, -1, '#fbf8f2'), vb(1, 4.8, -2, 2, 5.8, -1, '#fbf8f2'));
    parts.push(vb(-0.2, 4.8, -0.2, 0.2, 13, 0.2, IRON), ...asSway([vb(-6, 12, -5, 6, 13, 5, '#ef9b7f'), vb(-4, 13, -3, 4, 13.6, 3, '#fbf8f2')]));
    parts.push(vb(-8, 0.3, 4, -6, 3.2, 6, WOOD), vb(6, 0.3, 4, 8, 3.2, 6, WOOD), ...smallTree(9.6, -8.6, seed, 7));
    return parts;
  }
  const parts: BoxPart[] = [grass(12, 12, '#eef4f7')];
  parts.push(...vmove(VOXEL_DESIGNS.snowman.build(seed), -2, 0.3, -1));
  parts.push(vb(3, 0.3, 2, 9, 0.9, 5, '#e0453c'), vb(3, 0.9, 2, 3.6, 2.2, 5, '#e0453c'), vb(8, 0.3, 3, 11, 0.5, 3.4, WOOD_DARK));
  for (const [x, z, r] of [[7, -7, 2.4], [-9, 6, 2]]) parts.push(vb(x - r, 0.3, z - r, x + r, 0.3 + r * 0.7, z + r, '#f7fbff'));
  // a little snow fort with a doorway and a pile of snowballs
  parts.push(vb(-11, 0.3, -10, -3, 3.2, -8.6, '#f7fbff'), vb(-11, 0.3, -8.6, -9.6, 3.2, -3, '#f7fbff'), vb(-6, 0.3, -8.6, -4.6, 3.2, -6, '#f7fbff'), vb(-11, 3.2, -10, -9.6, 4.2, -8.6, '#eef4f7'), vb(-4.4, 3.2, -10, -3, 4.2, -8.6, '#eef4f7'));
  for (const [x, z] of [[-8, -6], [-7, -5], [-8, -4.6]]) parts.push(vb(x - 0.5, 0.3, z - 0.5, x + 0.5, 1.2, z + 0.5, '#fbfdff'));
  parts.push(...smallTree(9.6, -8.6, seed, 7));
  return parts;
}

/** Backyard rink (2 × 2): a small homemade rink in wooden boards with mini nets and a shovel; in summer raised garden beds. */
export function backyardRink(seed: number, summer = false): BoxPart[] {
  if (summer) {
    const parts: BoxPart[] = [grass(12, 12)];
    for (const [x, z] of [[-6, -5], [5, -5], [-6, 5], [5, 5]]) {
      parts.push(vb(x - 4, 0.3, z - 3, x + 4, 2, z + 3, WOOD), vb(x - 3.6, 2, z - 2.6, x + 3.6, 2.2, z + 2.6, '#8a6343'));
      for (let i = 0; i < 3; i++) parts.push(...asSway([vb(x - 3 + i * 2.6, 2.2, z - 1.6, x - 1.6 + i * 2.6, 3.6, z + 1.6, pick(['#79b85a', '#8cc867', '#e46a5c'], rnd(seed, x, z + i)))]));
    }
    parts.push(vb(-0.6, 0.3, -11, 0.6, 1.2, 11, '#dcc79f'));
    return parts;
  }
  const parts: BoxPart[] = [grass(12, 12, '#eef4f7'), vb(-10, 0.3, -8, 10, 0.7, 7, ICE)];
  parts.push(vb(-10.4, 0.3, -8.4, 10.4, 2, -8, WOOD), vb(-10.4, 0.3, 7, 10.4, 2, 7.4, WOOD), vb(-10.4, 0.3, -8, -10, 2, 7, WOOD), vb(10, 0.3, -8, 10.4, 2, 7, WOOD));
  for (const s of [-1, 1]) parts.push(vb(s * 8.6 - 0.4, 0.7, -1.6, s * 8.6 + 0.4, 2, 1.6, '#e0453c'));
  parts.push(vb(-11.6, 0.3, 8.6, -11.2, 4.4, 9, WOOD_DARK), vb(-12, 0.3, 8.4, -10.8, 1, 9.8, IRON), ...smallTree(10, 10, seed, 7));
  return parts;
}

/** Keeps a model inside its lot: centred, and shrunk a few percent when a tree or lamp at the edge pokes out. */
function inLot(build: (seed: number, summer?: boolean) => BoxPart[], w: number, d: number) {
  return (seed: number, summer = false): BoxPart[] => {
    const parts = build(seed, summer);
    const e = extent(parts);
    const k = Math.min(1, (w * V) / e.w, (d * V) / e.d);
    // extent() is in voxels, box positions in tiles
    const cx = e.cx / V;
    const cz = e.cz / V;
    return parts.map((b) => ({ ...b, p: [(b.p[0] - cx) * k, b.p[1], (b.p[2] - cz) * k], s: [b.s[0] * k, b.s[1], b.s[2] * k] }));
  };
}

/** Every starter place with its footprint, for the gallery and tests (§7.6c). */
export const STARTER_PLACES: Record<string, { label: string; tiles: [number, number]; build: (seed: number, summer?: boolean) => BoxPart[]; seasonal?: boolean }> = {
  'real.basketball-court': { label: 'Basketball court', tiles: [2, 2], build: inLot(basketballCourt, 2, 2) },
  'real.pickleball-courts': { label: 'Pickleball courts', tiles: [2, 2], build: inLot(pickleballCourts, 2, 2) },
  'real.volleyball-court': { label: 'Volleyball court', tiles: [2, 2], build: inLot(volleyballCourt, 2, 2) },
  'real.splash-park': { label: 'Splash park', tiles: [2, 2], build: inLot(splashPark, 2, 2), seasonal: true },
  'real.skate-park': { label: 'Skate park', tiles: [3, 2], build: inLot(skatePark, 3, 2) },
  'real.library': { label: 'Library', tiles: [3, 2], build: inLot(library, 3, 2) },
  'real.soccer-field': { label: 'Soccer field', tiles: [3, 3], build: inLot(soccerField, 3, 3) },
  'real.ball-diamond': { label: 'Ball diamond', tiles: [3, 3], build: inLot(ballDiamondCompact, 3, 3) },
  'touch.little-free-library': { label: 'Little Free Library', tiles: [1, 1], build: inLot(littleFreeLibrary, 1, 1) },
  'touch.community-mailbox': { label: 'Community mailbox', tiles: [1, 1], build: inLot(communityMailbox, 1, 1) },
  'touch.flower-bench': { label: 'Bench with flower pots', tiles: [1, 1], build: inLot(flowerBench, 1, 1) },
  'touch.bird-feeder-tree': { label: 'Bird-feeder tree', tiles: [1, 1], build: inLot(birdFeederTree, 1, 1) },
  'touch.bus-stop': { label: 'Bus stop', tiles: [2, 1], build: inLot(busStop, 2, 1) },
  'touch.snowman-corner': { label: 'Snowman corner', tiles: [2, 2], build: inLot(snowmanCorner, 2, 2), seasonal: true },
  'touch.backyard-rink': { label: 'Backyard rink', tiles: [2, 2], build: inLot(backyardRink, 2, 2), seasonal: true },
};
