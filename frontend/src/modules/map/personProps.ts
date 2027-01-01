/**
 * What people hold and wear on top of their character model, placed from the model's own bones
 * after it is posed, shared by the map and the model bench:
 *
 * - **Held things** (world space, one mesh per person): the work tool (Polyfork axe and maul,
 *   code-built fishing rod, broom and spoon), the feed bucket and the teacher's book (Polyfork), the
 *   trader's crate, the night lantern (Polyfork farm lantern) and the rain umbrella (code-built: a
 *   ribbed canopy on a shaft with a hooked handle). The grip sits in the fist; tools point along the
 *   forearm and turn forward like a held handle; lanterns and buckets hang straight down; umbrellas
 *   stand straight up out of the hand.
 * - **Worn things** (children of the Head bone): the winter beanie and the hair shown while a chinook
 *   has the hat, both taken from other base-family characters (`loadPart`), so they fit the head.
 *
 * Geometry is built once and shared; each person only owns its meshes.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boneAt, loadPart, loadProp, type Actor } from './lifeModels';
import type { Load } from './npcLife';
import type { Work } from './npcSim';

/** People and animals are drawn a little larger than true scale so they read and can be tapped at the default zoom. */
export const PERSON_SCALE = 1.45;

/** The code-built rig's prop shapes (also its fallback). */
export const PROP_PARTS = {
  hatTop: new THREE.CylinderGeometry(0.07, 0.078, 0.07, 8).translate(0, 0.035, 0),
  hatBrim: new THREE.CylinderGeometry(0.13, 0.13, 0.012, 10),
  umbrella: new THREE.ConeGeometry(0.26, 0.1, 8).translate(0, 0.05, 0),
  stick: new THREE.CylinderGeometry(0.008, 0.008, 0.42, 4).translate(0, -0.21, 0),
  lantern: new THREE.BoxGeometry(0.08, 0.1, 0.08),
  tool: new THREE.BoxGeometry(0.03, 0.18, 0.03).translate(0, -0.09, 0),
};

/** How a held thing sits in the hand. */
type Hold = 'tool' | 'hang' | 'upright' | 'chest' | 'both' | 'shoulder' | 'hip' | 'pull';

interface HeldSpec {
  /** Geometry for a person of scale 1 before PERSON_SCALE (grip at the origin, long side +y). */
  load: () => Promise<THREE.BufferGeometry | null>;
  hold: Hold;
  hand: 'RightHand' | 'LeftHand';
}

const colour = (g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry => {
  const c = new THREE.Color(hex);
  const out = g.index ? g.toNonIndexed() : g;
  const n = out.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'color') out.deleteAttribute(k);
  return out;
};
const join = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
};

/**
 * Puts the grip of a prop at the origin with its long side along +y: near the end of a handle, at the
 * top of a hanging thing, or the middle.
 */
function gripAt(g: THREE.BufferGeometry, where: 'handle' | 'top' | 'middle'): THREE.BufferGeometry {
  g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new THREE.Vector3());
  if (size.x > size.y && size.x >= size.z) g.rotateZ(Math.PI / 2);
  else if (size.z > size.y && size.z > size.x) g.rotateX(Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const c = bb.getCenter(new THREE.Vector3());
  const h = bb.max.y - bb.min.y;
  const y = where === 'top' ? bb.max.y - h * 0.04 : where === 'middle' ? c.y : bb.min.y + h * 0.12;
  g.translate(-c.x, -y, -c.z);
  return g;
}

/** Tools whose head (the wider end) came out at the bottom are turned over, before `gripAt`. */
function headUp(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position;
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const size = b.getSize(new THREE.Vector3());
  if (size.x > size.y && size.x >= size.z) g.rotateZ(Math.PI / 2);
  else if (size.z > size.y && size.z > size.x) g.rotateX(Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const c = bb.getCenter(new THREE.Vector3());
  const h = bb.max.y - bb.min.y;
  let top = 0;
  let bottom = 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const r = Math.hypot(p.getX(i) - c.x, p.getZ(i) - c.z);
    if (y > bb.max.y - h * 0.2) top = Math.max(top, r);
    if (y < bb.min.y + h * 0.2) bottom = Math.max(bottom, r);
  }
  if (bottom > top) g.rotateX(Math.PI);
  return g;
}

