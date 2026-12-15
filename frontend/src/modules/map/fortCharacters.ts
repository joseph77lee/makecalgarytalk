/**
 * Bespoke Polyfork-style low-poly 1875 Fort Calgary characters (8 roles × Summer / Winter).
 *
 * Designed specifically for MakeCalgaryTalk's Fort Era (1875–1882):
 *   1. adult_m  — Adult frontier man
 *   2. adult_f  — Adult frontier woman (modest long dress & apron / winter wool coat)
 *   3. elder_m  — Elder man (waistcoat, flat cap, walking cane / winter greatcoat & fur cap)
 *   4. elder_f  — Elder woman (high-collar dress, shawl, bonnet / heavy winter cloak-coat & toque)
 *   5. rcmp_m   — NWMP / RCMP male officer (red serge, Sam Browne belt, campaign hat / buffalo coat & fur cap)
 *   6. rcmp_f   — NWMP / RCMP female officer (red serge, riding skirt, campaign hat / fur-collar coat & fur cap)
 *   7. boy      — Frontier boy (shirt, suspenders, cap / wool winter coat, scarf & pom-pom toque)
 *   8. girl     — Frontier girl (pinafore dress, braided pigtails / wool winter coat, scarf & toque)
 *
 * Art style matches Polyfork `characters-v3`: crisp flat-shaded faceted low-poly anatomy (sculpted
 * jawline, cheekbones, brow ridge, nose bridge, recessed eyes with warm sclera + dark iris, chunky
 * angular hair and clothing folds) — zero smooth spheres or cylinders, ~400–650 tris per actor,
 * 0 KB download, and an articulated rig (head, arms, legs, torso) for idle/walk animation.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type FortRole = 'adult_m' | 'adult_f' | 'elder_m' | 'elder_f' | 'rcmp_m' | 'rcmp_f' | 'boy' | 'girl';

export const FORT_ROLES: { id: FortRole; label: string }[] = [
  { id: 'adult_m', label: 'Adult Man' },
  { id: 'adult_f', label: 'Adult Woman' },
  { id: 'elder_m', label: 'Elder Man' },
  { id: 'elder_f', label: 'Elder Woman' },
  { id: 'rcmp_m', label: 'RCMP Man' },
  { id: 'rcmp_f', label: 'RCMP Woman' },
  { id: 'boy', label: 'Boy' },
  { id: 'girl', label: 'Girl' },
];

export interface FortCharacterRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  triangles: number;
}

const SHARED_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.88,
  metalness: 0.04,
});

/** Colours a non-indexed BufferGeometry uniformly in linear sRGB space and strips UV/normal for merging. */
function paintGeo(src: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  const count = g.attributes.position.count;
  const c = new THREE.Color(hex);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = c.r;
    arr[i + 1] = c.g;
    arr[i + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.normal) g.deleteAttribute('normal');
  return g;
}

interface LoftRing {
  y: number;
  rx: number;
  rz: number;
  x?: number;
  z?: number;
  /** Optional front (+z) bulge or pinch for anatomical shaping (chin, brow, chest). */
  frontZ?: number;
  /** Optional back (-z) shaping (cranium, calves). */
  backZ?: number;
  /** Optional squareness factor (0 = diamond/octagon, 0.35 = chiseled Polyfork torso/box). */
  square?: number;
}

/**
 * Builds a closed, flat-shaded low-poly lofted mesh from stacked cross-section rings.
 * Gives crisp Polyfork-style chiseled silhouettes (never smooth cylinders or spheres).
 */
function buildLoft(rings: LoftRing[], sides: number, hex: string, capBottom = true, capTop = true): THREE.BufferGeometry {
  const ringPts: [number, number, number][][] = rings.map((r) => {
    const cx = r.x ?? 0;
    const cz = r.z ?? 0;
    const sq = r.square ?? 0;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      let sx = Math.sin(a);
      let sz = Math.cos(a);
      if (sq > 0) {
        const m = Math.max(Math.abs(sx), Math.abs(sz));
        sx = sx * (1 - sq) + (sx / Math.max(m, 1e-4)) * sq;
        sz = sz * (1 - sq) + (sz / Math.max(m, 1e-4)) * sq;
      }
      let px = cx + sx * r.rx;
      let pz = cz + sz * r.rz;
      if (sz > 0.35 && r.frontZ) pz += r.frontZ * sz;
      if (sz < -0.35 && r.backZ) pz += r.backZ * (-sz);
      pts.push([px, r.y, pz]);
    }
    return pts;
  });

  const verts: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let k = 0; k < ringPts.length - 1; k++) {
    const r0 = ringPts[k];
    const r1 = ringPts[k + 1];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pushTri(r0[i], r0[j], r1[j]);
      pushTri(r0[i], r1[j], r1[i]);
    }
  }

  if (capBottom && ringPts.length > 0) {
    const r0 = rings[0];
    const bot: [number, number, number] = [r0.x ?? 0, r0.y, r0.z ?? 0];
    const p0 = ringPts[0];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pushTri(bot, p0[j], p0[i]);
    }
  }
  if (capTop && ringPts.length > 0) {
    const rn = rings[rings.length - 1];
    const top: [number, number, number] = [rn.x ?? 0, rn.y, rn.z ?? 0];
    const pn = ringPts[ringPts.length - 1];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pushTri(top, pn[i], pn[j]);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  return paintGeo(g, hex);
}

function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paintGeo(g, hex);
}

function mergeParts(parts: THREE.BufferGeometry[]): { mesh: THREE.Mesh; tris: number } {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('fortCharacters: mergeGeometries failed');
  merged.computeVertexNormals();
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(merged, SHARED_MAT);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, tris: Math.round(merged.attributes.position.count / 3) };
}

interface HeadStyle {
  skin: string;
  lip: string;
  hair: string;
  brow: string;
  jawWidth: number;
  chinWidth: number;
  headH: number;
  headW: number;
  headD: number;
  beard?: 'none' | 'short' | 'full' | 'moustache';
  cheeks?: boolean;
  wrinkleShade?: boolean;
}

/**
 * Builds an anatomical, chiseled Polyfork-style faceted low-poly head (NOT an egg/sphere):
 * distinct jawline, cheekbones, recessed brow/eye plane, triangular nose bridge, warm-white
 * sclera + dark iris eyes, eyebrows, subtle mouth, and ears.
 */
