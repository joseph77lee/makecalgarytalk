/**
 * Hand-sculpted low-poly 3D prototype of the 1875 Calgary Fort Era Adult Man,
 * faithfully modelled from `docs/references/3d-turnarounds/fort-era-summer/adult_man_front.jpg`.
 *
 * Uses continuous anatomical cross-section lofting (`loftRings`) with subtle per-triangle
 * facet shading (`flatShading: true`) rather than primitive boxes/cylinders, plus a clean
 * 2-segment articulated hierarchy supporting `apose`, `idle`, and `walk` animation modes.
 *
 * Budget: ~1,900–2,400 triangles, 1 shared matte MeshStandardMaterial, 0 KB download.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type FortManPoseMode = 'apose' | 'idle' | 'walk';

export interface FortAdultManRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  foreArmL: THREE.Group;
  armR: THREE.Group;
  foreArmR: THREE.Group;
  legL: THREE.Group;
  shinL: THREE.Group;
  legR: THREE.Group;
  shinR: THREE.Group;
  triangles: number;
  dispose: () => void;
}

// Exact palette sampled from `adult_man_front.jpg`
const PAL = {
  skin: '#dfb18f',
  skinWarm: '#d39f7b',
  skinShadow: '#bd8765',
  lip: '#b67861',
  sclera: '#efe9e2',
  iris: '#231710',
  hair: '#3e2c21',
  hairDark: '#2f2118',
  beard: '#3a281e',
  shirt: '#e6dfd0',
  shirtShadow: '#cfc6b4',
  vest: '#7b583b',
  vestDark: '#63442c',
  button: '#3b281a',
  trousers: '#4d5761',
  trousersDark: '#3c454e',
  boot: '#694a33',
  bootDark: '#523825',
  sole: '#2c221c',
};

// Deterministic hash for subtle handcrafted low-poly facet brightness variation
function hashTri(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Converts any BufferGeometry to non-indexed with baked vertex colors & subtle per-facet shading. */
function paintFaceted(
  raw: THREE.BufferGeometry,
  hex: string,
  jitter = 0.045,
  verticalAO?: { minY: number; maxY: number; bottomMul: number; topMul: number },
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position') g.deleteAttribute(k);
  }
  const pos = g.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const base = new THREE.Color(hex);
  const col = new Float32Array(n * 3);

  for (let i = 0; i < n; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    let mul = 1 + (hashTri(cx, cy, cz) * 2 - 1) * jitter;
    if (verticalAO) {
      const t = Math.max(0, Math.min(1, (cy - verticalAO.minY) / Math.max(1e-4, verticalAO.maxY - verticalAO.minY)));
      mul *= verticalAO.bottomMul + (verticalAO.topMul - verticalAO.bottomMul) * t;
    }
    const r = Math.min(1, Math.max(0, base.r * mul));
    const gr = Math.min(1, Math.max(0, base.g * mul));
    const b = Math.min(1, Math.max(0, base.b * mul));
    for (let k = 0; k < 3; k++) {
      col[(i + k) * 3] = r;
      col[(i + k) * 3 + 1] = gr;
      col[(i + k) * 3 + 2] = b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

interface RingSpec {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
  /** Optional custom radial profile modifier around angle theta (0 = +Z front, PI/2 = +X right, PI = -Z back). */
  shape?: (theta: number, rx: number, rz: number) => [number, number];
}

/**
 * Lofts a closed organic low-poly tube through anatomical cross-section rings.
 * Produces clean faceted silhouettes with crisp anatomical contours (never rigid cylinders).
 */
function loftRings(
  rings: RingSpec[],
  segments: number,
  capBottom = true,
  capTop = true,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const pts: [number, number, number][][] = rings.map((r) => {
    const ringPts: [number, number, number][] = [];
    const cx = r.cx ?? 0;
    const cz = r.cz ?? 0;
    for (let s = 0; s < segments; s++) {
      const theta = (s / segments) * Math.PI * 2;
      let px: number;
      let pz: number;
      if (r.shape) {
        [px, pz] = r.shape(theta, r.rx, r.rz);
      } else {
        px = Math.sin(theta) * r.rx;
        pz = Math.cos(theta) * r.rz;
      }
      ringPts.push([cx + px, r.y, cz + pz]);
    }
    return ringPts;
  });

  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let r = 0; r < pts.length - 1; r++) {
    const aRing = pts[r];
    const bRing = pts[r + 1];
    for (let s = 0; s < segments; s++) {
      const sn = (s + 1) % segments;
      // Outward CCW winding when viewed from outside (+Z is theta=0, +X is theta=PI/2)
      pushTri(aRing[s], aRing[sn], bRing[sn]);
      pushTri(aRing[s], bRing[sn], bRing[s]);
    }
  }

  if (capBottom && pts.length > 0) {
    const bRing = pts[0];
    const r0 = rings[0];
    const c: [number, number, number] = [r0.cx ?? 0, r0.y, r0.cz ?? 0];
    for (let s = 0; s < segments; s++) {
      const sn = (s + 1) % segments;
      pushTri(c, bRing[sn], bRing[s]);
    }
  }
  if (capTop && pts.length > 0) {
    const tRing = pts[pts.length - 1];
    const rn = rings[rings.length - 1];
    const c: [number, number, number] = [rn.cx ?? 0, rn.y, rn.cz ?? 0];
    for (let s = 0; s < segments; s++) {
      const sn = (s + 1) % segments;
      pushTri(c, tRing[s], tRing[sn]);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  return geom;
}

function joinParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('Failed to merge low-poly character parts');
  merged.computeVertexNormals();
  return merged;
}

// --- Sculpted Body Part Builders (in real human meters ~1.76m tall, then scaled to 1.10m) --------

function buildHeadGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Neck (clean anatomical taper)
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.055, rx: 0.064, rz: 0.062, cz: -0.004 },
          { y: -0.02, rx: 0.056, rz: 0.056, cz: -0.003 },
          { y: 0.025, rx: 0.054, rz: 0.056, cz: -0.002 },
        ],
        10,
      ),
      PAL.skinWarm,
      0.035,
      { minY: -0.055, maxY: 0.025, bottomMul: 0.88, topMul: 1.0 },
    ),
  );

  // 2. Sculpted masculine cranium & face (square jaw, cheekbones, recessed brow/eyes, broad forehead)
  const faceShape = (eyeDepth: number, cheekFlare: number, jawSquare: number) => (theta: number, rx: number, rz: number): [number, number] => {
    const sx = Math.sin(theta);
    const cz = Math.cos(theta);
    let x = sx * rx;
    let z = cz * rz;
    // Slight masculine jaw/cheek squaring
    if (jawSquare > 0 && cz > -0.2) {
      x *= 1 + jawSquare * Math.pow(Math.abs(sx * cz), 1.2);
    }
    if (cheekFlare > 0 && cz > 0.1) {
      const cheek = Math.exp(-Math.pow((Math.abs(theta) - 0.85) / 0.45, 2));
      x *= 1 + cheekFlare * cheek;
      z += cheekFlare * 0.015 * cheek;
    }
    if (eyeDepth > 0 && cz > 0.45) {
      // Subtle twin eye-socket recess while keeping central nose bridge proud
      const eyeL = Math.exp(-Math.pow((theta - 0.38) / 0.24, 2));
      const eyeR = Math.exp(-Math.pow((theta - (Math.PI * 2 - 0.38)) / 0.24, 2));
      z -= eyeDepth * (eyeL + eyeR);
    }
    return [x, z];
  };

  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: 0.012, rx: 0.044, rz: 0.054, cz: 0.012, shape: faceShape(0, 0, 0.14) }, // Chin base
          { y: 0.044, rx: 0.068, rz: 0.078, cz: 0.006, shape: faceShape(0, 0, 0.18) }, // Jawline
          { y: 0.088, rx: 0.076, rz: 0.088, cz: 0.002, shape: faceShape(0, 0.06, 0.08) }, // Mouth / lower cheeks
          { y: 0.126, rx: 0.08, rz: 0.092, cz: 0.0, shape: faceShape(0.004, 0.08, 0.04) }, // Cheekbones
          { y: 0.156, rx: 0.079, rz: 0.091, cz: -0.002, shape: faceShape(0.012, 0.02, 0.02) }, // Eye sockets
          { y: 0.182, rx: 0.081, rz: 0.094, cz: -0.001, shape: faceShape(-0.004, 0.03, 0.06) }, // Brow ridge
          { y: 0.218, rx: 0.082, rz: 0.096, cz: -0.006 }, // Upper forehead
          { y: 0.246, rx: 0.07, rz: 0.084, cz: -0.01 }, // Upper cranium
          { y: 0.262, rx: 0.042, rz: 0.052, cz: -0.01 }, // Crown
        ],
        12,
      ),
      PAL.skin,
      0.035,
      { minY: 0.012, maxY: 0.262, bottomMul: 0.92, topMul: 1.02 },
    ),
  );

  // 3. Sculpted Nose (bridge + tip + nostrils)
  const nose = loftRings(
    [
      { y: 0.112, rx: 0.016, rz: 0.013, cz: 0.095 },
      { y: 0.122, rx: 0.013, rz: 0.018, cz: 0.098 },
      { y: 0.145, rx: 0.01, rz: 0.013, cz: 0.092 },
      { y: 0.172, rx: 0.011, rz: 0.008, cz: 0.089 },
    ],
    6,
  );
  parts.push(paintFaceted(nose, PAL.skinWarm, 0.03));

  // 4. Sculpted Ears (left & right)
  for (const side of [-1, 1]) {
    const ear = new THREE.BoxGeometry(0.016, 0.046, 0.026, 1, 2, 1);
    ear.rotateY(side * -0.25);
    ear.rotateZ(side * -0.08);
    ear.translate(side * 0.083, 0.142, -0.006);
    parts.push(paintFaceted(ear, PAL.skinWarm, 0.03));
  }

  // 5. Realistic Almond Eyes + Eyebrows (matching `adult_man_front.jpg`)
  for (const side of [-1, 1]) {
    const ex = side * 0.031;
    // Sclera wedge
    const sclera = new THREE.BoxGeometry(0.025, 0.011, 0.008);
    sclera.rotateY(side * 0.18);
    sclera.translate(ex, 0.156, 0.083);
    parts.push(paintFaceted(sclera, PAL.sclera, 0.01));

    // Dark iris / pupil
    const iris = new THREE.BoxGeometry(0.011, 0.0105, 0.009);
    iris.rotateY(side * 0.18);
    iris.translate(ex * 0.98, 0.156, 0.085);
    parts.push(paintFaceted(iris, PAL.iris, 0.01));

    // Upper lash rim
    const lid = new THREE.BoxGeometry(0.027, 0.004, 0.01);
    lid.rotateY(side * 0.18);
    lid.translate(ex, 0.163, 0.084);
    parts.push(paintFaceted(lid, PAL.hairDark, 0.01));

    // Sculpted thick dark-brown eyebrow
    const brow = new THREE.BoxGeometry(0.034, 0.011, 0.013);
    brow.rotateZ(side * -0.06);
    brow.rotateY(side * 0.18);
    brow.translate(ex * 1.04, 0.178, 0.088);
    parts.push(paintFaceted(brow, PAL.hair, 0.03));
  }

  // 6. Sculpted Trimmed Full Beard & Mustache + Calm Closed Mouth
  const beardWrap = loftRings(
    [
      { y: 0.006, rx: 0.048, rz: 0.06, cz: 0.016, shape: faceShape(0, 0, 0.16) },
      { y: 0.036, rx: 0.072, rz: 0.084, cz: 0.012, shape: faceShape(0, 0, 0.2) },
      { y: 0.072, rx: 0.078, rz: 0.091, cz: 0.007, shape: faceShape(0, 0.02, 0.14) },
      { y: 0.096, rx: 0.079, rz: 0.078, cz: -0.006 }, // Tapers below cheekbones at sides
    ],
    12,
  );
  // Clip back of beard behind ears so it only wraps jaw/chin/sideburns cleanly
  const bPos = beardWrap.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const z = bPos.getZ(i);
    const y = bPos.getY(i);
    if (z < -0.015) bPos.setZ(i, -0.015);
    if (y > 0.076 && z > 0.055 && Math.abs(bPos.getX(i)) < 0.034) {
      // Lower around mouth opening so lips sit cleanly between mustache and beard
      bPos.setY(i, 0.074);
    }
  }
  parts.push(paintFaceted(beardWrap, PAL.beard, 0.05, { minY: 0.006, maxY: 0.096, bottomMul: 0.85, topMul: 1.04 }));

  // Mustache (angled neatly over upper lip)
  for (const side of [-1, 1]) {
    const stache = new THREE.BoxGeometry(0.034, 0.014, 0.018);
    stache.rotateZ(side * -0.18);
    stache.rotateY(side * 0.22);
    stache.translate(side * 0.016, 0.095, 0.088);
    parts.push(paintFaceted(stache, PAL.beard, 0.04));
  }

  // Closed calm lower lip nestled inside beard
  const lip = new THREE.BoxGeometry(0.034, 0.009, 0.014);
  lip.translate(0, 0.082, 0.091);
  parts.push(paintFaceted(lip, PAL.lip, 0.02));

  // 7. Sculpted Side-Part Low-Poly Hair (clean side-part wave, full sculpted back down to nape)
  const hairCap = loftRings(
    [
      { y: 0.068, rx: 0.068, rz: 0.082, cz: -0.022 }, // Lower back nape hairline
      { y: 0.118, rx: 0.08, rz: 0.094, cz: -0.016 }, // Occipital back
      { y: 0.175, rx: 0.086, rz: 0.101, cz: -0.01 }, // Temples & back
      { y: 0.222, rx: 0.089, rz: 0.105, cz: -0.006 }, // Forehead hairline
      { y: 0.258, rx: 0.078, rz: 0.093, cz: -0.008 }, // Upper volume
      { y: 0.278, rx: 0.046, rz: 0.058, cz: -0.008 }, // Crown peak
    ],
    12,
  );
  // Keep front forehead clear while letting back & sides wrap naturally down to the nape
  const hPos = hairCap.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i++) {
    const x = hPos.getX(i);
    const y = hPos.getY(i);
    const z = hPos.getZ(i);
    if (z > 0.005 && y < 0.222) {
      // Lift front vertices up above the forehead; taper smoothly around ears (z ~ 0)
      const frontBlend = Math.min(1, (z - 0.005) / 0.04);
      const targetY = (x > 0.025 ? 0.214 : 0.222) * frontBlend + 0.155 * (1 - frontBlend);
      if (y < targetY) hPos.setY(i, targetY);
      if (z > 0.086) hPos.setZ(i, 0.086);
    }
    if (y > 0.225 && x < 0.035 && z > 0) {
      hPos.setY(i, y + 0.011);
      hPos.setZ(i, z + 0.006);
    }
  }
  parts.push(paintFaceted(hairCap, PAL.hair, 0.055, { minY: 0.14, maxY: 0.285, bottomMul: 0.84, topMul: 1.08 }));

  // Side-part swept front crest wedge (distinctive silhouette from `adult_man_front.jpg`)
  const crest = new THREE.BoxGeometry(0.092, 0.034, 0.076, 2, 1, 2);
  crest.rotateZ(-0.12);
  crest.translate(-0.012, 0.254, 0.026);
  parts.push(paintFaceted(crest, PAL.hair, 0.05));

  // Tapered sideburns connecting hair smoothly to beard
  for (const side of [-1, 1]) {
    const burn = new THREE.BoxGeometry(0.016, 0.086, 0.038);
    burn.translate(side * 0.079, 0.155, 0.004);
    parts.push(paintFaceted(burn, PAL.hairDark, 0.04));
  }

  return joinParts(parts);
}

function buildTorsoGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Torso shape helper: athletic broad chest with slightly flattened front/back
  const torsoShape = (theta: number, rx: number, rz: number): [number, number] => {
    const sx = Math.sin(theta);
    const cz = Math.cos(theta);
    // Superellipse-like torso cross section (broader shoulders/ribcage, flat chest/back)
    const signX = sx >= 0 ? 1 : -1;
    const signZ = cz >= 0 ? 1 : -1;
    const x = signX * Math.pow(Math.abs(sx), 0.84) * rx;
    const z = signZ * Math.pow(Math.abs(cz), 0.88) * rz;
    return [x, z];
  };

  // 1. Cream Frontier Cotton Shirt base (sits cleanly inside vest except at upper chest V & shoulder yoke)
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: 0.0, rx: 0.15, rz: 0.098, shape: torsoShape },
          { y: 0.18, rx: 0.156, rz: 0.104, shape: torsoShape },
          { y: 0.34, rx: 0.182, rz: 0.114, shape: torsoShape },
          { y: 0.445, rx: 0.198, rz: 0.112, shape: torsoShape }, // Smooth shoulder yoke
          { y: 0.495, rx: 0.145, rz: 0.086, shape: torsoShape }, // Trapezius slope
          { y: 0.525, rx: 0.072, rz: 0.068, cz: -0.003 }, // Collar base
        ],
        14,
      ),
      PAL.shirt,
      0.035,
      { minY: 0, maxY: 0.53, bottomMul: 0.94, topMul: 1.03 },
    ),
  );

  // Shirt V-neck open skin chest triangle (sits cleanly proud of shirt at throat)
  const vSkin = new THREE.ConeGeometry(0.044, 0.095, 4);
  vSkin.rotateX(Math.PI);
  vSkin.scale(1.0, 1.0, 0.28);
  vSkin.translate(0, 0.482, 0.092);
  parts.push(paintFaceted(vSkin, PAL.skinWarm, 0.02));

  // Continuous tailored folded shirt collar ring + twin pointed front collar tips
  const collarBand = loftRings(
    [
      { y: 0.502, rx: 0.084, rz: 0.078, cz: -0.004 },
      { y: 0.542, rx: 0.074, rz: 0.071, cz: -0.004 },
    ],
    10,
    false,
    false,
  );
  // Open the front center of the collar band cleanly around the V-neck throat
  const cPos = collarBand.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    if (cPos.getZ(i) > 0.045 && Math.abs(cPos.getX(i)) < 0.035) {
      cPos.setY(i, 0.492);
    }
  }
  parts.push(paintFaceted(collarBand, PAL.shirt, 0.03));

  for (const side of [-1, 1]) {
    const tip = new THREE.BoxGeometry(0.048, 0.046, 0.016);
    tip.rotateZ(side * -0.45);
    tip.rotateY(side * 0.32);
    tip.translate(side * 0.052, 0.498, 0.072);
    parts.push(paintFaceted(tip, PAL.shirt, 0.03));
  }

  // 2. Fitted Brown Wool/Leather Frontier Vest — cleanly envelops torso with ZERO shirt z-fighting!
  const vest = loftRings(
    [
      { y: -0.022, rx: 0.168, rz: 0.114, shape: torsoShape }, // Waist hem
      { y: 0.07, rx: 0.17, rz: 0.118, shape: torsoShape },
      { y: 0.19, rx: 0.175, rz: 0.123, shape: torsoShape }, // Ribcage
      { y: 0.34, rx: 0.198, rz: 0.132, shape: torsoShape }, // Chest (cleanly proud of shirt!)
      { y: 0.45, rx: 0.192, rz: 0.125, shape: torsoShape }, // Upper chest / back yoke
      { y: 0.502, rx: 0.148, rz: 0.098, shape: torsoShape }, // Shoulder straps
    ],
    14,
  );
  // Carve a crisp, clean V-neck opening on the front upper chest ONLY (leaving shoulder straps & back 100% solid!)
  const vPos = vest.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < vPos.count; i++) {
    const x = vPos.getX(i);
    const y = vPos.getY(i);
    const z = vPos.getZ(i);
    if (z > 0.02 && y > 0.33 && Math.abs(x) < 0.095) {
      const vFactor = 1 - Math.abs(x) / 0.095;
      const dropY = 0.34 + (1 - vFactor) * 0.15;
      if (y > dropY) {
        vPos.setY(i, dropY);
        vPos.setZ(i, Math.min(z, 0.11));
      }
    }
    if (z > 0.03 && y < 0.02 && Math.abs(x) < 0.048) {
      // Classic waistcoat bottom front inverted-V notch
      vPos.setY(i, y + 0.03 * (1 - Math.abs(x) / 0.048));
    }
  }
  parts.push(paintFaceted(vest, PAL.vest, 0.055, { minY: -0.022, maxY: 0.502, bottomMul: 0.88, topMul: 1.05 }));

  // Center front button placket strip + 4 small dark-brown buttons
  const placket = new THREE.BoxGeometry(0.014, 0.32, 0.012);
  placket.translate(0, 0.17, 0.129);
  parts.push(paintFaceted(placket, PAL.vestDark, 0.02));

  for (let b = 0; b < 4; b++) {
    const btn = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6);
    btn.rotateX(Math.PI / 2);
    btn.translate(0, 0.072 + b * 0.072, 0.135);
    parts.push(paintFaceted(btn, PAL.button, 0.02));
  }

  // 2 Crisp Angled Welt Vest Pockets (front left & right)
  for (const side of [-1, 1]) {
    const pocket = new THREE.BoxGeometry(0.068, 0.014, 0.014);
    pocket.rotateZ(side * 0.12);
    pocket.rotateY(side * 0.24);
    pocket.translate(side * 0.098, 0.098, 0.118);
    parts.push(paintFaceted(pocket, PAL.vestDark, 0.03));
  }

  // Back waist cinch strap on vest (authentic 1875 waistcoat back detail!)
  const backStrap = new THREE.BoxGeometry(0.16, 0.022, 0.014);
  backStrap.translate(0, 0.095, -0.122);
  parts.push(paintFaceted(backStrap, PAL.vestDark, 0.03));

  const buckle = new THREE.BoxGeometry(0.024, 0.028, 0.018);
  buckle.translate(0, 0.095, -0.125);
  parts.push(paintFaceted(buckle, PAL.button, 0.02));

  return joinParts(parts);
}