const umbrella = (): THREE.BufferGeometry => {
  // A dome canopy (8 panels) on a shaft, a ferrule on top, a hooked wooden handle below the fist.
  const canopy = colour(new THREE.SphereGeometry(0.5, 8, 3, 0, Math.PI * 2, 0, 0.75).translate(0, 0.25, 0), '#232838');
  const tip = colour(new THREE.ConeGeometry(0.012, 0.06, 4).translate(0, 0.77, 0), '#b9a36a');
  const shaft = colour(new THREE.CylinderGeometry(0.011, 0.011, 0.74, 5).translate(0, 0.33, 0), '#3b2c20');
  const hook = colour(new THREE.TorusGeometry(0.035, 0.011, 4, 8, Math.PI).rotateZ(Math.PI).translate(0.035, -0.04, 0), '#5a3a22');
  return join([canopy, tip, shaft, hook]);
};
const fishingRod = (): THREE.BufferGeometry =>
  join([colour(new THREE.CylinderGeometry(0.006, 0.014, 1.5, 4).translate(0, 0.65, 0), '#7a5a34'), colour(new THREE.CylinderGeometry(0.003, 0.003, 0.9, 3).rotateZ(0.9).translate(0.35, 1.1, 0), '#e8e2d0')]);
const broom = (): THREE.BufferGeometry =>
  join([colour(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 5).translate(0, 0.28, 0), '#7a5a34'), colour(new THREE.ConeGeometry(0.09, 0.26, 6).translate(0, 0.86, 0), '#c9a85a')]);
const shovel = (): THREE.BufferGeometry =>
  join([
    colour(new THREE.CylinderGeometry(0.014, 0.014, 0.85, 5).translate(0, 0.25, 0), '#8a6a44'),
    colour(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 5).rotateZ(Math.PI / 2).translate(0, -0.18, 0), '#6b4a2b'),
    colour(new THREE.BoxGeometry(0.24, 0.27, 0.02).translate(0, 0.79, 0), '#a98250'),
    colour(new THREE.BoxGeometry(0.25, 0.035, 0.026).translate(0, 0.925, 0), '#55565c'),
    ...[-0.12, 0.12].map((x) => colour(new THREE.BoxGeometry(0.018, 0.25, 0.05).translate(x, 0.78, 0.015), '#8f6c40')),
  ]);
const spoon = (): THREE.BufferGeometry =>
  join([colour(new THREE.CylinderGeometry(0.01, 0.01, 0.55, 4).translate(0, -0.2, 0), '#8a6a44'), colour(new THREE.SphereGeometry(0.04, 6, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -0.47, 0), '#8a6a44')]);
const crate = (): THREE.BufferGeometry => join([colour(new THREE.BoxGeometry(0.34, 0.24, 0.26), '#8a6a3a'), colour(new THREE.BoxGeometry(0.36, 0.03, 0.28).translate(0, 0.12, 0), '#6a4a2a')]);

/** Firewood for the shoulder, long side forward (+z). */
const firewood = (): THREE.BufferGeometry =>
  join([[-0.07, 0, '#7f5a3a'], [0.07, 0.01, '#8a6444'], [0, 0.11, '#755235']].map(([x, y, c]) => colour(new THREE.CylinderGeometry(0.062, 0.066, 0.85, 7).rotateX(Math.PI / 2).translate(x as number, y as number, 0), c as string)));
const boards = (): THREE.BufferGeometry => join([0, 1, 2].map((k) => colour(new THREE.BoxGeometry(0.19, 0.03, 1.35).translate((k - 1) * 0.012, k * 0.034, (k - 1) * 0.03), ['#c79a5e', '#d3a86c', '#bd8f54'][k])));
const sack = (): THREE.BufferGeometry => join([colour(new THREE.SphereGeometry(0.17, 7, 5).scale(0.85, 0.75, 1.35), '#b59a6c'), colour(new THREE.ConeGeometry(0.06, 0.1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.25), '#a08657')]);
const basketOf = (inside: string, lumps: number): THREE.BufferGeometry =>
  join([
    colour(new THREE.CylinderGeometry(0.19, 0.15, 0.17, 9, 1, true), '#a97f4a'),
    colour(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 9).translate(0, -0.08, 0), '#8a6638'),
    colour(new THREE.TorusGeometry(0.19, 0.017, 4, 9).rotateX(Math.PI / 2).translate(0, 0.085, 0), '#8a6638'),
    ...Array.from({ length: lumps }, (_, i) => colour(new THREE.IcosahedronGeometry(0.075, 0).translate(Math.cos((i / lumps) * 6.28) * 0.08, 0.06 + (i % 2) * 0.02, Math.sin((i / lumps) * 6.28) * 0.08), inside)),
  ]);
