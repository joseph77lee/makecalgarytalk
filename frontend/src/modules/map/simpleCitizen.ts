/**
 * Simple citizens: low-poly people built entirely in code, in real human proportions, readable from
 * far away by silhouette, colour and action, with a small face (eyes, brows, nose, mouth) that can
 * show an expression up close.
 *
 * Everything a person wears is built on the same body, so clothes always fit: one skinned mesh per
 * person (one draw call), rigid or blended skin weights on a small skeleton whose bone names follow
 * the Polyfork `-base` rigs (Hips, Spine, Spine1, Neck, Head, LeftArm…). The rest pose is the
 * skeleton with no rotations (standing, arms down, facing +Z, the person's left is +X), so a pose is
 * just a set of bone rotations. Built in metres; `buildSimpleCitizen` scales the result to `height`.
 */
import * as THREE from 'three';

export type CitizenBody = 'man' | 'woman' | 'elder_man' | 'elder_woman' | 'boy' | 'girl';
export type CitizenAction = 'idle' | 'walk' | 'run' | 'sit' | 'wave' | 'lookUp';
export type CitizenExpression = 'neutral' | 'happy' | 'sad' | 'surprised' | 'angry';
export type HairStyle = 'short' | 'sidePart' | 'bun' | 'long' | 'braids' | 'balding';
export type HatKind = 'bowler' | 'campaign' | 'flatCap' | 'bonnet' | 'straw' | 'toque';
export type PropKind = 'spade' | 'hammer' | 'cane' | 'basket';

export interface CitizenOutfit {
  /** Shirt, blouse or tunic: torso and sleeves. */
  top: string;
  sleeves: 'long' | 'rolled';
  /** A waistcoat over the top (V-neck, buttoned). */
  vest?: string;
  /** A coat over everything: sleeves and torso in this colour, tails to the hip or the knee. */
  coat?: { color: string; length: 'hip' | 'knee' };
  /** Trousers (to the ankle), knickers (to the knee, stockings below) or a skirt (to the ankle). */
  bottom: { kind: 'trousers' | 'knickers' | 'skirt'; color: string; stripe?: string };
  /** Stockings shown below knickers or a skirt. */
  legs?: string;
  apron?: string;
  suspenders?: string;
  /** A collar or neckerchief band at the neck. */
  collar?: string;
  belt?: string;
  shoes: { kind: 'boots' | 'shoes'; color: string };
  hat?: { kind: HatKind; color: string; band?: string };
  prop?: PropKind;
}

export interface CitizenSpec {
  id: string;
  label: string;
  body: CitizenBody;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  beard?: 'full' | 'moustache';
  outfit: CitizenOutfit;
}

/** Bone names, in skeleton order. */
export const CITIZEN_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Neck',
  'Head',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const;
export type CitizenBone = (typeof CITIZEN_BONES)[number];
const B = Object.fromEntries(CITIZEN_BONES.map((n, i) => [n, i])) as Record<CitizenBone, number>;

/** Order of the face morph targets. */
export const CITIZEN_MORPHS = ['happy', 'sad', 'surprised', 'angry', 'blink'] as const;

/** Body measurements in metres (real proportions: an adult man is about 7.5 heads tall). */
export interface BodyDims {
  height: number;
  head: number; // head height (chin to crown)
  headW: number;
  headD: number;
  neck: number;
  shoulderX: number; // shoulder joint from the centre line
  chestW: number; // half-widths and half-depths of the torso
  chestD: number;
  waistW: number;
  waistD: number;
  hipW: number;
  hipD: number;
  hipJointX: number;
  torso: number; // hip joint to neck base
  upperArm: number;
  foreArm: number;
  hand: number;
  armR: number; // upper arm radius
  thigh: number;
  shin: number;
  thighR: number;
  ankle: number; // ankle height above the ground
  footL: number;
  /** Forward lean of the upper back (radians): elders stoop. */
  stoop: number;
}

export function bodyDims(body: CitizenBody): BodyDims {
  const man: BodyDims = {
    height: 1.75,
    head: 0.23,
    headW: 0.078,
    headD: 0.098,
    neck: 0.055,
    shoulderX: 0.19,
    chestW: 0.17,
    chestD: 0.11,
    waistW: 0.14,
    waistD: 0.095,
    hipW: 0.165,
    hipD: 0.1,
    hipJointX: 0.09,
    torso: 0.52,
    upperArm: 0.3,
    foreArm: 0.26,
    hand: 0.17,
    armR: 0.045,
    thigh: 0.44,
    shin: 0.4,
    thighR: 0.072,
    ankle: 0.08,
    footL: 0.26,
    stoop: 0,
  };
  const scale = (d: BodyDims, s: number, extra: Partial<BodyDims> = {}): BodyDims => {
    const out = { ...d };
    for (const k of Object.keys(out) as (keyof BodyDims)[]) if (k !== 'stoop') out[k] = d[k] * s;
    return { ...out, ...extra };
  };
  switch (body) {
    case 'man':
      return man;
    case 'woman':
      return scale(man, 0.93, {
        shoulderX: 0.165,
        chestW: 0.145,
        chestD: 0.1,
        waistW: 0.115,
        waistD: 0.085,
        hipW: 0.165,
        hipD: 0.105,
        armR: 0.037,
        thighR: 0.068,
        headW: 0.074,
        headD: 0.094,
      });
    case 'elder_man':
      return { ...scale(man, 0.97, { waistW: 0.155, waistD: 0.11, chestD: 0.115 }), stoop: 0.22 };
    case 'elder_woman':
      return {
        ...scale(man, 0.9, {
          shoulderX: 0.16,
          chestW: 0.145,
          chestD: 0.105,
          waistW: 0.13,
          waistD: 0.1,
          hipW: 0.165,
          hipD: 0.11,
          armR: 0.037,
          headW: 0.072,
          headD: 0.092,
        }),
        stoop: 0.2,
      };
    case 'boy':
    case 'girl': {
      // About nine years old: 1.32 m, six heads tall (the head is relatively bigger).
      const k = 1.32 / 1.75;
      const child = scale(man, k, {
        head: 0.22,
        headW: 0.074,
        headD: 0.092,
        neck: 0.04,
        torso: 0.4,
        thigh: 0.33,
        shin: 0.29,
        upperArm: 0.21,
        foreArm: 0.18,
        hand: 0.12,
        ankle: 0.06,
        footL: 0.19,
        shoulderX: 0.13,
        chestW: 0.12,
        chestD: 0.085,
        waistW: 0.11,
        waistD: 0.08,
        hipW: 0.12,
        hipD: 0.082,
        hipJointX: 0.065,
        armR: 0.032,
        thighR: 0.052,
      });
      return { ...child, height: child.ankle + child.shin + child.thigh + child.torso + child.neck + child.head };
    }
  }
}