function buildHipsGeometry(): THREE.BufferGeometry {
  const torsoShape = (theta: number, rx: number, rz: number): [number, number] => {
    const sx = Math.sin(theta);
    const cz = Math.cos(theta);
    return [
      (sx >= 0 ? 1 : -1) * Math.pow(Math.abs(sx), 0.85) * rx,
      (cz >= 0 ? 1 : -1) * Math.pow(Math.abs(cz), 0.88) * rz,
    ];
  };
  const pelvis = loftRings(
    [
      { y: -0.135, rx: 0.162, rz: 0.106, shape: torsoShape },
      { y: -0.055, rx: 0.174, rz: 0.114, shape: torsoShape },
      { y: 0.035, rx: 0.164, rz: 0.108, shape: torsoShape },
    ],
    12,
  );
  return paintFaceted(pelvis, PAL.trousers, 0.05, { minY: -0.135, maxY: 0.035, bottomMul: 0.9, topMul: 1.02 });
}

function buildUpperArmGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Rolled-up cream shirt sleeve with smooth domed deltoid cap (origin at shoulder joint y = 0)
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.275, rx: 0.054, rz: 0.054 }, // Just above cuff
          { y: -0.165, rx: 0.062, rz: 0.064 }, // Mid sleeve
          { y: -0.045, rx: 0.072, rz: 0.074 }, // Deltoid fullness
          { y: 0.02, rx: 0.064, rz: 0.066 }, // Rounded upper deltoid
          { y: 0.056, rx: 0.042, rz: 0.046 }, // Smooth shoulder dome
          { y: 0.072, rx: 0.016, rz: 0.02 }, // Dome apex (no flat step!)
        ],
        10,
      ),
      PAL.shirt,
      0.045,
      { minY: -0.28, maxY: 0.072, bottomMul: 0.92, topMul: 1.04 },
    ),
  );

  // Distinct rolled shirt cuff band at elbow
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.295, rx: 0.061, rz: 0.061 },
          { y: -0.255, rx: 0.062, rz: 0.062 },
        ],
        10,
      ),
      PAL.shirtShadow,
      0.04,
    ),
  );

  return joinParts(parts);
}