/** Three fish on a line, hanging from the hand. */
const fishLine = (): THREE.BufferGeometry =>
  join([
    colour(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 3).translate(0, -0.08, 0), '#d8d0bc'),
    ...[-0.05, 0, 0.05].flatMap((x, i) => [
      colour(new THREE.SphereGeometry(0.05, 6, 5).scale(0.5, 2.1, 0.9).translate(x, -0.24 - i * 0.015, 0), ['#8fa3a8', '#a3b3b0', '#7f959c'][i]),
      colour(new THREE.ConeGeometry(0.035, 0.06, 4).translate(x, -0.37 - i * 0.015, 0), '#71878e'),
    ]),
  ]);
const letter = (): THREE.BufferGeometry => join([colour(new THREE.BoxGeometry(0.15, 0.1, 0.008), '#f3ead3'), colour(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 8).rotateX(Math.PI / 2).translate(0, 0, 0.006), '#a8322c')]);
const mailbag = (): THREE.BufferGeometry => 
  // Soft canvas, fuller at the bottom, a leather flap, and a strap up to the shoulder.
  join([
    colour(new THREE.SphereGeometry(0.13, 8, 6).scale(0.5, 0.85, 1.05).translate(0, -0.06, 0), '#a08a62'),
    colour(new THREE.BoxGeometry(0.1, 0.09, 0.24).translate(0.008, 0.0, 0), '#7a5230'),
    colour(new THREE.BoxGeometry(0.012, 0.44, 0.035).rotateZ(0.16).translate(-0.02, 0.22, 0), '#5f3f24'),
  ]);
const bowl = (): THREE.BufferGeometry => join([colour(new THREE.CylinderGeometry(0.085, 0.045, 0.06, 9), '#8a6a44'), colour(new THREE.CylinderGeometry(0.074, 0.074, 0.01, 9).translate(0, 0.027, 0), '#b9752f')]);
/** From the handles back to the wheels. */
const CART_AXLE = 0.95;
/** The water cart: a barrel on two wheels; its handles reach forward (+z) to the hands at the origin, ground at y = 0. */
export const waterCart = (): THREE.BufferGeometry =>
  join([
    colour(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 10).rotateX(Math.PI / 2).translate(0, 0.56, -0.95), '#9a7444'),
    ...[-0.2, 0.2].map((z) => colour(new THREE.CylinderGeometry(0.248, 0.248, 0.035, 10).rotateX(Math.PI / 2).translate(0, 0.56, -0.95 + z), '#4a4a4e')),
    ...[-1, 1].flatMap((x) => [
      colour(new THREE.BoxGeometry(0.04, 0.04, 1.35).rotateX(-0.06).translate(x * 0.24, 0.36, -0.62), '#6b4e32'),
      colour(new THREE.CylinderGeometry(0.27, 0.27, 0.05, 12).rotateZ(Math.PI / 2).translate(x * 0.33, 0.27, -0.95), '#5a3f28'),
      colour(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 8).rotateZ(Math.PI / 2).translate(x * 0.34, 0.27, -0.95), '#3a3a3e'),
    ]),
    colour(new THREE.BoxGeometry(0.6, 0.04, 0.04).translate(0, 0.27, -0.95), '#4a3422'),
  ]);

/** A chess board with a game under way, lying at y = 0. */
export const chessBoard = (): THREE.BufferGeometry =>
  join([
    colour(new THREE.BoxGeometry(0.42, 0.03, 0.42), '#5a3f28'),
    ...Array.from({ length: 36 }, (_, i) => colour(new THREE.BoxGeometry(0.062, 0.006, 0.062).translate(((i % 6) - 2.5) * 0.062, 0.017, (Math.floor(i / 6) - 2.5) * 0.062), (i + Math.floor(i / 6)) % 2 ? '#6b4a2b' : '#e6d6b4')),
    ...[[0, 0, 1], [0, 2, 1], [0, 5, 2], [1, 1, 1], [1, 4, 1], [2, 3, 1], [5, 0, 1], [5, 2, 2], [5, 4, 1], [4, 1, 1], [4, 3, 1], [3, 5, 1]].map(([x, z, h]) =>
      colour(new THREE.CylinderGeometry(0.01, 0.022, 0.045 * h, 6).translate((x - 2.5) * 0.062, 0.02 + 0.0225 * h, (z - 2.5) * 0.062), x < 3 ? '#f3ead3' : '#2f2622'),
    ),
  ]);