/** Where each bone sits in the rest pose (metres, the feet on y = 0). */
export function restJoints(d: BodyDims): Record<CitizenBone, THREE.Vector3> {
  const hipY = d.ankle + d.shin + d.thigh;
  const neckY = hipY + d.torso;
  const shoulderY = neckY - 0.045 * (d.torso / 0.52);
  const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
  return {
    Hips: v(0, hipY),
    Spine: v(0, hipY + d.torso * 0.3),
    Spine1: v(0, hipY + d.torso * 0.62),
    Neck: v(0, neckY),
    Head: v(0, neckY + d.neck),
    LeftArm: v(d.shoulderX, shoulderY),
    LeftForeArm: v(d.shoulderX, shoulderY - d.upperArm),
    LeftHand: v(d.shoulderX, shoulderY - d.upperArm - d.foreArm),
    RightArm: v(-d.shoulderX, shoulderY),
    RightForeArm: v(-d.shoulderX, shoulderY - d.upperArm),
    RightHand: v(-d.shoulderX, shoulderY - d.upperArm - d.foreArm),
    LeftUpLeg: v(d.hipJointX, hipY),
    LeftLeg: v(d.hipJointX, hipY - d.thigh),
    LeftFoot: v(d.hipJointX, d.ankle),
    RightUpLeg: v(-d.hipJointX, hipY),
    RightLeg: v(-d.hipJointX, hipY - d.thigh),
    RightFoot: v(-d.hipJointX, d.ankle),
  };
}

const PARENT: Record<CitizenBone, CitizenBone | null> = {
  Hips: null,
  Spine: 'Hips',
  Spine1: 'Spine',
  Neck: 'Spine1',
  Head: 'Neck',
  LeftArm: 'Spine1',
  LeftForeArm: 'LeftArm',
  LeftHand: 'LeftForeArm',
  RightArm: 'Spine1',
  RightForeArm: 'RightArm',
  RightHand: 'RightForeArm',
  LeftUpLeg: 'Hips',
  LeftLeg: 'LeftUpLeg',
  LeftFoot: 'LeftLeg',
  RightUpLeg: 'Hips',
  RightLeg: 'RightUpLeg',
  RightFoot: 'RightLeg',
};

// ---------------------------------------------------------------------------------------------
// Mesh building: everything is appended to one list of triangles with colour and skin weights.
// ---------------------------------------------------------------------------------------------

type Weights = [number, number, number, number]; // bone a, weight a, bone b, weight b
type FaceTag = 'eyeL' | 'eyeR' | 'browL' | 'browR' | 'mouthL' | 'mouthC' | 'mouthR' | 'lidL' | 'lidR';

class MeshBuilder {
  pos: number[] = [];
  col: number[] = [];
  skin: number[] = [];
  wts: number[] = [];
  tag: (FaceTag | null)[] = [];
  /** Centre of each tagged feature (for the morphs). */
  centres = new Map<FaceTag, THREE.Vector3>();

  vertex(p: THREE.Vector3, c: THREE.Color, w: Weights, tag: FaceTag | null = null) {
    this.pos.push(p.x, p.y, p.z);
    this.col.push(c.r, c.g, c.b);
    this.skin.push(w[0], w[2], 0, 0);
    this.wts.push(w[1], w[3], 0, 0);
    this.tag.push(tag);
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, wa: Weights, wb = wa, wc = wa, tag: FaceTag | null = null) {
    this.vertex(a, color, wa, tag);
    this.vertex(b, color, wb, tag);
    this.vertex(c, color, wc, tag);
  }

  /** An axis-aligned box (12 triangles), all on one bone. */
  box(centre: THREE.Vector3, size: THREE.Vector3, color: string, bone: number, tag: FaceTag | null = null, rotZ = 0) {
    const c = new THREE.Color(color);
    const h = size.clone().multiplyScalar(0.5);
    const corners = [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ].map(([x, y, z]) => {
      const p = new THREE.Vector3(x * h.x, y * h.y, z * h.z);
      if (rotZ) p.applyAxisAngle(new THREE.Vector3(0, 0, 1), rotZ);
      return p.add(centre);
    });
    const faces = [
      [4, 5, 6, 7],
      [1, 0, 3, 2],
      [5, 1, 2, 6],
      [0, 4, 7, 3],
      [7, 6, 2, 3],
      [0, 1, 5, 4],
    ];
    const w: Weights = [bone, 1, 0, 0];
    for (const [a, b2, c2, d] of faces) {
      this.tri(corners[a], corners[b2], corners[c2], c, w, w, w, tag);
      this.tri(corners[a], corners[c2], corners[d], c, w, w, w, tag);
    }
    if (tag) this.centres.set(tag, centre.clone());
  }

  /**
   * A loft: rings stacked along Y, joined side by side (outward-facing). Each ring has its own
   * weights; each band (between two rings) its own colour. `skip` leaves out single faces (a V-neck).
   */
  loft(
    rings: { y: number; rx: number; rz: number; x?: number; z?: number; w: Weights | ((angle: number) => Weights) }[],
    sides: number,
    bandColors: (string | null)[],
    opts: { capTop?: string; capBottom?: string; skip?: (band: number, side: number) => boolean; phase?: number } = {},
  ) {
    const phase = opts.phase ?? Math.PI / sides;
    const pt = (r: (typeof rings)[number], k: number) => {
      const a = (k / sides) * Math.PI * 2 + phase;
      return new THREE.Vector3((r.x ?? 0) + Math.sin(a) * r.rx, r.y, (r.z ?? 0) + Math.cos(a) * r.rz);
    };
    const wOf = (r: (typeof rings)[number], k: number): Weights => {
      const a = (k / sides) * Math.PI * 2 + phase;
      return typeof r.w === 'function' ? r.w(a) : r.w;
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      const color = bandColors[Math.min(i, bandColors.length - 1)];
      if (!color) continue;
      const c = new THREE.Color(color);
      const lo = rings[i];
      const hi = rings[i + 1];
      for (let k = 0; k < sides; k++) {
        if (opts.skip?.(i, k)) continue;
        const a0 = pt(lo, k);
        const a1 = pt(lo, k + 1);
        const b0 = pt(hi, k);
        const b1 = pt(hi, k + 1);
        this.tri(a0, a1, b1, c, wOf(lo, k), wOf(lo, k + 1), wOf(hi, k + 1));
        this.tri(a0, b1, b0, c, wOf(lo, k), wOf(hi, k + 1), wOf(hi, k));
      }
    }
    const cap = (r: (typeof rings)[number], color: string, top: boolean) => {
      const c = new THREE.Color(color);
      const centre = new THREE.Vector3(r.x ?? 0, r.y, r.z ?? 0);
      const wc = wOf(r, 0);
      for (let k = 0; k < sides; k++) {
        const p0 = pt(r, k);
        const p1 = pt(r, k + 1);
        if (top) this.tri(centre, p0, p1, c, wc, wOf(r, k), wOf(r, k + 1));
        else this.tri(centre, p1, p0, c, wc, wOf(r, k + 1), wOf(r, k));
      }
    };
    if (opts.capTop) cap(rings[rings.length - 1], opts.capTop, true);
    if (opts.capBottom) cap(rings[0], opts.capBottom, false);
  }