function buildForeArmAndHandGeometry(side: -1 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Muscular tanned forearm loft (origin at elbow y = 0, wrist at y = -0.26)
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.265, rx: 0.034, rz: 0.038 }, // Wrist
          { y: -0.17, rx: 0.042, rz: 0.044 }, // Mid forearm
          { y: -0.055, rx: 0.051, rz: 0.052 }, // Upper forearm (brachioradialis)
          { y: 0.015, rx: 0.046, rz: 0.048 }, // Elbow core
        ],
        10,
      ),
      PAL.skin,
      0.04,
      { minY: -0.265, maxY: 0.015, bottomMul: 0.95, topMul: 1.02 },
    ),
  );

  // Sculpted palm (facing inward toward body, thin along X, broad along Z)
  const palm = loftRings(
    [
      { y: -0.355, rx: 0.016, rz: 0.046 }, // Knuckles
      { y: -0.305, rx: 0.02, rz: 0.048 }, // Mid palm
      { y: -0.262, rx: 0.026, rz: 0.038 }, // Wrist join
    ],
    8,
  );
  parts.push(paintFaceted(palm, PAL.skin, 0.035));

  // 5 Individually Separated Straight Fingers (palm facing inward: thumb toward +Z front, 4 fingers spread in Z)
  const fingerSpecs: { z: number; len: number; r: number; tiltZ: number; tiltX: number }[] = [
    { z: 0.038, len: 0.072, r: 0.0085, tiltZ: 0.05, tiltX: -0.18 }, // Index
    { z: 0.013, len: 0.08, r: 0.0088, tiltZ: 0.02, tiltX: -0.04 }, // Middle
    { z: -0.013, len: 0.075, r: 0.0084, tiltZ: 0.02, tiltX: 0.08 }, // Ring
    { z: -0.038, len: 0.06, r: 0.0074, tiltZ: 0.04, tiltX: 0.22 }, // Pinky
  ];
  for (const f of fingerSpecs) {
    const fg = new THREE.CylinderGeometry(f.r * 0.72, f.r, f.len, 5);
    fg.translate(0, -f.len / 2, 0);
    fg.rotateX(f.tiltX);
    fg.rotateZ(side * -f.tiltZ);
    fg.translate(0, -0.35, f.z);
    parts.push(paintFaceted(fg, PAL.skinWarm, 0.03));
  }

  // Separated Thumb (angled forward +Z and slightly inward toward body)
  const thumb = new THREE.CylinderGeometry(0.0085, 0.011, 0.062, 5);
  thumb.translate(0, -0.031, 0);
  thumb.rotateX(-0.58);
  thumb.rotateZ(side * -0.16);
  thumb.translate(side * -0.004, -0.305, 0.042);
  parts.push(paintFaceted(thumb, PAL.skinWarm, 0.03));

  return joinParts(parts);
}