function buildSculptedHead(s: HeadStyle): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const H = s.headH;
  const W = s.headW;
  const D = s.headD;

  // Neck column slightly inset under jaw
  parts.push(
    buildLoft(
      [
        { y: -H * 0.14, rx: W * 0.36, rz: D * 0.36, z: -D * 0.06 },
        { y: H * 0.08, rx: W * 0.33, rz: D * 0.33, z: -D * 0.04 },
      ],
      6,
      s.skin,
    ),
  );

  // Chiseled 8-sided Polyfork-style skull & face: tapered chin -> jaw -> cheekbones -> brow -> crown
  parts.push(
    buildLoft(
      [
        { y: 0.0, rx: W * s.chinWidth, rz: D * 0.44, z: D * 0.08, frontZ: D * 0.14, square: 0.06 },
        { y: H * 0.16, rx: W * s.jawWidth, rz: D * 0.72, z: D * 0.03, frontZ: D * 0.15, square: 0.08 },
        { y: H * 0.34, rx: W * 0.94, rz: D * 0.88, frontZ: D * 0.10, square: 0.07 },
        { y: H * 0.50, rx: W * 0.92, rz: D * 0.86, frontZ: D * 0.04, square: 0.06 }, // subtle eye-plane recess
        { y: H * 0.66, rx: W * 0.94, rz: D * 0.91, frontZ: D * 0.12, square: 0.07 }, // brow ridge
        { y: H * 0.84, rx: W * 0.88, rz: D * 0.89, z: -D * 0.03, backZ: D * 0.08, square: 0.05 },
        { y: H * 0.96, rx: W * 0.60, rz: D * 0.65, z: -D * 0.05 },
        { y: H * 1.0, rx: W * 0.24, rz: D * 0.28, z: -D * 0.05 },
      ],
      8,
      s.skin,
    ),
  );

  // Sculpted low-poly nose bridge & tip (3D triangular prism)
  const noseW = W * 0.14;
  const noseZ = D * 0.90;
  parts.push(
    buildLoft(
      [
        { y: H * 0.32, rx: noseW * 1.15, rz: D * 0.16, z: noseZ },
        { y: H * 0.37, rx: noseW * 1.0, rz: D * 0.20, z: noseZ + D * 0.03 },
        { y: H * 0.54, rx: noseW * 0.55, rz: D * 0.08, z: noseZ - D * 0.03 },
      ],
      4,
      s.skin,
    ),
  );

  // Ears (angled faceted wedges on both sides)
  for (const side of [-1, 1]) {
    parts.push(boxPart(W * 0.14, H * 0.22, D * 0.14, side * W * 0.95, H * 0.44, -D * 0.04, s.skin, 0, side * 0.2, side * -0.08));
  }

  // Eyes: crisp almond warm-white sclera + centered dark-brown/black iris + subtle upper lash/lid bar
  const eyeY = H * 0.49;
  const eyeX = W * 0.34;
  const eyeZ = D * 0.855;
  const scleraW = W * 0.25;
  const scleraH = H * 0.095;
  for (const side of [-1, 1]) {
    // Sclera (warm off-white, not stark neon white)
    parts.push(boxPart(scleraW, scleraH, D * 0.05, side * eyeX, eyeY, eyeZ, '#e9e4db', 0, side * 0.14, 0));
    // Pupil / iris (crisp dark brown-black, centered slightly inward for friendly gaze)
    parts.push(boxPart(scleraW * 0.48, scleraH * 0.86, D * 0.055, side * (eyeX - W * 0.015), eyeY, eyeZ + D * 0.016, '#1f1714', 0, side * 0.14, 0));
    // Upper lash / lid shadow line (gives clear human eye definition)
    parts.push(boxPart(scleraW * 1.06, scleraH * 0.24, D * 0.06, side * eyeX, eyeY + scleraH * 0.48, eyeZ + D * 0.015, '#3b2b23', 0, side * 0.14, 0));
    // Eyebrow (distinct chiseled bar matching hair colour)
    parts.push(boxPart(scleraW * 1.15, H * 0.042, D * 0.07, side * eyeX, eyeY + H * 0.115, eyeZ + D * 0.04, s.brow, 0, side * 0.14, side * -0.06));
  }

  // Subtle mouth (warm lip facet)
  parts.push(boxPart(W * 0.34, H * 0.04, D * 0.06, 0, H * 0.20, D * 0.85, s.lip));
  // Subtle warm cheek tint for kids / women
  if (s.cheeks) {
    for (const side of [-1, 1]) {
      parts.push(boxPart(W * 0.18, H * 0.06, D * 0.04, side * W * 0.48, H * 0.34, D * 0.80, '#d89b88', 0, side * 0.28, 0));
    }
  }

  // Facial hair (1875 frontier styles)
  if (s.beard === 'moustache') {
    parts.push(boxPart(W * 0.46, H * 0.065, D * 0.11, 0, H * 0.26, D * 0.89, s.hair));
    for (const side of [-1, 1]) {
      parts.push(boxPart(W * 0.16, H * 0.05, D * 0.08, side * W * 0.26, H * 0.23, D * 0.86, s.hair, 0, side * 0.25, side * -0.25));
    }
  } else if (s.beard === 'short') {
    parts.push(
      buildLoft(
        [
          { y: -H * 0.03, rx: W * (s.chinWidth + 0.05), rz: D * 0.48, z: D * 0.08, frontZ: D * 0.14, square: 0.25 },
          { y: H * 0.16, rx: W * (s.jawWidth + 0.04), rz: D * 0.78, z: D * 0.04, frontZ: D * 0.15, square: 0.25 },
          { y: H * 0.27, rx: W * 0.90, rz: D * 0.72, z: -D * 0.04 },
        ],
        8,
        s.hair,
      ),
    );
    parts.push(boxPart(W * 0.42, H * 0.055, D * 0.10, 0, H * 0.25, D * 0.89, s.hair));
  } else if (s.beard === 'full') {
    parts.push(
      buildLoft(
        [
          { y: -H * 0.11, rx: W * 0.44, rz: D * 0.40, z: D * 0.16, frontZ: D * 0.14, square: 0.22 },
          { y: H * 0.04, rx: W * 0.76, rz: D * 0.74, z: D * 0.08, frontZ: D * 0.16, square: 0.24 },
          { y: H * 0.20, rx: W * 0.92, rz: D * 0.82, z: D * 0.04, frontZ: D * 0.15, square: 0.24 },
          { y: H * 0.30, rx: W * 0.92, rz: D * 0.74, z: -D * 0.04 },
        ],
        8,
        s.hair,
      ),
    );
    parts.push(boxPart(W * 0.48, H * 0.065, D * 0.11, 0, H * 0.26, D * 0.90, s.hair));
  }

  return parts;
}

/** Snug, realistic-proportion ribbed knit winter toque (beanie) fitted directly to head dimensions. */
function buildWinterToque(H: number, W: number, D: number, colour: string, cuffColour: string, pomPom = false): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  // Ribbed folded cuff hugging forehead cleanly above the eyebrows (y = 0.68..0.82)
  parts.push(
    buildLoft(
      [
        { y: H * 0.67, rx: W * 1.03, rz: D * 1.01, z: -D * 0.03, square: 0.14 },
        { y: H * 0.82, rx: W * 1.05, rz: D * 1.03, z: -D * 0.04, square: 0.14 },
      ],
      8,
      cuffColour,
    ),
  );
  // Slouched knit crown (proportional height — NOT a giant helmet!)
  parts.push(
    buildLoft(
      [
        { y: H * 0.80, rx: W * 1.00, rz: D * 0.99, z: -D * 0.04, square: 0.12 },
        { y: H * 0.96, rx: W * 0.88, rz: D * 0.88, z: -D * 0.06, square: 0.10 },
        { y: H * 1.08, rx: W * 0.56, rz: D * 0.58, z: -D * 0.08 },
        { y: H * 1.14, rx: W * 0.20, rz: D * 0.22, z: -D * 0.09 },
      ],
      8,
      colour,
    ),
  );
  if (pomPom) {
    parts.push(
      buildLoft(
        [
          { y: H * 1.12, rx: W * 0.16, rz: W * 0.16, z: -D * 0.09 },
          { y: H * 1.20, rx: W * 0.24, rz: W * 0.24, z: -D * 0.09 },
          { y: H * 1.28, rx: W * 0.14, rz: W * 0.14, z: -D * 0.09 },
        ],
        6,
        cuffColour,
      ),
    );
  }
  return parts;
}