  /** A pyramid-ish wedge (nose). */
  wedge(base: THREE.Vector3, w: number, h: number, out: number, color: string, bone: number) {
    const c = new THREE.Color(color);
    const wt: Weights = [bone, 1, 0, 0];
    const top = base.clone().add(new THREE.Vector3(0, h * 0.5, 0));
    const l = base.clone().add(new THREE.Vector3(-w / 2, -h * 0.5, 0));
    const r = base.clone().add(new THREE.Vector3(w / 2, -h * 0.5, 0));
    const tip = base.clone().add(new THREE.Vector3(0, -h * 0.35, out));
    this.tri(top, l, tip, c, wt);
    this.tri(top, tip, r, c, wt);
    this.tri(l, r, tip, c, wt);
  }
}

const blend = (a: number, b: number, t: number): Weights => [a, 1 - t, b, t];
const rigid = (a: number): Weights => [a, 1, 0, 0];

function shade(hex: string, f: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

/** Builds the body, clothes, hair and face of one citizen into the builder. */
function buildBody(m: MeshBuilder, spec: CitizenSpec, d: BodyDims, J: Record<CitizenBone, THREE.Vector3>) {
  const o = spec.outfit;
  const skin = spec.skin;
  const female = spec.body === 'woman' || spec.body === 'elder_woman' || spec.body === 'girl';
  const sleeveColor = o.coat?.color ?? o.top;
  const skirt = o.bottom.kind === 'skirt';
  const hipY = J.Hips.y;

  // --- Legs (thigh to ankle), trousers / knickers + stockings, then the shoe ---
  for (const side of [1, -1] as const) {
    const up = side > 0 ? B.LeftUpLeg : B.RightUpLeg;
    const lo = side > 0 ? B.LeftLeg : B.RightLeg;
    const ft = side > 0 ? B.LeftFoot : B.RightFoot;
    const x = side * d.hipJointX;
    const kneeY = J.LeftLeg.y;
    const r = d.thighR;
    const legColor = o.legs ?? skin;
    const below = o.bottom.kind === 'trousers' ? o.bottom.color : legColor;
    const above = skirt ? legColor : o.bottom.color;
    const bootTop = o.shoes.kind === 'boots' ? d.ankle + d.shin * 0.45 : d.ankle + 0.01;
    const rings = [
      { y: hipY + 0.02, rx: r * 1.08, rz: r * 1.05, x, w: blend(B.Hips, up, 0.7) },
      { y: hipY - d.thigh * 0.5, rx: r * 0.95, rz: r * 0.95, x, w: rigid(up) },
      { y: kneeY, rx: r * 0.68, rz: r * 0.7, x, w: blend(up, lo, 0.5) },
      { y: kneeY - d.shin * 0.3, rx: r * 0.72, rz: r * 0.78, x, w: rigid(lo) },
      { y: bootTop, rx: r * 0.55, rz: r * 0.58, x, w: rigid(lo) },
      { y: d.ankle + 0.005, rx: r * 0.42, rz: r * 0.45, x, w: blend(lo, ft, 0.5) },
    ];
    const kneeColor = o.bottom.kind === 'knickers' ? o.bottom.color : below;
    const bandColors = [above, above, kneeColor, o.shoes.kind === 'boots' ? below : below, o.shoes.kind === 'boots' ? o.shoes.color : below];
    if (o.bottom.kind === 'knickers') bandColors[2] = legColor;
    if (o.shoes.kind === 'boots') bandColors[4] = o.shoes.color;
    m.loft(rings, 6, bandColors);
    if (o.shoes.kind === 'boots') {
      // The boot shaft is a little wider than the leg.
      m.loft(
        [
          { y: d.ankle - 0.005, rx: r * 0.5, rz: r * 0.55, x, w: rigid(lo) },
          { y: bootTop + 0.005, rx: r * 0.66, rz: r * 0.68, x, w: rigid(lo) },
        ],
        6,
        [o.shoes.color],
        { capTop: shade(o.shoes.color, 0.7) },
      );
    }
    // Foot: a wedge from heel to toe.
    const fy = d.ankle;
    const shoe = new THREE.Color(o.shoes.color);
    const sole = new THREE.Color(shade(o.shoes.color, 0.5));
    const fw = d.thighR * 0.62;
    const heel = -d.footL * 0.25;
    const toe = d.footL * 0.75;
    const P = (px: number, py: number, pz: number) => new THREE.Vector3(x + px, py, pz);
    const top = [P(-fw * 0.8, fy + 0.012, heel), P(fw * 0.8, fy + 0.012, heel), P(fw, fy * 0.6, toe * 0.75), P(-fw, fy * 0.6, toe * 0.75)];
    const bot = [P(-fw, 0, heel), P(fw, 0, heel), P(fw, 0, toe), P(-fw, 0, toe)];
    const toeTip = [P(-fw * 0.8, fy * 0.45, toe), P(fw * 0.8, fy * 0.45, toe)];
    const w = rigid(ft);
    const q = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, dd: THREE.Vector3, color: THREE.Color) => {
      m.tri(a, b, c, color, w);
      m.tri(a, c, dd, color, w);
    };
    q(top[0], top[3], top[2], top[1], shoe); // top
    q(top[3], toeTip[0], toeTip[1], top[2], shoe); // toe slope
    q(toeTip[0], bot[3], bot[2], toeTip[1], shoe); // toe front
    q(bot[0], bot[1], bot[2], bot[3], sole); // sole
    q(top[0], top[1], bot[1], bot[0], shoe); // heel
    q(top[1], top[2], bot[2], bot[1], shoe); // outer side
    q(top[2], toeTip[1], bot[2], bot[2], shoe);
    q(top[0], bot[0], bot[3], top[3], shoe); // inner side
    q(top[3], bot[3], toeTip[0], toeTip[0], shoe);
    // Trouser stripe down the outer seam (the NWMP's yellow stripe).
    if (o.bottom.stripe && o.bottom.kind === 'trousers') {
      m.box(new THREE.Vector3(x + side * r * 0.98, hipY - d.thigh * 0.5, 0), new THREE.Vector3(0.006, d.thigh * 0.95, 0.012), o.bottom.stripe, up);
      m.box(new THREE.Vector3(x + side * r * 0.66, kneeY - (kneeY - bootTop) / 2, 0), new THREE.Vector3(0.006, kneeY - bootTop, 0.012), o.bottom.stripe, lo);
    }
  }

  // --- Torso: crotch, hips, waist, chest, shoulders, neck base ---
  const t = d.torso;
  const neckY = J.Neck.y;
  const torsoBottomColor = skirt ? o.top : o.bottom.color;
  const shoulderY = J.LeftArm.y;
  const torsoRings = [
    { y: hipY - 0.05, rx: d.hipW * 0.55, rz: d.hipD * 0.7, w: rigid(B.Hips) },
    { y: hipY + 0.02, rx: d.hipW, rz: d.hipD, w: rigid(B.Hips) },
    { y: hipY + t * 0.3, rx: d.waistW, rz: d.waistD, w: blend(B.Hips, B.Spine, 0.6) },
    { y: hipY + t * 0.55, rx: d.chestW * (female ? 0.95 : 0.97), rz: d.chestD * (female ? 1.12 : 1), z: female ? 0.006 : 0, w: blend(B.Spine, B.Spine1, 0.6) },
    { y: shoulderY - 0.02, rx: d.chestW * 1.02, rz: d.chestD * 0.92, w: rigid(B.Spine1) },
    { y: shoulderY + 0.03, rx: d.shoulderX * 0.82, rz: d.chestD * 0.72, w: rigid(B.Spine1) },
    { y: neckY + 0.008, rx: d.headW * 0.68, rz: d.headW * 0.72, w: blend(B.Spine1, B.Neck, 0.5) },
  ];
  // Trousers come up to the waist; the top covers the rest.
  m.loft(torsoRings, 8, [torsoBottomColor, torsoBottomColor, o.top, o.top, o.top, o.collar ?? o.top]);
  if (o.belt && !skirt) m.loft([torsoRings[2], { ...torsoRings[2], y: torsoRings[2].y + 0.025 }].map((r) => ({ ...r, rx: r.rx * 1.03, rz: r.rz * 1.03 })), 8, [o.belt]);

  // Waistcoat: a shell over waist to shoulders, open in a V at the front.
  const shell = (s: number) => (r: (typeof torsoRings)[number]) => ({ ...r, rx: r.rx * s, rz: r.rz * s });
  if (o.vest && !o.coat) {
    const vestRings = [{ ...torsoRings[2], y: torsoRings[2].y - 0.03 }, torsoRings[3], torsoRings[4], torsoRings[5]].map(shell(1.05));
    // With the default phase, face 7 of 8 is the one centred on the front (+Z).
    m.loft(vestRings, 8, [o.vest, o.vest, o.vest], { skip: (band, side) => band >= 1 && side === 7 });
    for (let k = 0; k < 4; k++) {
      const y = torsoRings[2].y - 0.01 + k * ((torsoRings[3].y - torsoRings[2].y) / 3.2);
      const z = (torsoRings[2].rz + (torsoRings[3].rz - torsoRings[2].rz) * (k / 3.2)) * 1.06 + 0.004;
      m.box(new THREE.Vector3(0, y, z), new THREE.Vector3(0.012, 0.012, 0.006), shade(o.vest, 0.45), B.Spine);
    }
  }
  // Suspenders: two straps front and back over the shoulders.
  if (o.suspenders) {
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const x = sx * d.chestW * 0.45;
        m.box(new THREE.Vector3(x, (hipY + shoulderY) / 2 + 0.02, sz * d.chestD * 1.03), new THREE.Vector3(0.018, shoulderY - hipY - 0.02, 0.006), o.suspenders, B.Spine1);
      }
    }
  }
  // Coat: a shell over the torso, with tails to the hip or the knee.
  if (o.coat) {
    const cr = [torsoRings[1], torsoRings[2], torsoRings[3], torsoRings[4], torsoRings[5]].map(shell(1.07));
    m.loft(cr, 8, [o.coat.color, o.coat.color, o.coat.color, o.coat.color], { skip: (band, side) => band >= 2 && side === 7 });
    const tailY = o.coat.length === 'knee' ? J.LeftLeg.y + 0.02 : hipY - 0.12;
    m.loft(
      [
        { y: tailY, rx: d.hipW * 1.25, rz: d.hipD * 1.35, w: (a: number) => skirtWeights(a, 0.6) },
        { y: hipY + 0.02, rx: d.hipW * 1.08, rz: d.hipD * 1.1, w: rigid(B.Hips) },
      ],
      8,
      [o.coat.color],
      { skip: (_b, side) => side === 7 },
    );
    // Lapels: the shirt shows in the V; two darker strips frame it.
    for (const sx of [1, -1])
      m.box(new THREE.Vector3(sx * 0.035, torsoRings[4].y - 0.03, torsoRings[4].rz * 1.1), new THREE.Vector3(0.03, 0.09, 0.006), shade(o.coat.color, 0.75), B.Spine1, null, sx * 0.35);
  }
  // Skirt: a cone from the waist to the ankle that follows each leg a little as it swings.
  if (skirt) {
    const hem = d.ankle + 0.04;
    m.loft(
      [
        { y: hem, rx: d.hipW * 1.55, rz: d.hipD * 1.9, w: (a: number) => skirtWeights(a, 0.55) },
        { y: (hem + hipY) / 2, rx: d.hipW * 1.3, rz: d.hipD * 1.5, w: (a: number) => skirtWeights(a, 0.3) },
        { y: hipY + 0.02, rx: d.hipW * 1.06, rz: d.hipD * 1.08, w: rigid(B.Hips) },
        { y: torsoRings[2].y, rx: d.waistW * 1.04, rz: d.waistD * 1.05, w: blend(B.Hips, B.Spine, 0.6) },
      ],
      10,
      [o.bottom.color, o.bottom.color, o.bottom.color],
      { capBottom: shade(o.bottom.color, 0.5) },
    );
  }
  // Apron: a panel at the front from the waist to the knee (or the shin over a skirt).
  if (o.apron) {
    const top = torsoRings[2].y;
    const bottom = skirt ? d.ankle + d.shin * 0.45 : J.LeftLeg.y - 0.02;
    const zTop = (skirt ? d.waistD * 1.05 : d.waistD) + 0.01;
    const zBot = skirt ? d.hipD * 1.9 * 0.95 + 0.006 : d.hipD * 1.2;
    const wTop = d.waistW * 0.9;
    const wBot = skirt ? d.hipW * 1.15 : d.hipW * 0.95;
    const c = new THREE.Color(o.apron);
    const yMid = hipY;
    const zMid = (skirt ? d.hipD * 1.1 : d.hipD) + 0.012;
    const pts = [
      new THREE.Vector3(-wTop, top, zTop),
      new THREE.Vector3(wTop, top, zTop),
      new THREE.Vector3(wBot, yMid, zMid),
      new THREE.Vector3(-wBot, yMid, zMid),
      new THREE.Vector3(wBot, bottom, zBot),
      new THREE.Vector3(-wBot, bottom, zBot),
    ];
    const wHip = rigid(B.Hips);
    const wL = (a: number) => skirtWeights(a, 0.45);
    m.tri(pts[0], pts[3], pts[2], c, rigid(B.Spine), wHip, wHip);
    m.tri(pts[0], pts[2], pts[1], c, rigid(B.Spine), wHip, rigid(B.Spine));
    m.tri(pts[3], pts[5], pts[4], c, wHip, wL(-0.3), wL(0.3));
    m.tri(pts[3], pts[4], pts[2], c, wHip, wL(0.3), wHip);
    // Waist ties.
    m.loft([torsoRings[2], { ...torsoRings[2], y: torsoRings[2].y + 0.018 }].map(shell(skirt ? 1.08 : 1.04)), 8, [o.apron]);
  }

  // --- Arms: shoulder to wrist, sleeves long or rolled, then the hand ---
  for (const side of [1, -1] as const) {
    const ua = side > 0 ? B.LeftArm : B.RightArm;
    const fa = side > 0 ? B.LeftForeArm : B.RightForeArm;
    const hd = side > 0 ? B.LeftHand : B.RightHand;
    const x = side * d.shoulderX;
    const sy = J.LeftArm.y;
    const ey = J.LeftForeArm.y;
    const wy = J.LeftHand.y;
    const r = d.armR * (o.coat ? 1.12 : 1);
    const rolled = o.sleeves === 'rolled' && !o.coat;
    const cuffY = ey - d.foreArm * 0.3;
    const rings = [
      { y: sy + 0.04, rx: r * 0.9, rz: r * 1.1, x: x - side * 0.01, w: blend(B.Spine1, ua, 0.5) },
      { y: sy - 0.02, rx: r * 1.15, rz: r * 1.15, x, w: rigid(ua) },
      { y: sy - d.upperArm * 0.5, rx: r, rz: r, x, w: rigid(ua) },
      { y: ey, rx: r * 0.82, rz: r * 0.85, x, w: blend(ua, fa, 0.5) },
      { y: cuffY, rx: r * (rolled ? 0.95 : 0.8), rz: r * (rolled ? 0.95 : 0.82), x, w: rigid(fa) },
      { y: cuffY - 0.005, rx: r * 0.7, rz: r * 0.72, x, w: rigid(fa) },
      { y: wy + 0.01, rx: r * 0.55, rz: r * 0.58, x, w: blend(fa, hd, 0.3) },
    ];
    m.loft(rings, 6, [sleeveColor, sleeveColor, sleeveColor, sleeveColor, rolled ? skin : sleeveColor, rolled ? skin : sleeveColor]);
    // Hand: a flat mitten with a thumb.
    const hx = x;
    m.box(new THREE.Vector3(hx, wy - d.hand * 0.42, 0.005), new THREE.Vector3(r * 0.85, d.hand * 0.8, r * 1.15), skin, hd);
    m.box(new THREE.Vector3(hx - side * r * 0.35, wy - d.hand * 0.25, r * 0.55), new THREE.Vector3(r * 0.35, d.hand * 0.4, r * 0.4), shade(skin, 0.95), hd);
  }

  // --- Neck and head ---
  const nr = d.headW * 0.5;
  m.loft(
    [
      { y: neckY - 0.01, rx: nr, rz: nr * 1.05, w: rigid(B.Neck) },
      { y: J.Head.y + 0.02, rx: nr * 0.95, rz: nr, w: blend(B.Neck, B.Head, 0.7) },
    ],
    6,
    [o.collar && !female ? o.collar : skin],
  );
  buildHead(m, spec, d, J);
}