function buildThighGeometry(): THREE.BufferGeometry {
  // Tailored dark slate-grey work trousers thigh (origin at hip joint y = 0, knee at y = -0.43)
  const thigh = loftRings(
    [
      { y: -0.435, rx: 0.072, rz: 0.076 }, // Knee
      { y: -0.27, rx: 0.086, rz: 0.092 }, // Mid thigh
      { y: -0.08, rx: 0.096, rz: 0.104 }, // Upper thigh
      { y: 0.04, rx: 0.086, rz: 0.092 }, // Hip socket blend
    ],
    10,
  );
  return paintFaceted(thigh, PAL.trousers, 0.05, { minY: -0.435, maxY: 0.04, bottomMul: 0.9, topMul: 1.03 });
}

function buildShinAndBootGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Upper shin trouser leg tucked neatly into mid-calf leather boot (origin at knee y = 0, floor at y = -0.46)
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.175, rx: 0.066, rz: 0.068 }, // Tucked into boot top
          { y: -0.075, rx: 0.074, rz: 0.078 }, // Upper calf
          { y: 0.025, rx: 0.068, rz: 0.072 }, // Knee blend
        ],
        10,
      ),
      PAL.trousers,
      0.05,
    ),
  );

  // Sturdy mid-calf brown leather frontier boot shaft + rim
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.415, rx: 0.058, rz: 0.068, cz: 0.008 }, // Ankle
          { y: -0.295, rx: 0.068, rz: 0.072, cz: 0.002 }, // Mid shaft
          { y: -0.155, rx: 0.076, rz: 0.078, cz: 0.0 }, // Boot top collar
        ],
        10,
      ),
      PAL.boot,
      0.055,
      { minY: -0.415, maxY: -0.155, bottomMul: 0.88, topMul: 1.05 },
    ),
  );

  // Subtle boot top lip rim
  parts.push(
    paintFaceted(
      loftRings(
        [
          { y: -0.172, rx: 0.078, rz: 0.08 },
          { y: -0.152, rx: 0.079, rz: 0.081 },
        ],
        10,
      ),
      PAL.bootDark,
      0.04,
    ),
  );

  // Sculpted boot foot / vamp / toe box (pointing straight forward +Z)
  const foot = loftRings(
    [
      { y: -0.442, rx: 0.064, rz: 0.132, cz: 0.052 }, // Foot base
      { y: -0.412, rx: 0.06, rz: 0.124, cz: 0.048 }, // Toe box / vamp
      { y: -0.375, rx: 0.054, rz: 0.082, cz: 0.018 }, // Instep rise
    ],
    10,
  );
  parts.push(paintFaceted(foot, PAL.boot, 0.05));

  // Dark stacked leather sole + low frontier boot heel (resting cleanly at y = -0.460)
  const sole = loftRings(
    [
      { y: -0.46, rx: 0.066, rz: 0.136, cz: 0.052 },
      { y: -0.438, rx: 0.067, rz: 0.135, cz: 0.052 },
    ],
    10,
  );
  parts.push(paintFaceted(sole, PAL.sole, 0.03));

  return joinParts(parts);
}