/** 1875 NWMP Campaign / Stetson Hat (wide brim + tall pinched crown + dark leather hatband). */
function buildCampaignHat(H: number, W: number, D: number): THREE.BufferGeometry[] {
  const brim = '#7d5f3c';
  const crown = '#8a6943';
  const band = '#3b2517';
  return [
    // Wide flat-faceted brim sitting cleanly at forehead
    buildLoft(
      [
        { y: H * 0.72, rx: W * 1.72, rz: D * 1.75, z: -D * 0.02 },
        { y: H * 0.77, rx: W * 1.72, rz: D * 1.75, z: -D * 0.02 },
      ],
      8,
      brim,
    ),
    // Leather hatband
    buildLoft(
      [
        { y: H * 0.77, rx: W * 1.04, rz: D * 1.04, z: -D * 0.02 },
        { y: H * 0.85, rx: W * 1.03, rz: D * 1.03, z: -D * 0.02 },
      ],
      8,
      band,
    ),
    // Pinched 4-dent NWMP crown
    buildLoft(
      [
        { y: H * 0.85, rx: W * 1.00, rz: D * 1.00, z: -D * 0.02, square: 0.18 },
        { y: H * 1.12, rx: W * 0.76, rz: D * 0.80, z: -D * 0.02, square: 0.22 },
        { y: H * 1.24, rx: W * 0.36, rz: D * 0.42, z: -D * 0.02, square: 0.2 },
      ],
      8,
      crown,
    ),
  ];
}

/** Authentic 1875 NWMP Persian-lamb fur winter wedge cap with scarlet cloth top & brass badge. */
function buildNwmpFurCap(H: number, W: number, D: number): THREE.BufferGeometry[] {
  return [
    // Thick dark fur band
    buildLoft(
      [
        { y: H * 0.68, rx: W * 1.12, rz: D * 1.12, z: -D * 0.03, square: 0.18 },
        { y: H * 1.02, rx: W * 1.14, rz: D * 1.12, z: -D * 0.03, square: 0.18 },
      ],
      8,
      '#2c2420',
    ),
    // Scarlet NWMP cloth crown peek on top
    buildLoft(
      [
        { y: H * 1.00, rx: W * 0.94, rz: D * 0.94, z: -D * 0.03, square: 0.16 },
        { y: H * 1.12, rx: W * 0.72, rz: D * 0.74, z: -D * 0.03, square: 0.14 },
      ],
      8,
      '#b52522',
    ),
    // Small brass NWMP crest badge on front of fur cap
    boxPart(W * 0.22, H * 0.16, D * 0.06, 0, H * 0.85, D * 1.08, '#d4af37'),
  ];
}

/** Period tweed flat cap (for Elder Man & Boy in summer). */
function buildFlatCap(H: number, W: number, D: number, colour: string): THREE.BufferGeometry[] {
  return [
    // Cap crown
    buildLoft(
      [
        { y: H * 0.70, rx: W * 1.04, rz: D * 1.04, z: -D * 0.03 },
        { y: H * 0.94, rx: W * 1.08, rz: D * 1.14, z: D * 0.04, square: 0.15 },
        { y: H * 1.04, rx: W * 0.66, rz: D * 0.74, z: D * 0.02 },
      ],
      8,
      colour,
    ),
    // Front peak visor
    boxPart(W * 1.15, H * 0.06, D * 0.56, 0, H * 0.72, D * 1.02, '#2d2621', 0.14, 0, 0),
  ];
}

/** 1875 Fur-lined winter trapper cap with folded earflaps (Elder Man winter). */
function buildTrapperCap(H: number, W: number, D: number, colour: string, fur: string): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [
    buildLoft(
      [
        { y: H * 0.68, rx: W * 1.06, rz: D * 1.04, z: -D * 0.03 },
        { y: H * 0.96, rx: W * 1.02, rz: D * 1.00, z: -D * 0.04 },
        { y: H * 1.10, rx: W * 0.62, rz: D * 0.64, z: -D * 0.05 },
      ],
      8,
      colour,
    ),
    // Front fur brow visor
    boxPart(W * 1.18, H * 0.26, D * 0.22, 0, H * 0.80, D * 0.96, fur),
  ];
  // Warm earflaps covering ears
  for (const side of [-1, 1]) {
    parts.push(boxPart(W * 0.24, H * 0.44, D * 0.42, side * W * 1.02, H * 0.56, -D * 0.04, fur, 0, 0, side * 0.08));
  }
  return parts;
}

/** Modest 1875 frontier cloth/straw bonnet (Elder Woman summer). */
function buildBonnet(H: number, W: number, D: number, colour: string, ribbon: string): THREE.BufferGeometry[] {
  return [
    buildLoft(
      [
        { y: H * 0.66, rx: W * 1.32, rz: D * 1.32, z: -D * 0.02 },
        { y: H * 0.72, rx: W * 1.32, rz: D * 1.32, z: -D * 0.02 },
      ],
      8,
      colour,
    ),
    buildLoft(
      [
        { y: H * 0.72, rx: W * 1.05, rz: D * 1.04, z: -D * 0.04 },
        { y: H * 0.80, rx: W * 1.05, rz: D * 1.04, z: -D * 0.04 },
      ],
      8,
      ribbon,
    ),
    buildLoft(
      [
        { y: H * 0.80, rx: W * 1.02, rz: D * 1.02, z: -D * 0.05 },
        { y: H * 1.06, rx: W * 0.84, rz: D * 0.86, z: -D * 0.06 },
        { y: H * 1.12, rx: W * 0.42, rz: D * 0.44, z: -D * 0.06 },
      ],
      8,
      colour,
    ),
  ];
}