/** Skirt and coat-tail weights: mostly the hips, partly the leg on that side (front and back sway with it). */
function skirtWeights(angle: number, legShare: number): Weights {
  const side = Math.sin(angle);
  const leg = side >= 0 ? B.LeftUpLeg : B.RightUpLeg;
  const share = legShare * Math.min(1, Math.abs(Math.cos(angle)) + 0.3);
  return [B.Hips, 1 - share, leg, share];
}

function buildHead(m: MeshBuilder, spec: CitizenSpec, d: BodyDims, J: Record<CitizenBone, THREE.Vector3>) {
  const hb = B.Head;
  const y0 = J.Head.y; // base of the skull (jaw)
  const h = d.head;
  const w = d.headW;
  const dp = d.headD;
  const skin = spec.skin;
  const female = spec.body === 'woman' || spec.body === 'elder_woman' || spec.body === 'girl';
  const elder = spec.body === 'elder_man' || spec.body === 'elder_woman';
  // Head shape: chin, jaw, cheek, brow, crown (z offset brings the face forward of the neck).
  const ring = (f: number, rx: number, rz: number, z = 0.01) => ({ y: y0 + h * f, rx: w * rx, rz: dp * rz, z, w: rigid(hb) });
  const headRings = [
    ring(0, 0.45, 0.45, 0.03),
    ring(0.12, 0.72, 0.72, 0.022),
    ring(0.35, 0.95, 0.95, 0.012),
    ring(0.6, 1.0, 1.0, 0.008),
    ring(0.8, 0.92, 0.95, 0.004),
    ring(0.95, 0.55, 0.6, 0),
  ];
  m.loft(headRings, 8, [skin, skin, skin, skin, skin], { capTop: skin, capBottom: skin, phase: 0 });
  // Ears.
  for (const sx of [1, -1]) m.box(new THREE.Vector3(sx * w * 0.98, y0 + h * 0.5, 0.004), new THREE.Vector3(0.012, h * 0.2, 0.03), shade(skin, 0.9), hb);

  // Face: front surface z at a given height.
  const faceZ = (f: number) => {
    const i = headRings.findIndex((r) => r.y >= y0 + h * f);
    const a = headRings[Math.max(0, i - 1)];
    const b = headRings[Math.max(0, i)];
    const t = b.y === a.y ? 0 : (y0 + h * f - a.y) / (b.y - a.y);
    return (a.z + a.rz) * (1 - t) + (b.z + b.rz) * t;
  };
  const eyeY = y0 + h * 0.52;
  const eyeX = w * 0.38;
  const ez = faceZ(0.52) - 0.004;
  for (const [sx, eye, lid, brow] of [
    [1, 'eyeL', 'lidL', 'browL'],
    [-1, 'eyeR', 'lidR', 'browR'],
  ] as const) {
    m.box(new THREE.Vector3(sx * eyeX, eyeY, ez), new THREE.Vector3(0.026, 0.014, 0.008), '#f2ede6', hb, lid);
    m.box(new THREE.Vector3(sx * eyeX, eyeY, ez + 0.004), new THREE.Vector3(0.011, 0.013, 0.006), '#2a1d16', hb, eye);
    const browColor = elder ? '#b9b4ad' : shade(spec.hair, 0.9);
    m.box(new THREE.Vector3(sx * eyeX, eyeY + h * 0.095, faceZ(0.62) + 0.001), new THREE.Vector3(0.034, female ? 0.008 : 0.011, 0.008), browColor, hb, brow, sx * (female ? -0.08 : -0.04));
  }
  m.wedge(new THREE.Vector3(0, y0 + h * 0.4, faceZ(0.4) - 0.006), 0.024, h * 0.17, 0.02, shade(skin, 0.93), hb);
  const mouthY = y0 + h * 0.24;
  const mz = faceZ(0.24) - 0.002;
  const lip = female ? '#b25d58' : shade(skin, 0.68);
  m.box(new THREE.Vector3(0, mouthY, mz), new THREE.Vector3(0.026, 0.008, 0.008), lip, hb, 'mouthC');
  for (const [sx, tag] of [
    [1, 'mouthL'],
    [-1, 'mouthR'],
  ] as const)
    m.box(new THREE.Vector3(sx * 0.017, mouthY, mz - 0.001), new THREE.Vector3(0.014, 0.0075, 0.008), lip, hb, tag);

  // Beard and moustache.
  if (spec.beard) {
    const bc = elder ? '#c9c4bd' : spec.hair;
    m.box(new THREE.Vector3(0, mouthY + 0.014, mz + 0.003), new THREE.Vector3(0.05, 0.012, 0.01), bc, hb);
    if (spec.beard === 'full')
      m.loft(
        [
          { y: y0 - 0.012, rx: w * 0.42, rz: dp * 0.42, z: 0.04, w: rigid(hb) },
          { y: y0 + h * 0.18, rx: w * 0.82, rz: dp * 0.82, z: 0.026, w: rigid(hb) },
          { y: y0 + h * 0.42, rx: w * 1.02, rz: dp * 1.0, z: 0.012, w: rigid(hb) },
        ],
        8,
        [bc, bc],
        { capBottom: bc, phase: 0, skip: (band, side) => side >= 2 && side <= 5 || (band === 1 && (side === 0 || side === 7)) },
      );
  }
  buildHair(m, spec, d, J, faceZ);
  if (spec.outfit.hat) buildHat(m, spec.outfit.hat, d, J);
}