// --- Shared Material & Builder -------------------------------------------------------------------

function countTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(tris);
}

/**
 * Creates a complete, articulated low-poly 3D Fort Era Adult Man normalized to `targetHeight`
 * (default `1.10` scene units, matching `base.man`) standing cleanly on `y = 0` facing `+z`.
 */
export function buildFortAdultMan3D(targetHeight = 1.1): FortAdultManRig {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.86,
    metalness: 0.0,
  });

  const makeMesh = (geom: THREE.BufferGeometry, name: string): THREE.Mesh => {
    const m = new THREE.Mesh(geom, mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = false;
    return m;
  };

  const inner = new THREE.Group();
  inner.name = 'fort-adult-man-inner';

  // Articulated hierarchy in real human meters (pelvis y = 0.94, feet y = 0.0, crown y ≈ 1.77)
  const hips = new THREE.Group();
  hips.position.set(0, 0.94, 0);
  hips.add(makeMesh(buildHipsGeometry(), 'hips'));
  inner.add(hips);

  const torso = new THREE.Group();
  torso.position.set(0, 0.02, 0);
  torso.add(makeMesh(buildTorsoGeometry(), 'torso'));
  hips.add(torso);

  const head = new THREE.Group();
  head.position.set(0, 0.555, 0.004);
  head.add(makeMesh(buildHeadGeometry(), 'head'));
  torso.add(head);

  const armL = new THREE.Group();
  armL.position.set(0.205, 0.422, -0.004);
  armL.add(makeMesh(buildUpperArmGeometry(), 'armL'));
  torso.add(armL);

  const foreArmL = new THREE.Group();
  foreArmL.position.set(0, -0.285, 0);
  foreArmL.add(makeMesh(buildForeArmAndHandGeometry(1), 'foreArmL'));
  armL.add(foreArmL);

  const armR = new THREE.Group();
  armR.position.set(-0.205, 0.422, -0.004);
  armR.add(makeMesh(buildUpperArmGeometry(), 'armR'));
  torso.add(armR);

  const foreArmR = new THREE.Group();
  foreArmR.position.set(0, -0.285, 0);
  foreArmR.add(makeMesh(buildForeArmAndHandGeometry(-1), 'foreArmR'));
  armR.add(foreArmR);

  const legL = new THREE.Group();
  legL.position.set(0.104, -0.06, 0);
  legL.add(makeMesh(buildThighGeometry(), 'legL'));
  hips.add(legL);

  const shinL = new THREE.Group();
  shinL.position.set(0, -0.42, 0);
  shinL.add(makeMesh(buildShinAndBootGeometry(), 'shinL'));
  legL.add(shinL);

  const legR = new THREE.Group();
  legR.position.set(-0.104, -0.06, 0);
  legR.add(makeMesh(buildThighGeometry(), 'legR'));
  hips.add(legR);

  const shinR = new THREE.Group();
  shinR.position.set(0, -0.42, 0);
  shinR.add(makeMesh(buildShinAndBootGeometry(), 'shinR'));
  legR.add(shinR);

  // Measure neutral standing bounding box and normalize to targetHeight with soles on y = 0
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = targetHeight / Math.max(size.y, 1e-4);

  const root = new THREE.Group();
  root.name = 'fort-adult-man-3d';
  const scaled = new THREE.Group();
  scaled.scale.setScalar(scale);
  inner.position.set(-center.x, -box.min.y, -center.z);
  scaled.add(inner);
  root.add(scaled);

  const rig: FortAdultManRig = {
    root,
    hips,
    torso,
    head,
    armL,
    foreArmL,
    armR,
    foreArmR,
    legL,
    shinL,
    legR,
    shinR,
    triangles: countTriangles(root),
    dispose: () => {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      mat.dispose();
    },
  };

  poseFortAdultMan(rig, 'apose', 0);
  return rig;
}