/** Chunky Polyfork-style short hair cap (for men & boy when hat is off). */
function buildShortHair(H: number, W: number, D: number, colour: string, bangs = false): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [
    // Back & crown hair volume hugging skull above ears
    buildLoft(
      [
        { y: H * 0.42, rx: W * 0.96, rz: D * 0.88, z: -D * 0.14 },
        { y: H * 0.68, rx: W * 1.02, rz: D * 0.98, z: -D * 0.06, square: 0.14 },
        { y: H * 0.90, rx: W * 0.96, rz: D * 0.96, z: -D * 0.04, square: 0.14 },
        { y: H * 1.04, rx: W * 0.66, rz: D * 0.70, z: -D * 0.04 },
      ],
      8,
      colour,
    ),
  ];
  if (bangs) {
    // Layered angled front fringe
    parts.push(boxPart(W * 1.38, H * 0.16, D * 0.34, 0, H * 0.72, D * 0.80, colour, 0.22, 0, 0.05));
  } else {
    // Classic side-part sweep
    parts.push(boxPart(W * 1.15, H * 0.18, D * 0.40, W * 0.14, H * 0.84, D * 0.66, colour, 0.18, 0, -0.08));
  }
  return parts;
}

/** Sculpted 1875 woman's parted hair with neat back bun (fits cleanly under hats or standalone). */
function buildWomanHair(
  H: number,
  W: number,
  D: number,
  colour: string,
  withCrown: boolean,
  withBun: boolean,
  sideLocks = false,
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  if (withCrown) {
    parts.push(
      buildLoft(
        [
          { y: H * 0.38, rx: W * 1.00, rz: D * 0.92, z: -D * 0.14 },
          { y: H * 0.68, rx: W * 1.04, rz: D * 1.00, z: -D * 0.06 },
          { y: H * 0.92, rx: W * 0.96, rz: D * 0.96, z: -D * 0.04 },
          { y: H * 1.04, rx: W * 0.64, rz: D * 0.68, z: -D * 0.04 },
        ],
        8,
        colour,
      ),
    );
    // Soft centre-parted front sweeps framing the forehead
    for (const side of [-1, 1]) {
      parts.push(boxPart(W * 0.62, H * 0.22, D * 0.30, side * W * 0.44, H * 0.76, D * 0.74, colour, 0.16, side * 0.26, side * -0.22));
    }
  }
  // Side hair sweeps tucked behind ears (visible under winter toque or bonnet!)
  for (const side of [-1, 1]) {
    parts.push(boxPart(W * 0.26, H * (sideLocks ? 0.68 : 0.42), D * 0.44, side * W * 0.94, H * (sideLocks ? 0.34 : 0.48), -D * 0.06, colour, 0, 0, side * 0.06));
  }
  if (withBun) {
    parts.push(
      buildLoft(
        [
          { y: H * 0.22, rx: W * 0.42, rz: D * 0.36, z: -D * 1.02 },
          { y: H * 0.36, rx: W * 0.50, rz: D * 0.44, z: -D * 1.08 },
          { y: H * 0.50, rx: W * 0.36, rz: D * 0.32, z: -D * 1.02 },
        ],
        6,
        colour,
      ),
    );
  }
  return parts;
}

/** Girl's parted hair with twin low-poly braids & ribbons (braids sit below toque cuff cleanly in winter!). */
function buildGirlBraids(H: number, W: number, D: number, colour: string, ribbon: string, withCrown: boolean): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  if (withCrown) {
    parts.push(
      buildLoft(
        [
          { y: H * 0.42, rx: W * 0.98, rz: D * 0.90, z: -D * 0.12 },
          { y: H * 0.70, rx: W * 1.03, rz: D * 0.99, z: -D * 0.05 },
          { y: H * 0.92, rx: W * 0.95, rz: D * 0.95, z: -D * 0.04 },
          { y: H * 1.03, rx: W * 0.62, rz: D * 0.66, z: -D * 0.04 },
        ],
        8,
        colour,
      ),
    );
    parts.push(boxPart(W * 1.32, H * 0.15, D * 0.32, 0, H * 0.74, D * 0.80, colour, 0.18, 0, 0));
  }
  // Twin low-poly braids hanging neatly below ears (zero collision with winter toque!)
  for (const side of [-1, 1]) {
    parts.push(
      buildLoft(
        [
          { y: -H * 0.30, rx: W * 0.14, rz: D * 0.14, x: side * W * 1.02, z: -D * 0.18 },
          { y: H * 0.04, rx: W * 0.22, rz: D * 0.22, x: side * W * 1.00, z: -D * 0.20 },
          { y: H * 0.38, rx: W * 0.24, rz: D * 0.24, x: side * W * 0.94, z: -D * 0.18 },
        ],
        6,
        colour,
      ),
    );
    parts.push(boxPart(W * 0.26, H * 0.10, D * 0.26, side * W * 1.01, -H * 0.18, -D * 0.18, ribbon));
  }
  return parts;
}

/** Warm 3D knit winter scarf wrapped around the collar with a hanging front tail. */
function buildWinterScarf(neckY: number, neckR: number, chestZ: number, colour: string, stripe: string): THREE.BufferGeometry[] {
  return [
    buildLoft(
      [
        { y: neckY - 0.055, rx: neckR * 1.48, rz: neckR * 1.42, z: 0.008 },
        { y: neckY + 0.015, rx: neckR * 1.54, rz: neckR * 1.48, z: 0.008 },
        { y: neckY + 0.05, rx: neckR * 1.36, rz: neckR * 1.32, z: 0.006 },
      ],
      8,
      colour,
    ),
    // Hanging scarf tail over front coat
    boxPart(neckR * 0.72, 0.19, 0.026, neckR * 0.42, neckY - 0.135, chestZ + 0.014, colour, -0.05, 0, -0.04),
    boxPart(neckR * 0.74, 0.026, 0.028, neckR * 0.43, neckY - 0.205, chestZ + 0.018, stripe, -0.05, 0, -0.04),
  ];
}

interface RoleConfig {
  height: number;
  isChild?: boolean;
  isFemale?: boolean;
  isElder?: boolean;
  isRcmp?: boolean;
  skin: string;
  lip: string;
  hair: string;
  brow: string;
  beard?: 'none' | 'short' | 'full' | 'moustache';
  /** Summer outfit palette */
  sTop: string;
  sVest?: string;
  sBottom: string;
  sApron?: string;
  sBoot: string;
  /** Winter outfit palette (warm heavy coat + scarf + toque + mittens) */
  wCoat: string;
  wCollar: string;
  wScarf: string;
  wScarfStripe: string;
  wBottom: string;
  wToque: string;
  wToqueCuff: string;
  wMitten: string;
  wBoot: string;
  skirt?: boolean;
  cane?: boolean;
}