function buildHair(m: MeshBuilder, spec: CitizenSpec, d: BodyDims, J: Record<CitizenBone, THREE.Vector3>, faceZ: (f: number) => number) {
  const hb = B.Head;
  const y0 = J.Head.y;
  const h = d.head;
  const w = d.headW;
  const dp = d.headD;
  const elder = spec.body === 'elder_man' || spec.body === 'elder_woman';
  const c = elder ? '#c9c4bd' : spec.hair;
  const s = 1.07;
  const hatOn = !!spec.outfit.hat && spec.outfit.hat.kind !== 'bonnet';
  // A cap of hair over the crown and the back; leaves the face free (front sides skipped low down).
  // With phase 0, faces 0 and 7 are the front (the forehead), 1 and 6 the temples.
  const cap = (lowBack: number) =>
    m.loft(
      [
        { y: y0 + h * lowBack, rx: w * 0.96 * s, rz: dp * 0.92 * s, z: 0.004, w: rigid(hb) },
        { y: y0 + h * 0.6, rx: w * 1.02 * s, rz: dp * 1.0 * s, z: 0.006, w: rigid(hb) },
        { y: y0 + h * 0.79, rx: w * 0.98 * s, rz: dp * 0.99 * s, z: 0.006, w: rigid(hb) },
        { y: y0 + h * 0.93, rx: w * 0.8 * s, rz: dp * 0.85 * s, z: 0.003, w: rigid(hb) },
        { y: y0 + h * 1.04, rx: w * 0.45 * s, rz: dp * 0.5 * s, z: 0, w: rigid(hb) },
      ],
      8,
      [c, c, c, c],
      {
        capTop: c,
        phase: 0,
        skip: (band, side) =>
          (band === 0 && (side === 0 || side === 7 || side === 1 || side === 6)) || (band === 1 && (side === 0 || side === 7)),
      },
    );
  switch (spec.hairStyle) {
    case 'balding':
      // A fringe round the back only.
      m.loft(
        [
          { y: y0 + h * 0.38, rx: w * 0.98, rz: dp * 0.96, z: 0.004, w: rigid(hb) },
          { y: y0 + h * 0.62, rx: w * 1.04, rz: dp * 1.0, z: 0.006, w: rigid(hb) },
        ],
        8,
        [c],
        { phase: 0, skip: (_b, side) => side <= 1 || side >= 6 },
      );
      return;
    case 'short':
    case 'sidePart':
      if (hatOn) return cap(0.45);
      cap(0.42);
      if (spec.hairStyle === 'sidePart')
        m.box(new THREE.Vector3(w * 0.3, y0 + h * 0.86, faceZ(0.86) - 0.004), new THREE.Vector3(w * 1.1, 0.03, 0.03), c, hb, null, -0.25);
      return;
    case 'bun':
      cap(0.4);
      m.box(new THREE.Vector3(0, y0 + h * (hatOn ? 0.55 : 0.72), -dp * 1.08), new THREE.Vector3(0.06, 0.06, 0.05), shade(c, 0.9), hb);
      return;
    case 'long':
      cap(0.3);
      m.loft(
        [
          { y: y0 - h * 0.25, rx: w * 0.95, rz: dp * 0.45, z: -dp * 0.55, w: blend(hb, B.Neck, 0.4) },
          { y: y0 + h * 0.5, rx: w * 1.06, rz: dp * 0.55, z: -dp * 0.5, w: rigid(hb) },
        ],
        8,
        [c],
        { phase: 0, skip: (_b, side) => side <= 1 || side >= 6 },
      );
      return;
    case 'braids':
      cap(0.35);
      for (const sx of [1, -1]) {
        for (let k = 0; k < 4; k++)
          m.box(new THREE.Vector3(sx * w * 0.95, y0 + h * 0.2 - k * 0.045, -0.01), new THREE.Vector3(0.028, 0.045, 0.028), k % 2 ? shade(c, 0.85) : c, hb);
        m.box(new THREE.Vector3(sx * w * 0.95, y0 + h * 0.2 - 4 * 0.045, -0.01), new THREE.Vector3(0.02, 0.012, 0.02), '#a8323a', hb);
      }
      return;
  }
}