/** One long log for two: from the front one's shoulder back to the other's. */
const longLog = (): THREE.BufferGeometry => join([colour(new THREE.CylinderGeometry(0.085, 0.1, 2.3, 8).rotateX(Math.PI / 2).translate(0, 0, -0.72), '#7f5a3a'), ...[0.432, -1.872].map((z) => colour(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 8).rotateX(Math.PI / 2).translate(0, 0, z), '#c9a06a'))]);

const brush = (): THREE.BufferGeometry =>
  join([colour(new THREE.CylinderGeometry(0.007, 0.007, 0.26, 5).translate(0, 0.07, 0), '#a9793f'), colour(new THREE.CylinderGeometry(0.011, 0.009, 0.03, 6).translate(0, 0.21, 0), '#c9ccd0'), colour(new THREE.ConeGeometry(0.012, 0.05, 6).translate(0, 0.25, 0), '#2f6fb0')]);

const once = <T,>(f: () => Promise<T>) => {
  let p: Promise<T> | null = null;
  return () => (p ??= f());
};

/** Each held thing (scene units for a person of scale 1 at PERSON_SCALE 1), grip at the origin. */
const HELD: Record<string, HeldSpec> = {
  hammer: { load: once(async () => { const g = await loadProp('prop.maul', 0.3); return g && gripAt(headUp(g), 'handle'); }), hold: 'tool', hand: 'RightHand' },
  axe: { load: once(async () => { const g = await loadProp('prop.axe', 0.5); return g && gripAt(headUp(g), 'handle'); }), hold: 'tool', hand: 'RightHand' },
  rod: { load: once(async () => fishingRod()), hold: 'tool', hand: 'RightHand' },
  broom: { load: once(async () => broom()), hold: 'tool', hand: 'RightHand' },
  shovel: { load: once(async () => shovel()), hold: 'tool', hand: 'RightHand' },
  spoon: { load: once(async () => spoon()), hold: 'hang', hand: 'RightHand' },
  // The painter of the hidden places (hiddenPlacesView.tsx).
  brush: { load: once(async () => brush()), hold: 'tool', hand: 'RightHand' },
  bucket: { load: once(async () => { const g = await loadProp('prop.bucket', 0.24); return g && gripAt(g, 'top'); }), hold: 'hang', hand: 'LeftHand' },
  // A full bucket in each hand (water).
  bucketR: { load: once(async () => { const g = await loadProp('prop.bucket', 0.24); return g && gripAt(g.clone(), 'top'); }), hold: 'hang', hand: 'RightHand' },
  wood: { load: once(async () => firewood()), hold: 'shoulder', hand: 'RightHand' },
  boards: { load: once(async () => boards()), hold: 'shoulder', hand: 'RightHand' },
  log: { load: once(async () => longLog()), hold: 'shoulder', hand: 'RightHand' },
  sack: { load: once(async () => sack()), hold: 'shoulder', hand: 'RightHand' },
  basket: { load: once(async () => basketOf('#c9743a', 5)), hold: 'both', hand: 'RightHand' },
  washing: { load: once(async () => basketOf('#efe9dc', 6)), hold: 'both', hand: 'RightHand' },
  fish: { load: once(async () => fishLine()), hold: 'hang', hand: 'RightHand' },
  letter: { load: once(async () => letter()), hold: 'chest', hand: 'RightHand' },
  mailbag: { load: once(async () => mailbag()), hold: 'hip', hand: 'LeftHand' },
  cart: { load: once(async () => waterCart()), hold: 'pull', hand: 'RightHand' },
  bowl: { load: once(async () => bowl()), hold: 'hang', hand: 'LeftHand' },
  book: { load: once(async () => { const g = await loadProp('prop.book', 0.17); return g && gripAt(g, 'middle'); }), hold: 'chest', hand: 'LeftHand' },
  crate: { load: once(async () => crate()), hold: 'both', hand: 'RightHand' },
  lantern: { load: once(async () => { const g = await loadProp('prop.lantern', 0.2); return g && gripAt(g, 'top'); }), hold: 'hang', hand: 'RightHand' },
  umbrella: { load: once(async () => umbrella()), hold: 'upright', hand: 'LeftHand' },
};