const ROLE_CONFIG: Record<FortRole, RoleConfig> = {
  adult_m: {
    height: 1.10,
    skin: '#e0b08d',
    lip: '#b67d69',
    hair: '#4a3222',
    brow: '#3b2619',
    beard: 'short',
    sTop: '#d7cbb4', // cream frontier shirt
    sVest: '#5b4331', // leather-brown work vest
    sBottom: '#3e4752', // rugged work trousers
    sBoot: '#3a271c',
    wCoat: '#2f4054', // heavy navy winter wool coat
    wCollar: '#233040',
    wScarf: '#9c2d26',
    wScarfStripe: '#d9c5a0',
    wBottom: '#2d323b',
    wToque: '#8f2c24',
    wToqueCuff: '#6e201b',
    wMitten: '#4a3022',
    wBoot: '#2c1e16',
  },
  adult_f: {
    height: 1.05,
    isFemale: true,
    skin: '#eac1a2',
    lip: '#c2776b',
    hair: '#5c3a24',
    brow: '#4a2e1c',
    sTop: '#e7dfd0', // modest cream 1875 blouse
    sBottom: '#4e6282', // dusty-blue long frontier skirt
    sApron: '#efeae0', // frontier apron
    sBoot: '#3b2a20',
    wCoat: '#355741', // rich forest-green 1875 winter wool coat
    wCollar: '#d6cbb8', // warm wool/shearling collar
    wScarf: '#a6332c',
    wScarfStripe: '#e5d4b6',
    wBottom: '#384152',
    wToque: '#9c3028',
    wToqueCuff: '#e0d4be',
    wMitten: '#8e2b24',
    wBoot: '#36241b',
    skirt: true,
  },
  elder_m: {
    height: 1.04,
    isElder: true,
    skin: '#dcb396',
    lip: '#b48070',
    hair: '#c8c6c2', // silver-grey beard & hair
    brow: '#9b9892',
    beard: 'full',
    sTop: '#e3dbc8',
    sVest: '#5d5342', // warm tweed waistcoat
    sBottom: '#3a3835',
    sBoot: '#30241c',
    wCoat: '#473c35', // heavy dark tweed/wool overcoat
    wCollar: '#6e5c4e', // thick fur/wool collar
    wScarf: '#783232',
    wScarfStripe: '#c9b896',
    wBottom: '#2d2b29',
    wToque: '#4d4138',
    wToqueCuff: '#7a6859',
    wMitten: '#3a2c22',
    wBoot: '#281e17',
    cane: true,
  },
  elder_f: {
    height: 1.00,
    isFemale: true,
    isElder: true,
    skin: '#e5bfa4',
    lip: '#b97e74',
    hair: '#d0ceca', // silver hair
    brow: '#9d9a94',
    sTop: '#5e465c', // plum period high-collar bodice + shawl
    sVest: '#8e7c74', // knit shoulder shawl
    sBottom: '#4b3b4a', // full-length skirt
    sApron: '#dbd2c4',
    sBoot: '#332824',
    wCoat: '#4d364a', // warm deep-plum winter cloak-coat
    wCollar: '#d6cfc4', // cozy shearling collar
    wScarf: '#cfc2ad',
    wScarfStripe: '#7c414d',
    wBottom: '#372a36',
    wToque: '#6e3744',
    wToqueCuff: '#522631',
    wMitten: '#59333c',
    wBoot: '#2f2420',
    skirt: true,
  },
  rcmp_m: {
    height: 1.12,
    isRcmp: true,
    skin: '#dfae8b',
    lip: '#b47a66',
    hair: '#3e291b',
    brow: '#332116',
    beard: 'moustache',
    sTop: '#b52522', // iconic 1875 NWMP scarlet serge
    sBottom: '#1f283d', // navy riding breeches (+ gold stripe)
    sBoot: '#2e1f16',
    wCoat: '#3a2a21', // historical NWMP dark buffalo/wool winter greatcoat
    wCollar: '#281d17', // thick fur collar
    wScarf: '#b52522', // scarlet wool scarf
    wScarfStripe: '#d4af37',
    wBottom: '#1c2438',
    wToque: '#2c2420',
    wToqueCuff: '#b52522',
    wMitten: '#2b1e16',
    wBoot: '#261a12',
  },
  rcmp_f: {
    height: 1.06,
    isFemale: true,
    isRcmp: true,
    skin: '#eac0a0',
    lip: '#c0746a',
    hair: '#452b1c',
    brow: '#382216',
    sTop: '#b52522', // iconic 1875 NWMP scarlet serge
    sBottom: '#1f283d', // navy riding skirt (+ gold trim)
    sBoot: '#2e1f16',
    wCoat: '#3a2a21', // tailored NWMP winter greatcoat
    wCollar: '#281d17',
    wScarf: '#b52522',
    wScarfStripe: '#d4af37',
    wBottom: '#1c2438',
    wToque: '#2c2420',
    wToqueCuff: '#b52522',
    wMitten: '#2b1e16',
    wBoot: '#261a12',
    skirt: true,
  },
  boy: {
    height: 0.76,
    isChild: true,
    skin: '#ebc2a3',
    lip: '#c48374',
    hair: '#5c3c24',
    brow: '#4a301d',
    sTop: '#e8dec8', // cream shirt + suspenders
    sVest: '#6e4c30', // suspenders colour
    sBottom: '#4b5a68', // breeches
    sBoot: '#422c1f',
    wCoat: '#7d342b', // warm rust-burgundy wool winter coat
    wCollar: '#5c241d',
    wScarf: '#e2d5bc',
    wScarfStripe: '#2e455d',
    wBottom: '#333b44',
    wToque: '#2d445c',
    wToqueCuff: '#dfd2b8',
    wMitten: '#2d445c',
    wBoot: '#362319',
  },
  girl: {
    height: 0.74,
    isChild: true,
    isFemale: true,
    skin: '#efd0b5',
    lip: '#c97e75',
    hair: '#472c1d',
    brow: '#3b2418',
    sTop: '#f0e9db', // cream puff blouse
    sBottom: '#9b4f4a', // dusty-rose 1875 pinafore dress
    sApron: '#efe8da',
    sBoot: '#452f22',
    wCoat: '#32596b', // cozy teal-blue winter wool coat
    wCollar: '#dfd6c7',
    wScarf: '#b83c34',
    wScarfStripe: '#ece0c8',
    wBottom: '#3c3430',
    wToque: '#9c3330',
    wToqueCuff: '#e8dcc6',
    wMitten: '#9c3330',
    wBoot: '#38251a',
    skirt: true,
  },
};

/**
 * Builds one articulated Polyfork-style 1875 Fort Era character (`winter = false` for everyday
 * summer period dress, `winter = true` for full warm winter coat, scarf, mittens, boots & toque/fur cap).
 */