function buildHat(m: MeshBuilder, hat: NonNullable<CitizenOutfit['hat']>, d: BodyDims, J: Record<CitizenBone, THREE.Vector3>) {
  const hb = B.Head;
  const y0 = J.Head.y;
  const h = d.head;
  const w = d.headW;
  const dp = d.headD;
  const c = hat.color;
  const band = hat.band ?? shade(c, 0.55);
  const baseY = y0 + h * 0.74;
  const R = (y: number, rx: number, rz: number, z = 0.004) => ({ y, rx, rz, z, w: rigid(hb) });
  switch (hat.kind) {
    case 'bowler':
      m.loft([R(baseY, w * 1.55, dp * 1.45), R(baseY + 0.008, w * 1.55, dp * 1.45)], 10, [c], { capTop: c, capBottom: shade(c, 0.7) });
      m.loft([R(baseY, w * 1.1, dp * 1.08), R(baseY + 0.02, w * 1.1, dp * 1.08), R(baseY + 0.075, w * 0.95, dp * 0.95), R(baseY + 0.11, w * 0.55, dp * 0.55)], 10, [band, c, c], { capTop: c });
      return;
    case 'campaign':
      // Stetson-like campaign hat: a wide flat brim and a pinched crown ("Montana peak").
      m.loft([R(baseY, w * 2.0, dp * 1.85), R(baseY + 0.008, w * 2.0, dp * 1.85)], 12, [c], { capTop: c, capBottom: shade(c, 0.7) });
      m.loft([R(baseY, w * 1.1, dp * 1.08), R(baseY + 0.022, w * 1.1, dp * 1.08), R(baseY + 0.1, w * 0.75, dp * 0.75), R(baseY + 0.13, w * 0.12, dp * 0.12)], 4, [band, c, c], {
        phase: Math.PI / 4,
      });
      return;
    case 'flatCap':
      m.loft([R(baseY - 0.01, w * 1.1, dp * 1.08), R(baseY + 0.03, w * 1.15, dp * 1.15, 0.012), R(baseY + 0.05, w * 0.8, dp * 0.9, 0.01)], 8, [c, c], { capTop: c, phase: 0 });
      m.box(new THREE.Vector3(0, baseY - 0.004, dp * 1.22), new THREE.Vector3(w * 1.5, 0.008, 0.06), shade(c, 0.85), hb);
      return;
    case 'straw':
      m.loft([R(baseY, w * 2.1, dp * 1.95), R(baseY + 0.008, w * 2.1, dp * 1.95)], 12, [c], { capTop: c, capBottom: shade(c, 0.75) });
      m.loft([R(baseY, w * 1.12, dp * 1.1), R(baseY + 0.02, w * 1.1, dp * 1.08), R(baseY + 0.07, w * 0.9, dp * 0.9)], 10, [band, c], { capTop: c });
      return;
    case 'toque':
      m.loft([R(baseY - 0.03, w * 1.14, dp * 1.12), R(baseY + 0.015, w * 1.14, dp * 1.12), R(baseY + 0.07, w * 0.85, dp * 0.85), R(baseY + 0.1, w * 0.35, dp * 0.35)], 8, [band, c, c], { capTop: c, phase: 0 });
      m.box(new THREE.Vector3(0, baseY + 0.115, -0.005), new THREE.Vector3(0.035, 0.035, 0.035), band, hb);
      return;
    case 'bonnet':
      // A bonnet frames the face: crown and back, with a brim round the face.
      m.loft(
        [R(y0 + h * 0.35, w * 1.12, dp * 1.05, -0.004), R(y0 + h * 0.7, w * 1.16, dp * 1.12, 0.004), R(y0 + h * 0.98, w * 0.75, dp * 0.85, 0.008), R(y0 + h * 1.08, w * 0.3, dp * 0.35, 0.008)],
        8,
        [c, c, c],
        { capTop: c, phase: 0, skip: (band, side) => band <= 1 && (side === 0 || side === 7) },
      );
      for (const sx of [1, -1]) m.box(new THREE.Vector3(sx * w * 0.7, y0 + h * 0.15, dp * 0.6), new THREE.Vector3(0.008, 0.07, 0.008), band, hb);
      return;
  }
}