/** What a person holds for their work (null: nothing in hand). */
export function workTool(work: Work): string | null {
  switch (work) {
    case 'hammer':
      return 'hammer';
    case 'chop':
      return 'axe';
    case 'fish':
      return 'rod';
    case 'sweep':
      return 'broom';
    case 'shovel':
      return 'shovel';
    case 'stir':
      return 'spoon';
    case 'feed':
      return 'bucket';
    case 'teach':
      return 'book';
    case 'carry':
      return 'crate';
    case 'fill':
      return 'bucket';
    case 'eat':
      return 'bowl';
    default:
      return null;
  }
}

/** What is in hand for each load (npcWork.ts). */
export const LOAD_PROPS: Record<Load, string[]> = {
  water: ['bucket', 'bucketR'],
  wood: ['wood'],
  basket: ['basket'],
  fish: ['fish'],
  washing: ['washing'],
  crate: ['crate'],
  boards: ['boards'],
  sack: ['sack'],
  mailbag: ['mailbag'],
  letter: ['letter'],
  cart: ['cart'],
  log: ['log'],
  // Drawn as the animal itself (lifeActors.tsx), in the arms.
  hen: [],
};

export interface PropLook {
  heading: number;
  /** The person's scale (spec.scale). */
  scale: number;
  /** The work tool in hand (workTool), if working. */
  tool: string | null;
  /** What they carry (LOAD_PROPS). */
  load?: readonly string[];
  /** The buckets stand on the ground beside them. */
  down?: boolean;
  umbrella: boolean;
  lantern: boolean;
  /** Winter beanie on (the model's own hat is hidden). */
  beanie: boolean;
  /** Bare head while a chinook has the hat: show hair. */
  hair: boolean;
  /** A railway uniform's peaked cap (station master, porter), on a model without its own hat. */
  cap: boolean;
}

const _hand = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _other = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const heldMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, side: THREE.DoubleSide });
const lanternMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, emissive: new THREE.Color('#ffb347'), emissiveIntensity: 0.35 });

/** The meshes one person owns for their props. */
export interface PersonProps {
  held: Map<string, THREE.Mesh>;
  worn: Map<string, THREE.Mesh>;
}
export const newPersonProps = (): PersonProps => ({ held: new Map(), worn: new Map() });

const heldReady = new Map<string, THREE.BufferGeometry | null>();
function heldGeometry(name: string): THREE.BufferGeometry | null {
  if (heldReady.has(name)) return heldReady.get(name) ?? null;
  heldReady.set(name, null);
  void HELD[name]?.load().then((g) => heldReady.set(name, g));
  return null;
}

const wornReady = new Map<string, THREE.BufferGeometry | null>();
type Worn = 'beanie' | 'hair' | 'cap';
const WORN_FROM: Record<Worn, [string, string]> = {
  beanie: ['donor.beanie', 'garment-beanie'],
  hair: ['person.man', 'garment-hair'],
  // The elder's flat cap, same base family, so it sits on every base head.
  cap: ['person.elder', 'garment-cap'],
};
const WORN_COLOUR: Record<Exclude<Worn, 'hair'>, string> = { beanie: '#b8432f', cap: '#1c2438' };
function wornGeometry(name: Worn): THREE.BufferGeometry | null {
  if (wornReady.has(name)) return wornReady.get(name) ?? null;
  wornReady.set(name, null);
  const [key, part] = WORN_FROM[name];
  void loadPart(key, part, 'Head').then((g) => wornReady.set(name, g));
  return null;
}

/**
 * Shows and places one person's props this frame (call after `posePerson`). Held things go into
 * `world` (a group at the scene origin); worn things become children of the Head bone.
 */