/** Updates the articulated rig smoothly for `apose` (exact 35° A-pose), `idle`, or `walk`. */
export function poseFortAdultMan(rig: FortAdultManRig, mode: FortManPoseMode, time: number): void {
  // Reset base pose cleanly
  rig.hips.position.y = 0.94;
  rig.hips.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.armL.rotation.set(0, 0, 0);
  rig.foreArmL.rotation.set(0, 0, 0);
  rig.armR.rotation.set(0, 0, 0);
  rig.foreArmR.rotation.set(0, 0, 0);
  rig.legL.rotation.set(0, 0, 0);
  rig.shinL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
  rig.shinR.rotation.set(0, 0, 0);

  if (mode === 'apose') {
    // Exact 35-degree A-pose matching `adult_man_front.jpg`
    const aRad = (35 * Math.PI) / 180;
    rig.armL.rotation.z = aRad;
    rig.armR.rotation.z = -aRad;
    rig.legL.rotation.z = 0.045;
    rig.legR.rotation.z = -0.045;
    return;
  }

  if (mode === 'idle') {
    const breath = Math.sin(time * 2.1);
    rig.hips.position.y = 0.94 + breath * 0.005;
    rig.torso.rotation.x = 0.015 + breath * 0.012;
    rig.head.rotation.y = Math.sin(time * 0.75) * 0.08;
    rig.head.rotation.x = -0.01 + Math.sin(time * 1.4) * 0.02;
    rig.armL.rotation.z = 0.12 + breath * 0.015;
    rig.armR.rotation.z = -0.12 - breath * 0.015;
    rig.foreArmL.rotation.x = -0.16;
    rig.foreArmR.rotation.x = -0.16;
    rig.legL.rotation.z = 0.03;
    rig.legR.rotation.z = -0.03;
    return;
  }

  // Natural 2-segment articulated walk cycle
  const w = time * 4.6;
  const s = Math.sin(w);
  const c = Math.cos(w);
  rig.hips.position.y = 0.94 + Math.abs(c) * 0.022 - 0.01;
  rig.hips.rotation.y = s * 0.06;
  rig.torso.rotation.y = -s * 0.09;
  rig.torso.rotation.x = 0.05;
  rig.head.rotation.y = s * 0.04;

  // Arms swing opposite legs with natural elbow flex
  rig.armL.rotation.z = 0.11;
  rig.armR.rotation.z = -0.11;
  rig.armL.rotation.x = s * 0.42;
  rig.armR.rotation.x = -s * 0.42;
  rig.foreArmL.rotation.x = -0.22 - Math.max(0, -s) * 0.35;
  rig.foreArmR.rotation.x = -0.22 - Math.max(0, s) * 0.35;

  // Legs with proper knee bend on swing phase
  rig.legL.rotation.x = -s * 0.46;
  rig.legR.rotation.x = s * 0.46;
  rig.shinL.rotation.x = Math.max(0, s) * 0.52 + 0.06;
  rig.shinR.rotation.x = Math.max(0, -s) * 0.52 + 0.06;
}