function buildProp(m: MeshBuilder, prop: PropKind, d: BodyDims, J: Record<CitizenBone, THREE.Vector3>) {
  const hand = B.RightHand;
  const hp = J.RightHand.clone().add(new THREE.Vector3(0, -d.hand * 0.45, 0.01));
  switch (prop) {
    case 'spade': {
      // Held upright beside the leg, the blade just off the ground.
      const blade = 0.18;
      const handle = hp.y + 0.12 - (0.02 + blade);
      m.box(new THREE.Vector3(hp.x, hp.y + 0.12 - handle / 2, 0.04), new THREE.Vector3(0.025, handle, 0.025), '#7a5a3a', hand);
      m.box(new THREE.Vector3(hp.x, 0.02 + blade / 2, 0.04), new THREE.Vector3(0.13, blade, 0.012), '#8d9296', hand);
      return;
    }
    case 'hammer':
      m.box(hp.clone().add(new THREE.Vector3(0, -0.12, 0.02)), new THREE.Vector3(0.022, 0.32, 0.022), '#6b4a2e', hand);
      m.box(hp.clone().add(new THREE.Vector3(0, -0.27, 0.02)), new THREE.Vector3(0.05, 0.05, 0.12), '#4a4d52', hand);
      return;
    case 'cane':
      m.box(hp.clone().add(new THREE.Vector3(0, -(hp.y - 0.02) / 2 + 0.02, 0.06)), new THREE.Vector3(0.02, hp.y - 0.02, 0.02), '#5a3d26', hand);
      return;
    case 'basket':
      m.loft(
        [
          { y: hp.y - 0.2, rx: 0.08, rz: 0.06, x: hp.x, z: 0.04, w: rigid(hand) },
          { y: hp.y - 0.08, rx: 0.1, rz: 0.075, x: hp.x, z: 0.04, w: rigid(hand) },
        ],
        8,
        ['#a98250'],
        { capBottom: '#8a6a40' },
      );
      m.box(new THREE.Vector3(hp.x, hp.y - 0.03, 0.04), new THREE.Vector3(0.012, 0.1, 0.012), '#8a6a40', hand);
      return;
  }
}

/** Builds the face morphs (deltas per vertex) from the feature tags. */
function faceMorphs(m: MeshBuilder, d: BodyDims): Float32Array[] {
  const n = m.pos.length / 3;
  const s = d.head / 0.23;
  const out = CITIZEN_MORPHS.map(() => new Float32Array(n * 3));
  const [happy, sad, surprised, angry, blink] = out;
  for (let i = 0; i < n; i++) {
    const tag = m.tag[i];
    if (!tag) continue;
    const x = m.pos[i * 3];
    const y = m.pos[i * 3 + 1];
    const c = m.centres.get(tag)!;
    const dx = x - c.x;
    const dy = y - c.y;
    const inner = Math.sign(c.x) * dx < 0; // the end nearer the nose
    const set = (arr: Float32Array, ddx: number, ddy: number) => {
      arr[i * 3] += ddx * s;
      arr[i * 3 + 1] += ddy * s;
    };
    switch (tag) {
      case 'mouthL':
      case 'mouthR': {
        const dir = Math.sign(c.x);
        // Corners turn up (happy) or down (sad) about the inner end, so the line bends, not breaks.
        const along = Math.max(0, dir * dx) / 0.007;
        set(happy, dir * 0.002, 0.006 * along + 0.002);
        set(sad, 0, -0.005 * along - 0.002);
        set(angry, -dir * 0.002, -0.003 * along);
        set(surprised, -dir * 0.004, 0);
        break;
      }
      case 'mouthC':
        set(happy, 0, dy < 0 ? -0.002 : 0);
        set(surprised, dx * -0.3, dy < 0 ? -0.012 : 0.002);
        set(sad, 0, dy > 0 ? 0.001 : 0);
        break;
      case 'browL':
      case 'browR':
        set(surprised, 0, 0.01);
        set(sad, 0, inner ? 0.009 : -0.002);
        set(angry, inner ? -Math.sign(c.x) * 0.004 : 0, inner ? -0.009 : 0.002);
        set(happy, 0, 0.003);
        break;
      case 'lidL':
      case 'lidR':
      case 'eyeL':
      case 'eyeR':
        // Blink and squint close the eye towards its centre line; surprise opens it a little.
        set(blink, 0, -dy * 0.9 / s);
        set(happy, 0, -dy * 0.45 / s);
        set(surprised, 0, dy * 0.35 / s);
        break;
    }
  }
  return out;
}

export interface SimpleCitizen {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: Record<CitizenBone, THREE.Bone>;
  dims: BodyDims;
  /** Scale from metres to scene units. */
  scale: number;
  triangles: number;
  dispose: () => void;
}