export function placeProps(actor: Actor, look: PropLook, props: PersonProps, world: THREE.Object3D): void {
  const size = look.scale * PERSON_SCALE * 0.72;
  const want = new Set<string>();
  if (look.tool) want.add(look.tool);
  for (const name of look.load ?? []) want.add(name);
  if (look.umbrella) want.add('umbrella');
  if (look.lantern) want.add('lantern');
  for (const name of want) {
    const spec = HELD[name];
    const g = heldGeometry(name);
    if (!spec || !g || !boneAt(actor, spec.hand, _hand)) continue;
    let mesh = props.held.get(name);
    if (!mesh) {
      mesh = new THREE.Mesh(g, name === 'lantern' ? lanternMaterial : heldMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = true;
      props.held.set(name, mesh);
      world.add(mesh);
    }
    mesh.visible = true;
    _right.set(1, 0, 0).applyAxisAngle(UP, look.heading);
    if (spec.hold === 'tool') {
      // Along the forearm, then turned forward about the body's side axis: a handle in a fist (a shovel points on down to the snow).
      boneAt(actor, spec.hand === 'RightHand' ? 'RightForeArm' : 'LeftForeArm', _elbow);
      _dir.subVectors(_hand, _elbow).normalize().applyAxisAngle(_right, name === 'rod' ? -1.15 : name === 'shovel' ? -0.15 : -1.45);
      _q.setFromUnitVectors(UP, _dir);
    } else if (spec.hold === 'chest') {
      // A book held open against the chest, tilted up toward the reader.
      _q.setFromAxisAngle(UP, look.heading).multiply(_q2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.9));
    } else if (spec.hold === 'shoulder') {
      // Lying on the right shoulder, long side the way they walk.
      boneAt(actor, 'RightArm', _hand);
      _hand.y += 0.1 * size;
      _hand.addScaledVector(_right, -0.07 * size);
      _q.setFromAxisAngle(UP, look.heading);
    } else if (spec.hold === 'hip') {
      // A bag at the left hip, on its strap.
      boneAt(actor, 'Hips', _hand);
      _hand.addScaledVector(_right, 0.17 * size);
      _q.setFromAxisAngle(UP, look.heading);
    } else if (spec.hold === 'pull') {
      // On the ground behind them: its wheels follow where they walked, so it swings round corners.
      _hand.setFromMatrixPosition(actor.root.matrixWorld);
      const axle = (mesh.userData.axle ??= new THREE.Vector3(Infinity, 0, 0)) as THREE.Vector3;
      const length = CART_AXLE * size;
      if (!(_hand.distanceTo(axle) < length * 2)) axle.set(_hand.x - Math.sin(look.heading) * length, _hand.y, _hand.z - Math.cos(look.heading) * length);
      const turn = Math.atan2(_hand.x - axle.x, _hand.z - axle.z);
      axle.set(_hand.x - Math.sin(turn) * length, _hand.y, _hand.z - Math.cos(turn) * length);
      _q.setFromAxisAngle(UP, turn);
    } else if (spec.hold === 'both') {
      boneAt(actor, 'LeftHand', _other);
      _hand.add(_other).multiplyScalar(0.5);
      _q.setFromAxisAngle(UP, look.heading);
    } else if (look.down && name.startsWith('bucket')) {
      // Set down at their side: the handle is at the top, a bucket's height above the ground.
      const side = spec.hand === 'RightHand' ? -0.3 : 0.3;
      _hand.setFromMatrixPosition(actor.root.matrixWorld).addScaledVector(_right, side * size);
      _hand.y += 0.24 * size;
      _q.setFromAxisAngle(UP, look.heading);
    } else {
      // Hanging straight down, or standing straight up out of the fist.
      _q.setFromAxisAngle(UP, look.heading);
    }
    mesh.matrix.compose(_hand, _q, _s.setScalar(size));
    mesh.matrixWorldNeedsUpdate = true;
  }
  for (const [name, mesh] of props.held) if (!want.has(name)) mesh.visible = false;
  // Worn on the head, in the Head bone's space (placed as its own model wore it).
  const head = actor.bones.get('Head');
  for (const name of ['beanie', 'hair', 'cap'] as const) {
    const on = look[name];
    let mesh = props.worn.get(name);
    if (!on) {
      if (mesh) mesh.visible = false;
      continue;
    }
    const g = wornGeometry(name);
    if (!g || !head) continue;
    if (!mesh) {
      const mat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.95, color: name === 'hair' ? (actor.model.person?.hair ?? '#4a3424') : WORN_COLOUR[name] });
      mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = true;
      props.worn.set(name, mesh);
      head.add(mesh);
    }
    mesh.visible = true;
  }
}

/** Hides every held prop of a person (not shown this frame). */
export function hideProps(props: PersonProps): void {
  for (const m of props.held.values()) m.visible = false;
}

/** Removes a person's props from the scene (the people were rebuilt). */
export function dropProps(props: PersonProps): void {
  for (const m of props.held.values()) m.removeFromParent();
  for (const m of props.worn.values()) m.removeFromParent();
  props.held.clear();
  props.worn.clear();
}