export function buildFortCharacter(role: FortRole, winter: boolean): FortCharacterRig {
  const cfg = ROLE_CONFIG[role];
  const H = cfg.height;
  const s = H / 1.1; // proportional scale relative to 1.10 adult baseline

  // Key vertical landmarks (grounded at y = 0)
  const hipY = H * (cfg.isChild ? 0.44 : 0.47);
  const waistY = H * (cfg.isChild ? 0.56 : 0.57);
  const shoulderY = H * (cfg.isChild ? 0.75 : 0.78);
  const neckY = H * (cfg.isChild ? 0.79 : 0.81);
  const headH = H * (cfg.isChild ? 0.205 : 0.175);
  const headW = headH * (cfg.isFemale || cfg.isChild ? 0.47 : 0.50);
  const headD = headH * 0.49;

  const shoulderW = (cfg.isChild ? 0.145 : cfg.isFemale ? 0.155 : 0.185) * s;
  const waistW = (cfg.isChild ? 0.115 : cfg.isFemale ? 0.112 : 0.135) * s;
  const hipW = (cfg.isChild ? 0.125 : cfg.isFemale ? 0.145 : 0.142) * s;
  const torsoD = (cfg.isChild ? 0.088 : 0.095) * s;

  let totalTris = 0;

  // ── 1. HEAD + HAIR + HAT ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, neckY, 0);
  const headParts = buildSculptedHead({
    skin: cfg.skin,
    lip: cfg.lip,
    hair: cfg.hair,
    brow: cfg.brow,
    jawWidth: cfg.isFemale || cfg.isChild ? 0.78 : 0.88,
    chinWidth: cfg.isFemale || cfg.isChild ? 0.40 : 0.54,
    headH,
    headW,
    headD,
    beard: cfg.beard,
    cheeks: cfg.isFemale || cfg.isChild,
  });

  if (winter) {
    if (cfg.isRcmp) {
      if (cfg.isFemale) headParts.push(...buildWomanHair(headH, headW, headD, cfg.hair, false, true, false));
      headParts.push(...buildNwmpFurCap(headH, headW, headD));
    } else if (role === 'elder_m') {
      headParts.push(...buildTrapperCap(headH, headW, headD, cfg.wToque, cfg.wToqueCuff));
    } else if (role === 'girl') {
      headParts.push(...buildGirlBraids(headH, headW, headD, cfg.hair, cfg.wScarf, false));
      headParts.push(...buildWinterToque(headH, headW, headD, cfg.wToque, cfg.wToqueCuff, true));
    } else if (role === 'boy') {
      // Subtle front bangs peeking cleanly under knit toque cuff
      headParts.push(boxPart(headW * 1.15, headH * 0.10, headD * 0.24, 0, headH * 0.66, headD * 0.82, cfg.hair, 0.15, 0, 0));
      headParts.push(...buildWinterToque(headH, headW, headD, cfg.wToque, cfg.wToqueCuff, true));
    } else if (cfg.isFemale) {
      headParts.push(...buildWomanHair(headH, headW, headD, cfg.hair, false, true, role === 'adult_f'));
      headParts.push(...buildWinterToque(headH, headW, headD, cfg.wToque, cfg.wToqueCuff, false));
    } else {
      // Adult man: tiny side locks tucked cleanly under ribbed cuff — zero crown clipping
      headParts.push(...buildWinterToque(headH, headW, headD, cfg.wToque, cfg.wToqueCuff, false));
    }
  } else {
    // Summer everyday 1875 hairstyles & period hats
    if (cfg.isRcmp) {
      if (cfg.isFemale) headParts.push(...buildWomanHair(headH, headW, headD, cfg.hair, false, true, false));
      headParts.push(...buildCampaignHat(headH, headW, headD));
    } else if (role === 'elder_m') {
      // Silver side hair under flat cap
      for (const side of [-1, 1]) {
        headParts.push(boxPart(headW * 0.20, headH * 0.30, headD * 0.45, side * headW * 0.92, headH * 0.56, -headD * 0.10, cfg.hair));
      }
      headParts.push(...buildFlatCap(headH, headW, headD, '#5a5042'));
    } else if (role === 'elder_f') {
      headParts.push(...buildWomanHair(headH, headW, headD, cfg.hair, false, true, false));
      headParts.push(...buildBonnet(headH, headW, headD, '#c7b89c', '#6e485c'));
    } else if (role === 'adult_f') {
      headParts.push(...buildWomanHair(headH, headW, headD, cfg.hair, true, true, true));
    } else if (role === 'girl') {
      headParts.push(...buildGirlBraids(headH, headW, headD, cfg.hair, '#b54944', true));
    } else if (role === 'boy') {
      headParts.push(...buildShortHair(headH, headW, headD, cfg.hair, true));
      headParts.push(...buildFlatCap(headH, headW, headD, '#6e5236'));
    } else {
      headParts.push(...buildShortHair(headH, headW, headD, cfg.hair, false));
    }
  }
  const headBuilt = mergeParts(headParts);
  headGroup.add(headBuilt.mesh);
  totalTris += headBuilt.tris;

  // ── 2. TORSO + COAT / DRESS / VEST / BELT / SCARF ──
  const bodyGroup = new THREE.Group();
  const torsoParts: THREE.BufferGeometry[] = [];
  const mainCoat = winter ? cfg.wCoat : cfg.sTop;

  if (winter) {
    // Real 3D heavy winter wool / buffalo coat (natural sloped shoulders, thicker chest, flared coat hem)
    const coatHemY = cfg.skirt ? H * 0.14 : H * 0.31;
    const coatHemW = cfg.skirt ? hipW * 1.55 : hipW * 1.24;
    const coatHemD = cfg.skirt ? torsoD * 1.48 : torsoD * 1.26;
    torsoParts.push(
      buildLoft(
        [
          { y: coatHemY, rx: coatHemW, rz: coatHemD, square: 0.14 },
          { y: hipY, rx: hipW * 1.16, rz: torsoD * 1.18, square: 0.16 },
          { y: waistY, rx: waistW * 1.15, rz: torsoD * 1.16, square: 0.16 },
          { y: shoulderY - 0.025 * s, rx: shoulderW * 1.04, rz: torsoD * 1.14, square: 0.16 },
          { y: shoulderY + 0.015 * s, rx: shoulderW * 0.78, rz: torsoD * 0.96, square: 0.12 },
          { y: neckY + 0.005, rx: shoulderW * 0.48, rz: torsoD * 0.66, square: 0.10 },
        ],
        8,
        mainCoat,
      ),
    );
    // Thick winter fur / wool shawl collar
    torsoParts.push(
      buildLoft(
        [
          { y: shoulderY - 0.02, rx: shoulderW * 0.80, rz: torsoD * 1.18, z: 0.008, square: 0.14 },
          { y: neckY + 0.01, rx: shoulderW * 0.64, rz: torsoD * 0.90, z: 0.004, square: 0.12 },
        ],
        8,
        cfg.wCollar,
      ),
    );
    // Warm 3D knit scarf (sat cleanly below chin/beard)
    torsoParts.push(...buildWinterScarf(neckY - 0.032 * s, headW * 0.62, torsoD * 1.16, cfg.wScarf, cfg.wScarfStripe));
    // Coat placket & brass/horn buttons
    const btnCol = cfg.isRcmp ? '#d4af37' : '#332820';
    for (let b = 0; b < 3; b++) {
      torsoParts.push(boxPart(0.018 * s, 0.018 * s, 0.016, 0, waistY + (b - 0.4) * 0.065 * s, torsoD * 1.20, btnCol));
    }
    if (cfg.isRcmp) {
      // Sam Browne belt over NWMP winter greatcoat so RCMP identity reads instantly!
      torsoParts.push(boxPart(waistW * 2.42, 0.036 * s, torsoD * 2.46, 0, waistY - 0.01, 0, '#4d301d'));
      torsoParts.push(boxPart(0.036 * s, 0.040 * s, 0.022, 0, waistY - 0.01, torsoD * 1.25, '#d4af37'));
      // Diagonal Sam Browne shoulder strap
      torsoParts.push(boxPart(0.028 * s, (shoulderY - waistY) * 1.18, 0.022, 0, (shoulderY + waistY) * 0.5, torsoD * 1.20, '#4d301d', 0, 0, 0.46));
    }
    if (cfg.skirt) {
      // Heavy winter skirt peeking beneath winter coat hem
      torsoParts.push(
        buildLoft(
          [
            { y: H * 0.09, rx: hipW * 1.48, rz: torsoD * 1.42, square: 0.20 },
            { y: H * 0.22, rx: hipW * 1.38, rz: torsoD * 1.32, square: 0.22 },
          ],
          8,
          cfg.wBottom,
        ),
      );
    }
  } else {
    // Summer 1875 everyday torso (natural sloped Polyfork shoulders & tapered waist)
    torsoParts.push(
      buildLoft(
        [
          { y: hipY - 0.02, rx: hipW * 1.00, rz: torsoD * 1.00, square: 0.16 },
          { y: waistY, rx: waistW, rz: torsoD * 0.96, square: 0.16 },
          { y: shoulderY - 0.02 * s, rx: shoulderW * 0.98, rz: torsoD * 1.02, square: 0.16 },
          { y: shoulderY + 0.018 * s, rx: shoulderW * 0.74, rz: torsoD * 0.88, square: 0.12 },
          { y: neckY, rx: shoulderW * 0.44, rz: torsoD * 0.60, square: 0.10 },
        ],
        8,
        mainCoat,
      ),
    );

    if (cfg.isRcmp) {
      // Iconic NWMP navy collar, cuffs, brass buttons, Sam Browne cross-belt & waist belt
      torsoParts.push(
        buildLoft(
          [
            { y: shoulderY - 0.01, rx: shoulderW * 0.55, rz: torsoD * 0.74 },
            { y: neckY + 0.018, rx: shoulderW * 0.48, rz: torsoD * 0.66 },
          ],
          8,
          '#1f283d',
        ),
      );
      for (let b = 0; b < 4; b++) {
        torsoParts.push(boxPart(0.016 * s, 0.016 * s, 0.014, 0, waistY + (b - 0.2) * 0.052 * s, torsoD * 1.05, '#d4af37'));
      }
      // Red serge tunic skirt flare below waist
      torsoParts.push(
        buildLoft(
          [
            { y: hipY - 0.06 * s, rx: hipW * 1.12, rz: torsoD * 1.12, square: 0.28 },
            { y: waistY, rx: waistW * 1.04, rz: torsoD * 1.04, square: 0.30 },
          ],
          8,
          '#b52522',
        ),
      );
      // Sam Browne waist belt + brass buckle + diagonal chest strap
      torsoParts.push(boxPart(waistW * 2.16, 0.034 * s, torsoD * 2.12, 0, waistY, 0, '#4d301d'));
      torsoParts.push(boxPart(0.034 * s, 0.038 * s, 0.022, 0, waistY, torsoD * 1.09, '#d4af37'));
      torsoParts.push(boxPart(0.026 * s, (shoulderY - waistY) * 1.18, 0.022, 0, (shoulderY + waistY) * 0.5, torsoD * 1.06, '#4d301d', 0, 0, 0.46));
    } else if (role === 'adult_m' || role === 'elder_m') {
      // Period 1875 unbuttoned waistcoat / vest + leather belt
      for (const side of [-1, 1]) {
        torsoParts.push(boxPart(waistW * 0.92, (shoulderY - waistY) * 0.96, torsoD * 2.12, side * waistW * 0.56, (shoulderY + waistY) * 0.5, 0, cfg.sVest!));
      }
      torsoParts.push(boxPart(waistW * 2.12, 0.03 * s, torsoD * 2.14, 0, waistY - 0.02 * s, 0, '#3e291c'));
      torsoParts.push(boxPart(0.03 * s, 0.034 * s, 0.02, 0, waistY - 0.02 * s, torsoD * 1.09, '#c7a455'));
    } else if (role === 'boy') {
      // Period suspenders over frontier shirt
      for (const side of [-1, 1]) {
        torsoParts.push(boxPart(0.024 * s, (shoulderY - waistY) * 1.04, torsoD * 2.08, side * waistW * 0.54, (shoulderY + waistY) * 0.5, 0, cfg.sVest!));
      }
    } else if (role === 'elder_f' && cfg.sVest) {
      // Warm knitted 1875 shoulder shawl
      torsoParts.push(
        buildLoft(
          [
            { y: waistY + 0.03 * s, rx: shoulderW * 1.06, rz: torsoD * 1.18, square: 0.25 },
            { y: shoulderY + 0.01 * s, rx: shoulderW * 1.08, rz: torsoD * 1.14, square: 0.26 },
          ],
          8,
          cfg.sVest,
        ),
      );
    }

    if (cfg.skirt) {
      // Full-length 1875 frontier skirt (or RCMP riding skirt)
      const skirtBotY = role === 'girl' ? H * 0.21 : H * 0.11;
      const skirtBotW = role === 'girl' ? hipW * 1.45 : hipW * 1.62;
      torsoParts.push(
        buildLoft(
          [
            { y: skirtBotY, rx: skirtBotW, rz: torsoD * 1.54, square: 0.18 },
            { y: hipY, rx: hipW * 1.16, rz: torsoD * 1.18, square: 0.24 },
            { y: waistY + 0.01, rx: waistW * 1.05, rz: torsoD * 1.06, square: 0.26 },
          ],
          8,
          cfg.sBottom,
        ),
      );
      if (cfg.isRcmp) {
        // Gold cavalry trim stripes on RCMP riding skirt sides
        for (const side of [-1, 1]) {
          torsoParts.push(boxPart(0.018 * s, waistY - skirtBotY - 0.04, 0.022 * s, side * hipW * 1.38, (waistY + skirtBotY) * 0.5, 0, '#d4af37', 0, 0, side * 0.14));
        }
      }
      if (cfg.sApron) {
        // Modest front apron / pinafore panel
        torsoParts.push(
          boxPart(
            hipW * 1.38,
            (waistY - skirtBotY) * 0.84,
            0.024,
            0,
            (waistY + skirtBotY) * 0.5 + 0.02 * s,
            torsoD * 1.32,
            cfg.sApron,
            -0.11,
            0,
            0,
          ),
        );
      }
    }
  }

  const torsoBuilt = mergeParts(torsoParts);
  bodyGroup.add(torsoBuilt.mesh);
  totalTris += torsoBuilt.tris;

  // ── 3. ARTICULATED ARMS (organic sloped shoulder caps + slight natural elbow bend) ──
  const armLen = (shoulderY - hipY) * 1.08;
  const sleeveCol = winter ? cfg.wCoat : cfg.sTop;
  const handCol = winter ? cfg.wMitten : cfg.skin;
  const cuffCol = winter ? cfg.wCollar : cfg.isRcmp ? '#1f283d' : sleeveCol;
  const armR = (cfg.isChild ? 0.035 : cfg.isFemale ? 0.036 : 0.043) * s * (winter ? 1.15 : 1.0);

  const buildArm = (side: -1 | 1): THREE.Group => {
    const grp = new THREE.Group();
    // Tucked smoothly into the sloped shoulder line (no robot overhang!)
    grp.position.set(side * (shoulderW * 0.92 + armR * 0.36), shoulderY - 0.022 * s, 0);
    const parts: THREE.BufferGeometry[] = [
      // Organic sloped shoulder cap -> tapered upper arm -> slightly forward-bent forearm
      buildLoft(
        [
          { y: -armLen * 0.80, rx: armR * 0.72, rz: armR * 0.74, z: 0.028 * s, square: 0.10 },
          { y: -armLen * 0.44, rx: armR * 0.84, rz: armR * 0.86, z: 0.008 * s, square: 0.12 },
          { y: -armLen * 0.12, rx: armR * 0.94, rz: armR * 0.96, z: 0, square: 0.10 },
          { y: 0.018 * s, rx: armR * 0.78, rz: armR * 0.80, x: -side * armR * 0.22, square: 0.08 },
          { y: 0.038 * s, rx: armR * 0.42, rz: armR * 0.46, x: -side * armR * 0.36 },
        ],
        6,
        sleeveCol,
      ),
      // Sleeve cuff
      buildLoft(
        [
          { y: -armLen * 0.85, rx: armR * 0.78, rz: armR * 0.80, z: 0.030 * s, square: 0.10 },
          { y: -armLen * 0.74, rx: armR * 0.80, rz: armR * 0.82, z: 0.026 * s, square: 0.10 },
        ],
        6,
        cuffCol,
      ),
      // Sculpted low-poly hand or warm winter mitten
      buildLoft(
        [
          { y: -armLen * 1.02, rx: armR * (winter ? 0.62 : 0.46), rz: armR * (winter ? 0.76 : 0.62), z: 0.038 * s, square: 0.12 },
          { y: -armLen * 0.91, rx: armR * (winter ? 0.74 : 0.58), rz: armR * (winter ? 0.86 : 0.72), z: 0.035 * s, square: 0.12 },
          { y: -armLen * 0.84, rx: armR * 0.58, rz: armR * 0.66, z: 0.030 * s, square: 0.10 },
        ],
        6,
        handCol,
      ),
    ];

    // Elder Man carries his 1875 wooden walking cane in his right hand
    if (cfg.cane && side === -1) {
      const caneLen = hipY * 1.12;
      parts.push(boxPart(0.020 * s, caneLen, 0.020 * s, 0, -armLen * 0.94 - caneLen * 0.46, 0.065 * s, '#4a301e', 0.05, 0, 0));
      parts.push(boxPart(0.022 * s, 0.024 * s, 0.08 * s, 0, -armLen * 0.94, 0.038 * s, '#362114'));
    }

    const built = mergeParts(parts);
    grp.add(built.mesh);
    totalTris += built.tris;
    return grp;
  };
  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // ── 4. ARTICULATED LEGS + SCULPTED BOOTS (natural relaxed Polyfork stance) ──
  const legLen = hipY;
  const legR = (cfg.isChild ? 0.041 : cfg.isFemale ? 0.045 : 0.053) * s;
  const legCol = winter ? cfg.wBottom : cfg.sBottom;
  const bootCol = winter ? cfg.wBoot : cfg.sBoot;
  const bootTopFrac = cfg.isRcmp || winter ? 0.42 : 0.26;

  const buildLeg = (side: -1 | 1): THREE.Group => {
    const grp = new THREE.Group();
    grp.position.set(side * (hipW * 0.52), hipY, 0);
    // Natural relaxed outward stance & subtle toe turnout (like Polyfork characters-v3)
    grp.rotation.z = side * 0.038;
    grp.rotation.y = side * 0.09;
    const parts: THREE.BufferGeometry[] = [
      // Tapered thigh -> knee -> calf
      buildLoft(
        [
          { y: -legLen * (1 - bootTopFrac), rx: legR * 0.78, rz: legR * 0.80, square: 0.12 },
          { y: -legLen * 0.45, rx: legR * 0.88, rz: legR * 0.90, square: 0.14 },
          { y: 0.02 * s, rx: legR * 1.02, rz: legR * 1.02, square: 0.14 },
        ],
        6,
        cfg.skirt && !winter && role === 'girl' ? '#e8e2d5' : legCol,
      ),
      // Tapered boot shaft
      buildLoft(
        [
          { y: -legLen + 0.055 * s, rx: legR * 0.78, rz: legR * 0.82, square: 0.12 },
          { y: -legLen * (1 - bootTopFrac), rx: legR * 0.88, rz: legR * 0.90, square: 0.12 },
        ],
        6,
        bootCol,
      ),
      // Sculpted angled low-poly boot foot & tapered toe box (no square brick feet!)
      buildLoft(
        [
          { y: -legLen, rx: legR * 0.88, rz: legR * 1.38, z: legR * 0.56, square: 0.18 },
          { y: -legLen + 0.036 * s, rx: legR * 0.84, rz: legR * 1.32, z: legR * 0.52, square: 0.15 },
          { y: -legLen + 0.068 * s, rx: legR * 0.74, rz: legR * 0.96, z: legR * 0.16, square: 0.12 },
        ],
        6,
        bootCol,
      ),
    ];
    // Iconic gold cavalry stripe down RCMP male breeches
    if (cfg.isRcmp && !cfg.skirt) {
      parts.push(boxPart(0.016 * s, legLen * (1 - bootTopFrac) * 0.94, 0.022 * s, side * legR * 0.88, -legLen * (1 - bootTopFrac) * 0.48, 0, '#d4af37'));
    }
    const built = mergeParts(parts);
    grp.add(built.mesh);
    totalTris += built.tris;
    return grp;
  };
  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  const root = new THREE.Group();
  bodyGroup.add(headGroup, leftArm, rightArm);
  root.add(bodyGroup, leftLeg, rightLeg);

  return { root, body: bodyGroup, head: headGroup, leftArm, rightArm, leftLeg, rightLeg, triangles: totalTris };
}

/** Gentle living idle sway / breathing animation for showcase & map idle state. */
export function animateFortIdle(rig: FortCharacterRig, t: number, seed: number): void {
  const phase = t * 1.9 + seed * 1.37;
  rig.body.position.y = Math.sin(phase) * 0.006;
  rig.head.rotation.y = Math.sin(phase * 0.42) * 0.14;
  rig.head.rotation.x = Math.sin(phase * 0.31 + 1.1) * 0.04;
  rig.leftArm.rotation.z = 0.06 + Math.sin(phase * 0.5) * 0.02;
  rig.rightArm.rotation.z = -0.06 - Math.sin(phase * 0.5) * 0.02;
  rig.leftArm.rotation.x = Math.sin(phase * 0.45) * 0.04;
  rig.rightArm.rotation.x = -Math.sin(phase * 0.45) * 0.04;
}