/** Builds one citizen as a single skinned mesh, `height` scene units tall for an adult man. */
export function buildSimpleCitizen(spec: CitizenSpec, manHeight = 1.1): SimpleCitizen {
  const d = bodyDims(spec.body);
  const J = restJoints(d);
  const m = new MeshBuilder();
  buildBody(m, spec, d, J);
  if (spec.outfit.prop) buildProp(m, spec.outfit.prop, d, J);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skin, 4));
  geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(m.wts, 4));
  geom.morphAttributes.position = faceMorphs(m, d).map((a) => new THREE.BufferAttribute(a, 3));
  geom.morphTargetsRelative = true;
  geom.computeVertexNormals();

  const bones = {} as Record<CitizenBone, THREE.Bone>;
  for (const name of CITIZEN_BONES) {
    const b = new THREE.Bone();
    b.name = name;
    bones[name] = b;
  }
  for (const name of CITIZEN_BONES) {
    const parent = PARENT[name];
    const b = bones[name];
    if (parent) {
      bones[parent].add(b);
      b.position.copy(J[name]).sub(J[parent]);
    } else b.position.copy(J[name]);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88, metalness: 0 });
  const mesh = new THREE.SkinnedMesh(geom, mat);
  mesh.name = `citizen-${spec.id}`;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones.Hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(CITIZEN_BONES.map((n) => bones[n])));
  mesh.morphTargetInfluences = CITIZEN_MORPHS.map(() => 0);

  const root = new THREE.Group();
  const scale = manHeight / 1.75;
  root.scale.setScalar(scale);
  root.add(mesh);
  return {
    root,
    mesh,
    bones,
    dims: d,
    scale,
    triangles: m.pos.length / 9,
    dispose: () => {
      geom.dispose();
      mat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Poses and expressions
// ---------------------------------------------------------------------------------------------

/** Walking and running pace (metres per second, before scaling) and step rate (cycles per second). */
export function gaitOf(d: BodyDims, action: 'walk' | 'run'): { speed: number; rate: number } {
  const leg = d.thigh + d.shin;
  const swing = action === 'walk' ? 0.42 : 0.7;
  const rate = action === 'walk' ? 0.95 : 1.45;
  // One cycle is two steps; a step covers about two leg lengths times the sine of the swing.
  const step = 2 * leg * Math.sin(swing) * (action === 'walk' ? 0.62 : 0.75);
  return { speed: 2 * step * rate, rate };
}

/**
 * Poses the citizen for `action` at time `t` (seconds). Rotations are set from the rest pose (all
 * bones unrotated), so the pose never accumulates.
 */
export function poseSimpleCitizen(c: SimpleCitizen, action: CitizenAction, t: number): void {
  const b = c.bones;
  const d = c.dims;
  for (const name of CITIZEN_BONES) b[name].rotation.set(0, 0, 0);
  const J = restJoints(d);
  b.Hips.position.copy(J.Hips);
  const stoop = d.stoop;
  // Arms hang slightly away from the body.
  b.LeftArm.rotation.z = 0.08;
  b.RightArm.rotation.z = -0.08;
  b.LeftForeArm.rotation.x = -0.12;
  b.RightForeArm.rotation.x = -0.12;
  b.Spine1.rotation.x = stoop;
  b.Neck.rotation.x = -stoop * 0.6;
  b.Head.rotation.x = -stoop * 0.3;

  switch (action) {
    case 'idle': {
      const br = Math.sin(t * 1.6) * 0.02;
      b.Spine1.rotation.x += br;
      b.Head.rotation.y = Math.sin(t * 0.37) * 0.12;
      b.LeftArm.rotation.z += br * 0.5;
      b.RightArm.rotation.z -= br * 0.5;
      return;
    }
    case 'walk':
    case 'run': {
      const run = action === 'run';
      const { rate } = gaitOf(d, action);
      const p = t * rate * Math.PI * 2;
      const s = Math.sin(p);
      const swing = run ? 0.7 : 0.42;
      b.LeftUpLeg.rotation.x = -s * swing;
      b.RightUpLeg.rotation.x = s * swing;
      // The knee bends while the leg swings forward.
      b.LeftLeg.rotation.x = Math.max(0, Math.cos(p)) * (run ? 1.3 : 0.6) + (run ? 0.2 : 0.05);
      b.RightLeg.rotation.x = Math.max(0, -Math.cos(p)) * (run ? 1.3 : 0.6) + (run ? 0.2 : 0.05);
      b.LeftFoot.rotation.x = -b.LeftLeg.rotation.x * 0.3;
      b.RightFoot.rotation.x = -b.RightLeg.rotation.x * 0.3;
      const arm = run ? 0.75 : 0.35;
      b.LeftArm.rotation.x = s * arm;
      b.RightArm.rotation.x = -s * arm;
      b.LeftForeArm.rotation.x = -(run ? 1.4 : 0.25) - Math.max(0, s) * 0.2;
      b.RightForeArm.rotation.x = -(run ? 1.4 : 0.25) - Math.max(0, -s) * 0.2;
      b.Hips.position.y = J.Hips.y - Math.abs(Math.cos(p)) * (run ? 0.03 : 0.015) + (run ? -0.02 : 0);
      b.Hips.rotation.y = s * (run ? 0.12 : 0.07);
      b.Spine1.rotation.y = -s * (run ? 0.18 : 0.1);
      b.Spine.rotation.x = run ? 0.18 : 0.03;
      b.Head.rotation.x += run ? -0.12 : 0;
      return;
    }
    case 'sit': {
      // On a seat at knee height: the hips drop to the seat, thighs forward, shins down.
      const seat = d.ankle + d.shin;
      b.Hips.position.y = seat + d.thighR * 0.9;
      b.Hips.position.z = -d.thigh * 0.05;
      b.LeftUpLeg.rotation.x = -Math.PI / 2;
      b.RightUpLeg.rotation.x = -Math.PI / 2;
      b.LeftLeg.rotation.x = Math.PI / 2;
      b.RightLeg.rotation.x = Math.PI / 2;
      b.LeftArm.rotation.x = -0.45;
      b.RightArm.rotation.x = -0.45;
      b.LeftForeArm.rotation.x = -0.75;
      b.RightForeArm.rotation.x = -0.75;
      b.Head.rotation.y = Math.sin(t * 0.4) * 0.2;
      return;
    }
    case 'wave': {
      // The left hand (tools are carried in the right) raised beside the head, forearm waving.
      b.LeftArm.rotation.z = 2.05;
      b.LeftArm.rotation.x = -0.25;
      b.LeftForeArm.rotation.z = 0.55 + Math.sin(t * 9) * 0.4;
      b.Head.rotation.z = -0.06;
      b.Spine1.rotation.z = -0.04;
      return;
    }
    case 'lookUp': {
      // Head back, the left hand shading the eyes.
      b.Neck.rotation.x = -0.3;
      b.Head.rotation.x = -0.4 + Math.sin(t * 0.5) * 0.05;
      b.Head.rotation.y = Math.sin(t * 0.3) * 0.15;
      b.Spine1.rotation.x = stoop * 0.5 - 0.08;
      // Upper arm forward and in; the forearm folds back up so the hand sits over the brow.
      b.LeftArm.rotation.set(-1.4, 0, -1.0);
      b.LeftForeArm.rotation.set(-2.3, 0, 0);
      return;
    }
  }
}

/** Sets the face: one expression at full weight (others off) plus a blink (0–1). */
export function setCitizenExpression(c: SimpleCitizen, expression: CitizenExpression, blink = 0): void {
  const inf = c.mesh.morphTargetInfluences;
  if (!inf) return;
  CITIZEN_MORPHS.forEach((name, i) => {
    inf[i] = name === 'blink' ? Math.min(1, Math.max(0, blink)) : name === expression ? 1 : 0;
  });
}
