/**
 * Cozy stylized low-poly base characters (Base Man & Base Woman) for MakeCalgaryTalk.
 *
 * Designed as the foundational character templates for Calgary's miniature low-poly diorama:
 * - Warm ~4.7-head cozy town-builder proportions (expressive & legible at both close-up and map zoom)
 * - 12-sided sculpted faceted anatomy: soft-tapered jaw & cheekbones, sculpted nose, warm sclera +
 *   espresso iris + white catchlight eyes, layered hair chunks, sloped shoulders, and sculpted boots
 * - Full 2-segment articulated rig (spine/head, shoulder+elbow+hand, hip+knee+boot) with Idle & Walk
 * - Zero external downloads, single shared flat-shaded material, ~1,500 tris per character
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type BaseGender = 'man' | 'woman';

export interface BaseCharacterRig {
  gender: BaseGender;
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  triangles: number;
}

const SHARED_CHAR_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.84,
  metalness: 0.03,
});

function paint(src: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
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

interface Ring {
  y: number;
  rx: number;
  rz: number;
  x?: number;
  z?: number;
  frontZ?: number;
  backZ?: number;
  /** Gentle subtle pleat/rib modulation for skirts & collars. */
  pleat?: number;
}

/** Builds a closed, cleanly faceted low-poly lofted mesh from stacked cross-section rings. */
function loft(rings: Ring[], sides: number, hex: string, capBot = true, capTop = true): THREE.BufferGeometry {
  const pts: [number, number, number][][] = rings.map((r) => {
    const cx = r.x ?? 0;
    const cz = r.z ?? 0;
    const out: [number, number, number][] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      const sx = Math.sin(a);
      const sz = Math.cos(a);
      const wave = r.pleat ? 1 + Math.sin(a * (sides / 2)) * r.pleat : 1;
      let px = cx + sx * r.rx * wave;
      let pz = cz + sz * r.rz * wave;
      if (sz > 0.25 && r.frontZ) pz += r.frontZ * sz;
      if (sz < -0.25 && r.backZ) pz += r.backZ * -sz;
      out.push([px, r.y, pz]);
    }
    return out;
  });

  const verts: number[] = [];
  const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let k = 0; k < pts.length - 1; k++) {
    const r0 = pts[k];
    const r1 = pts[k + 1];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      tri(r0[i], r0[j], r1[j]);
      tri(r0[i], r1[j], r1[i]);
    }
  }
  if (capBot && pts.length) {
    const r0 = rings[0];
    const b: [number, number, number] = [r0.x ?? 0, r0.y, r0.z ?? 0];
    for (let i = 0; i < sides; i++) tri(b, pts[0][(i + 1) % sides], pts[0][i]);
  }
  if (capTop && pts.length) {
    const rn = rings[rings.length - 1];
    const t: [number, number, number] = [rn.x ?? 0, rn.y, rn.z ?? 0];
    const pn = pts[pts.length - 1];
    for (let i = 0; i < sides; i++) tri(t, pn[i], pn[(i + 1) % sides]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  return paint(g, hex);
}

/** Builds a sculpted low-poly disc/oval (used for eyes, catchlights, buttons, blush). */
function disc(
  rx: number,
  ry: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(1, segs);
  g.scale(rx, ry, 1);
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return paint(g, hex);
}

/** Builds a tapered faceted lock/wedge (for layered hair strands, lapels, eyebrows, collars). */
function wedge(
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
  return paint(g, hex);
}

/** Builds a sculpted teardrop/icosahedron hair chunk (organic low-poly volume, never a brick). */
function hairChunk(
  rx: number,
  ry: number,
  rz: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  rotX = 0,
  rotY = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  g.scale(rx, ry, rz);
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return paint(g, hex);
}

function finalizePart(parts: THREE.BufferGeometry[]): { mesh: THREE.Mesh; tris: number } {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('baseCharacters: merge failed');
  merged.computeVertexNormals();
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(merged, SHARED_CHAR_MAT);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, tris: Math.round(merged.attributes.position.count / 3) };
}

/**
 * Sculpts a warm, expressive stylized low-poly head (12-sided loft) with sculpted nose,
 * curved warm sclera + espresso iris + white catchlight eyes, arched lashes, eyebrows,
 * gentle smile, subtle cheek blush, and faceted ears.
 */
function buildHead(gender: BaseGender, H: number, W: number, D: number): THREE.BufferGeometry[] {
  const isWoman = gender === 'woman';
  const skin = isWoman ? '#f0c8ab' : '#e5b694';
  const skinShadow = isWoman ? '#e2b292' : '#d4a17d';
  const blush = isWoman ? '#e59a8c' : '#d99a84';
  const lip = isWoman ? '#c86f68' : '#b47463';
  const hair = isWoman ? '#563624' : '#3f291c';
  const hairHi = isWoman ? '#6a442e' : '#523726';
  const brow = isWoman ? '#472c1d' : '#332016';

  const parts: THREE.BufferGeometry[] = [];

  // Smooth tapered neck column
  parts.push(
    loft(
      [
        { y: -H * 0.22, rx: W * 0.36, rz: D * 0.36, z: -D * 0.04 },
        { y: H * 0.06, rx: W * 0.33, rz: D * 0.34, z: -D * 0.03 },
      ],
      10,
      skinShadow,
    ),
  );

  // Sculpted 12-sided cozy stylized head (soft tapered chin -> warm cheeks -> brow -> rounded cranium)
  parts.push(
    loft(
      [
        { y: 0.0, rx: W * (isWoman ? 0.34 : 0.44), rz: D * 0.36, z: D * 0.08, frontZ: D * 0.14 },
        { y: H * 0.12, rx: W * (isWoman ? 0.68 : 0.78), rz: D * 0.68, z: D * 0.04, frontZ: D * 0.14 },
        { y: H * 0.28, rx: W * (isWoman ? 0.92 : 0.96), rz: D * 0.88, z: D * 0.01, frontZ: D * 0.10 },
        { y: H * 0.48, rx: W * 0.95, rz: D * 0.92, frontZ: D * 0.05 }, // gentle eye plane
        { y: H * 0.66, rx: W * 0.95, rz: D * 0.94, frontZ: D * 0.08 }, // subtle brow
        { y: H * 0.83, rx: W * 0.88, rz: D * 0.90, z: -D * 0.02, backZ: D * 0.06 },
        { y: H * 0.95, rx: W * 0.60, rz: D * 0.64, z: -D * 0.04 },
        { y: H * 1.0, rx: W * 0.24, rz: D * 0.26, z: -D * 0.04 },
      ],
      12,
      skin,
    ),
  );

  // Sculpted ears tucked gently at temples
  for (const side of [-1, 1]) {
    parts.push(hairChunk(W * 0.14, H * 0.13, D * 0.14, side * W * 0.93, H * 0.42, -D * 0.03, skinShadow, 0, side * 0.15, side * -0.1));
  }

  // Sculpted cozy low-poly nose (gentle 3D bridge & rounded button tip)
  parts.push(
    loft(
      [
        { y: H * 0.31, rx: W * 0.11, rz: D * 0.13, z: D * 0.93 },
        { y: H * 0.36, rx: W * 0.12, rz: D * 0.17, z: D * 0.97 },
        { y: H * 0.47, rx: W * 0.07, rz: D * 0.09, z: D * 0.93 },
      ],
      6,
      skin,
    ),
  );

  // Expressive cozy eyes: curved warm sclera + espresso iris + dark pupil + crisp white catchlight!
  const eyeY = H * 0.47;
  const eyeX = W * 0.34;
  const eyeZ = D * 0.905;
  const eyeYaw = 0.22; // follows curved cheek surface
  const scleraRx = W * (isWoman ? 0.19 : 0.175);
  const scleraRy = H * (isWoman ? 0.092 : 0.080);

  for (const side of [-1, 1]) {
    const yaw = side * eyeYaw;
    // Soft warm-white sclera
    parts.push(disc(scleraRx, scleraRy, 10, side * eyeX, eyeY, eyeZ, '#f4efe7', 0, yaw, 0));
    // Warm dark-brown iris
    const irisR = scleraRy * 0.82;
    parts.push(disc(irisR * 0.95, irisR, 10, side * (eyeX - W * 0.012), eyeY - H * 0.003, eyeZ + D * 0.014, isWoman ? '#3c2419' : '#2e1f17', 0, yaw, 0));
    // Crisp dark pupil
    parts.push(disc(irisR * 0.56, irisR * 0.60, 8, side * (eyeX - W * 0.012), eyeY - H * 0.004, eyeZ + D * 0.022, '#150f0d', 0, yaw, 0));
    // Tiny white catchlight sparkle (brings eyes to life!)
    parts.push(disc(irisR * 0.26, irisR * 0.26, 6, side * (eyeX - W * 0.036), eyeY + scleraRy * 0.26, eyeZ + D * 0.029, '#ffffff', 0, yaw, 0));
    // Upper lash curve (slightly fuller on woman)
    parts.push(
      wedge(
        scleraRx * (isWoman ? 2.15 : 1.95),
        H * (isWoman ? 0.026 : 0.020),
        D * 0.036,
        side * (eyeX + (isWoman ? W * 0.015 : 0)),
        eyeY + scleraRy * 0.92,
        eyeZ + D * 0.016,
        '#2a1d17',
        0,
        yaw,
        side * (isWoman ? 0.06 : -0.04),
      ),
    );
    // Expressive friendly eyebrow (gentle warm arch, never worried/frowning)
    parts.push(
      wedge(
        scleraRx * 2.05,
        H * (isWoman ? 0.025 : 0.036),
        D * 0.045,
        side * eyeX,
        eyeY + H * (isWoman ? 0.142 : 0.132),
        eyeZ + D * 0.028,
        brow,
        0,
        yaw,
        side * (isWoman ? 0.05 : 0.02),
      ),
    );
    // Warm subtle cheek blush
    parts.push(disc(W * 0.14, H * 0.048, 8, side * W * 0.53, H * 0.31, D * 0.835, blush, 0, side * 0.42, 0));
  }

  // Warm friendly gentle smile sitting cleanly proud of the lower face plane
  const mouthY = H * 0.215;
  const mouthZ = D * 0.915;
  parts.push(wedge(W * 0.22, H * (isWoman ? 0.032 : 0.026), D * 0.04, 0, mouthY, mouthZ, lip));
  for (const side of [-1, 1]) {
    parts.push(wedge(W * 0.11, H * (isWoman ? 0.024 : 0.020), D * 0.035, side * W * 0.135, mouthY + H * 0.011, mouthZ - D * 0.022, lip, 0, side * 0.28, side * 0.26));
  }

  // ── LAYERED SCULPTED LOW-POLY HAIR (handcrafted volume & bangs, never a flat cap) ──
  if (isWoman) {
    // Full warm base hair volume hugging back & crown
    parts.push(
      loft(
        [
          { y: H * 0.28, rx: W * 1.00, rz: D * 0.95, z: -D * 0.16 },
          { y: H * 0.55, rx: W * 1.06, rz: D * 1.03, z: -D * 0.10 },
          { y: H * 0.82, rx: W * 1.02, rz: D * 1.02, z: -D * 0.05 },
          { y: H * 0.99, rx: W * 0.72, rz: D * 0.76, z: -D * 0.05 },
          { y: H * 1.06, rx: W * 0.30, rz: D * 0.34, z: -D * 0.05 },
        ],
        12,
        hair,
      ),
    );
    // Soft centre-parted curtain bangs framing forehead & cheekbones
    for (const side of [-1, 1]) {
      parts.push(hairChunk(W * 0.42, H * 0.20, D * 0.34, side * W * 0.46, H * 0.80, D * 0.62, hairHi, 0.25, side * 0.35, side * -0.35));
      parts.push(hairChunk(W * 0.26, H * 0.28, D * 0.28, side * W * 0.82, H * 0.58, D * 0.24, hair, 0.1, side * 0.2, side * -0.14));
      // Soft side waves falling gently past ears
      parts.push(hairChunk(W * 0.24, H * 0.34, D * 0.30, side * W * 0.88, H * 0.30, -D * 0.12, hair, 0.15, 0, side * 0.12));
    }
    // Sculpted low 1875 frontier bun at back of head + burgundy ribbon tie
    parts.push(hairChunk(W * 0.48, H * 0.26, D * 0.36, 0, H * 0.32, -D * 1.06, hairHi, 0.1, 0, 0));
    parts.push(
      loft(
        [
          { y: H * 0.28, rx: W * 0.38, rz: D * 0.16, z: -D * 0.84 },
          { y: H * 0.36, rx: W * 0.38, rz: D * 0.16, z: -D * 0.84 },
        ],
        8,
        '#9c3b36',
      ),
    );
  } else {
    // Man: layered sculpted crown + swept side-part hair chunks + neat sideburns
    parts.push(
      loft(
        [
          { y: H * 0.36, rx: W * 0.96, rz: D * 0.90, z: -D * 0.16 },
          { y: H * 0.62, rx: W * 1.04, rz: D * 1.00, z: -D * 0.10 },
          { y: H * 0.84, rx: W * 1.00, rz: D * 1.00, z: -D * 0.05 },
          { y: H * 0.99, rx: W * 0.72, rz: D * 0.76, z: -D * 0.04 },
          { y: H * 1.06, rx: W * 0.32, rz: D * 0.36, z: -D * 0.04 },
        ],
        12,
        hair,
      ),
    );
    // Textured side-part front quiff & swept locks (gives lively handcrafted Polyfork silhouette!)
    parts.push(hairChunk(W * 0.56, H * 0.18, D * 0.38, W * 0.22, H * 0.88, D * 0.58, hairHi, 0.18, -0.15, -0.16));
    parts.push(hairChunk(W * 0.40, H * 0.15, D * 0.32, -W * 0.44, H * 0.84, D * 0.56, hair, 0.22, 0.25, 0.22));
    parts.push(hairChunk(W * 0.46, H * 0.17, D * 0.44, W * 0.14, H * 0.96, D * 0.18, hairHi, -0.08, 0, -0.10));
    // Neat sideburns framing ears
    for (const side of [-1, 1]) {
      parts.push(wedge(W * 0.14, H * 0.24, D * 0.24, side * W * 0.92, H * 0.54, D * 0.14, hair, 0, side * 0.12, 0));
    }
  }

  return parts;
}

/**
 * Builds one articulated cozy stylized low-poly base character ('man' or 'woman').
 * Ready to stand as the clean foundational model for all future jobs, outfits & seasons.
 */
export function buildBaseCharacter(gender: BaseGender): BaseCharacterRig {
  const isWoman = gender === 'woman';
  const H = isWoman ? 1.06 : 1.12;
  const s = H / 1.1;

  // Cozy ~4.7-head proportions
  const hipY = H * 0.44;
  const kneeY = H * 0.23;
  const waistY = H * 0.54;
  const chestY = H * 0.67;
  const shoulderY = H * 0.745;
  const neckY = H * 0.79;
  const headH = H * (isWoman ? 0.215 : 0.21);
  const headW = headH * (isWoman ? 0.46 : 0.49);
  const headD = headH * 0.49;

  const shoulderW = (isWoman ? 0.142 : 0.172) * s;
  const chestW = (isWoman ? 0.128 : 0.154) * s;
  const waistW = (isWoman ? 0.098 : 0.126) * s;
  const hipW = (isWoman ? 0.132 : 0.134) * s;
  const torsoD = (isWoman ? 0.084 : 0.092) * s;

  let totalTris = 0;

  // Root & Hip pivot (all upper body rides on hips for natural walk bounce & sway)
  const root = new THREE.Group();
  const hipsGroup = new THREE.Group();
  hipsGroup.position.set(0, hipY, 0);
  root.add(hipsGroup);

  const torsoGroup = new THREE.Group();
  hipsGroup.add(torsoGroup);

  // ── 1. HEAD ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, neckY - hipY, 0);
  const headBuilt = finalizePart(buildHead(gender, headH, headW, headD));
  headGroup.add(headBuilt.mesh);
  torsoGroup.add(headGroup);
  totalTris += headBuilt.tris;

  // ── 2. TORSO & TAILORED 1875 BASE WARDROBE ──
  const torsoParts: THREE.BufferGeometry[] = [];
  const y0 = (worldY: number) => worldY - hipY;

  if (isWoman) {
    const blouse = '#f4ece0';
    const bodice = '#873f3a';
    const bodiceTrim = '#6b2f2b';
    const skirt = '#465e78';
    const petticoat = '#ede5d6';

    // Upper ivory blouse + sloped graceful shoulders
    torsoParts.push(
      loft(
        [
          { y: y0(chestY - 0.02), rx: chestW * 0.96, rz: torsoD * 0.98 },
          { y: y0(shoulderY - 0.015), rx: shoulderW * 0.96, rz: torsoD * 0.98 },
          { y: y0(shoulderY + 0.025), rx: shoulderW * 0.68, rz: torsoD * 0.80 },
          { y: y0(neckY + 0.005), rx: headW * 0.44, rz: headD * 0.44 },
        ],
        10,
        blouse,
      ),
    );
    // Charming rounded 1875 ivory collar around neckline
    torsoParts.push(
      loft(
        [
          { y: y0(neckY - 0.028), rx: headW * 0.84, rz: headD * 0.78, z: 0.008 },
          { y: y0(neckY - 0.004), rx: headW * 0.56, rz: headD * 0.54, z: 0.004 },
        ],
        10,
        '#faf6ee',
      ),
    );
    // Fitted warm burgundy bodice vest (waist -> bust)
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.025), rx: waistW * 1.06, rz: torsoD * 1.04 },
          { y: y0(waistY + 0.03), rx: waistW * 1.02, rz: torsoD * 1.02 },
          { y: y0(chestY + 0.015), rx: chestW * 1.03, rz: torsoD * 1.06, frontZ: 0.014 * s },
        ],
        10,
        bodice,
      ),
    );
    // Subtle gold buttons & waist sash ribbon
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.032), rx: waistW * 1.12, rz: torsoD * 1.10 },
          { y: y0(waistY - 0.002), rx: waistW * 1.10, rz: torsoD * 1.08 },
        ],
        10,
        bodiceTrim,
      ),
    );
    for (let b = 0; b < 3; b++) {
      torsoParts.push(disc(0.010 * s, 0.010 * s, 6, 0, y0(waistY + 0.028 + b * 0.035 * s), torsoD * 1.14, '#deb662'));
    }

    // Gracefully flared A-line prairie-blue frontier long skirt with generous front clearance for walking
    torsoParts.push(
      loft(
        [
          { y: y0(H * 0.115), rx: hipW * 1.66, rz: torsoD * 1.82, pleat: 0.035 },
          { y: y0(H * 0.28), rx: hipW * 1.44, rz: torsoD * 1.62, pleat: 0.025 },
          { y: y0(hipY), rx: hipW * 1.18, rz: torsoD * 1.24, pleat: 0.015 },
          { y: y0(waistY - 0.015), rx: waistW * 1.06, rz: torsoD * 1.06 },
        ],
        12,
        skirt,
      ),
    );
    // Peeking cream petticoat hem trim beneath skirt
    torsoParts.push(
      loft(
        [
          { y: y0(H * 0.095), rx: hipW * 1.56, rz: torsoD * 1.72, pleat: 0.03 },
          { y: y0(H * 0.125), rx: hipW * 1.58, rz: torsoD * 1.74, pleat: 0.03 },
        ],
        12,
        petticoat,
      ),
    );
  } else {
    const shirt = '#efe6d6';
    const vest = '#364b61';
    const vestTrim = '#293a4d';
    const trousers = '#3f3a36';
    const belt = '#4d311f';

    // Pelvis / upper trousers hip block
    torsoParts.push(
      loft(
        [
          { y: y0(hipY - 0.045), rx: hipW * 0.96, rz: torsoD * 0.96 },
          { y: y0(waistY - 0.015), rx: waistW * 1.02, rz: torsoD * 1.00 },
        ],
        10,
        trousers,
      ),
    );
    // Cream frontier shirt torso + sloped athletic shoulders
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.01), rx: waistW * 1.00, rz: torsoD * 0.98 },
          { y: y0(chestY), rx: chestW * 0.98, rz: torsoD * 1.02, frontZ: 0.008 * s },
          { y: y0(shoulderY - 0.012), rx: shoulderW * 0.96, rz: torsoD * 1.00 },
          { y: y0(shoulderY + 0.028), rx: shoulderW * 0.68, rz: torsoD * 0.82 },
          { y: y0(neckY + 0.006), rx: headW * 0.44, rz: headD * 0.44 },
        ],
        10,
        shirt,
      ),
    );
    // Turned-down shirt collar flaps
    for (const side of [-1, 1]) {
      torsoParts.push(wedge(headW * 0.46, 0.032 * s, 0.042 * s, side * headW * 0.34, y0(neckY - 0.016), torsoD * 0.56, '#faf4e8', 0.28, side * 0.35, side * -0.22));
    }
    // Tailored slate-navy frontier waistcoat wrapping cleanly over the cream shirt
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.012), rx: waistW * 1.07, rz: torsoD * 1.09 },
          { y: y0(chestY + 0.015), rx: chestW * 1.06, rz: torsoD * 1.12, frontZ: 0.010 * s },
          { y: y0(shoulderY - 0.005), rx: shoulderW * 0.90, rz: torsoD * 1.04 },
        ],
        10,
        vest,
      ),
    );
    // Crisp triangular cream V-neck shirt opening at upper chest + center buttons down the navy vest
    torsoParts.push(
      loft(
        [
          { y: y0(chestY - 0.005), rx: waistW * 0.06, rz: 0.016 * s, z: torsoD * 1.15 },
          { y: y0(shoulderY + 0.005), rx: waistW * 0.44, rz: 0.022 * s, z: torsoD * 1.02 },
        ],
        6,
        shirt,
      ),
    );
    for (let b = 0; b < 3; b++) {
      torsoParts.push(disc(0.010 * s, 0.010 * s, 6, 0, y0(waistY + 0.022 + b * 0.036 * s), torsoD * 1.19, '#deb662'));
    }
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.022), rx: waistW * 1.09, rz: torsoD * 1.10 },
          { y: y0(waistY - 0.004), rx: waistW * 1.08, rz: torsoD * 1.10 },
        ],
        10,
        vestTrim,
      ),
    );
    // Leather frontier belt + brass buckle
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.046), rx: waistW * 1.11, rz: torsoD * 1.12 },
          { y: y0(waistY - 0.016), rx: waistW * 1.11, rz: torsoD * 1.12 },
        ],
        10,
        belt,
      ),
    );
    torsoParts.push(wedge(0.038 * s, 0.034 * s, 0.022 * s, 0, y0(waistY - 0.031), torsoD * 1.14, '#deb662'));
  }

  const torsoBuilt = finalizePart(torsoParts);
  torsoGroup.add(torsoBuilt.mesh);
  totalTris += torsoBuilt.tris;

  // ── 3. TWO-SEGMENT ARTICULATED ARMS (Shoulder -> Upper Arm -> Elbow -> Forearm -> Sculpted Hand) ──
  const upperLen = (isWoman ? 0.178 : 0.192) * s;
  const foreLen = (isWoman ? 0.165 : 0.180) * s;
  const armR = (isWoman ? 0.034 : 0.041) * s;
  const sleeveCol = isWoman ? '#f4ece0' : '#efe6d6';
  const cuffCol = isWoman ? '#e6dccb' : '#ddd1bc';
  const skinCol = isWoman ? '#f0c8ab' : '#e5b694';

  const makeArm = (side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (shoulderW * 0.84 + armR * 0.14), y0(shoulderY - 0.016 * s), 0);
    torsoGroup.add(shoulder);

    // Upper arm with organic rounded shoulder deltoid cap (puffed gently on woman!)
    const upperParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: -upperLen, rx: armR * 0.84, rz: armR * 0.86 },
          { y: -upperLen * 0.52, rx: armR * (isWoman ? 0.98 : 0.96), rz: armR * (isWoman ? 0.98 : 0.96) },
          { y: -upperLen * 0.15, rx: armR * (isWoman ? 1.24 : 1.06), rz: armR * (isWoman ? 1.24 : 1.06) },
          { y: 0.018 * s, rx: armR * 0.90, rz: armR * 0.92, x: -side * armR * 0.20 },
          { y: 0.036 * s, rx: armR * 0.45, rz: armR * 0.48, x: -side * armR * 0.34 },
        ],
        8,
        sleeveCol,
      ),
      // Soft elbow joint sphere-cap so bending never cracks open!
      hairChunk(armR * 0.84, armR * 0.84, armR * 0.84, 0, -upperLen, 0, sleeveCol),
    ];
    const upperBuilt = finalizePart(upperParts);
    shoulder.add(upperBuilt.mesh);
    totalTris += upperBuilt.tris;

    // Forearm + cuff + sculpted low-poly hand with thumb
    const elbow = new THREE.Group();
    elbow.position.set(0, -upperLen, 0);
    shoulder.add(elbow);

    const foreParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: -foreLen * 0.78, rx: armR * 0.68, rz: armR * 0.72 },
          { y: -foreLen * 0.36, rx: armR * 0.78, rz: armR * 0.80 },
          { y: 0.0, rx: armR * 0.84, rz: armR * 0.86 },
        ],
        8,
        sleeveCol,
      ),
      // Neat sleeve cuff
      loft(
        [
          { y: -foreLen * 0.84, rx: armR * 0.74, rz: armR * 0.78 },
          { y: -foreLen * 0.72, rx: armR * 0.78, rz: armR * 0.80 },
        ],
        8,
        cuffCol,
      ),
      // Sculpted rounded-facet hand (palm + fingers + subtle thumb!)
      hairChunk(armR * 0.62, armR * 0.92, armR * 0.76, 0, -foreLen * 0.98, 0.006 * s, skinCol),
      hairChunk(armR * 0.30, armR * 0.44, armR * 0.30, -side * armR * 0.46, -foreLen * 0.92, 0.022 * s, skinCol, 0.2, 0, side * -0.45),
    ];
    const foreBuilt = finalizePart(foreParts);
    elbow.add(foreBuilt.mesh);
    totalTris += foreBuilt.tris;

    return { shoulder, elbow };
  };

  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  // ── 4. TWO-SEGMENT ARTICULATED LEGS + SCULPTED BOOTS (Hip -> Thigh -> Knee -> Calf -> Boot) ──
  const thighLen = hipY - kneeY;
  const calfLen = kneeY;
  const legR = (isWoman ? 0.042 : 0.051) * s;
  const legCol = isWoman ? '#ede5d6' : '#3f3a36';
  const bootCol = isWoman ? '#4a3122' : '#4e3321';
  const soleCol = '#2a1d15';

  const makeLeg = (side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(side * (hipW * 0.48), 0, 0);
    hipsGroup.add(hip);

    const thighParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: -thighLen, rx: legR * 0.84, rz: legR * 0.86 },
          { y: -thighLen * 0.48, rx: legR * 0.94, rz: legR * 0.96 },
          { y: 0.02 * s, rx: legR * 1.04, rz: legR * 1.04 },
        ],
        8,
        legCol,
      ),
      hairChunk(legR * 0.84, legR * 0.84, legR * 0.84, 0, -thighLen, 0, legCol),
    ];
    const thighBuilt = finalizePart(thighParts);
    hip.add(thighBuilt.mesh);
    totalTris += thighBuilt.tris;

    const knee = new THREE.Group();
    knee.position.set(0, -thighLen, 0);
    hip.add(knee);

    const bootTop = -calfLen * 0.42;
    const calfParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: bootTop, rx: legR * 0.78, rz: legR * 0.80 },
          { y: 0.0, rx: legR * 0.84, rz: legR * 0.86 },
        ],
        8,
        legCol,
      ),
      // Cuffed frontier boot shaft
      loft(
        [
          { y: -calfLen + 0.055 * s, rx: legR * 0.78, rz: legR * 0.84 },
          { y: bootTop - 0.015 * s, rx: legR * 0.86, rz: legR * 0.90 },
          { y: bootTop + 0.018 * s, rx: legR * 0.94, rz: legR * 0.96 },
        ],
        8,
        bootCol,
      ),
      // Sculpted rounded-toe leather boot foot grounded cleanly at y = -calfLen
      loft(
        [
          { y: -calfLen + 0.018 * s, rx: legR * 0.86, rz: legR * 1.42, z: legR * 0.56 },
          { y: -calfLen + 0.048 * s, rx: legR * 0.82, rz: legR * 1.32, z: legR * 0.48 },
          { y: -calfLen + 0.075 * s, rx: legR * 0.72, rz: legR * 0.92, z: legR * 0.14 },
        ],
        8,
        bootCol,
      ),
      // Darker boot sole grounded at y = -calfLen (world y = 0)
      loft(
        [
          { y: -calfLen, rx: legR * 0.90, rz: legR * 1.46, z: legR * 0.56 },
          { y: -calfLen + 0.020 * s, rx: legR * 0.88, rz: legR * 1.44, z: legR * 0.56 },
        ],
        8,
        soleCol,
      ),
    ];
    const calfBuilt = finalizePart(calfParts);
    knee.add(calfBuilt.mesh);
    totalTris += calfBuilt.tris;

    return { hip, knee };
  };

  const leftLeg = makeLeg(1);
  const rightLeg = makeLeg(-1);

  return {
    gender,
    root,
    hips: hipsGroup,
    torso: torsoGroup,
    head: headGroup,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    triangles: totalTris,
  };
}

/** Smooth, natural Idle or Walk animation taking advantage of the full 2-segment arm & leg rig. */
export function animateBaseCharacter(rig: BaseCharacterRig, t: number, seed: number, mode: 'idle' | 'walk'): void {
  const baseHipY = rig.gender === 'woman' ? 1.06 * 0.44 : 1.12 * 0.44;
  if (mode === 'walk') {
    const p = t * 5.2 + seed * 1.7;
    const stride = Math.sin(p);
    const bounce = Math.abs(Math.cos(p)) * 0.024;
    rig.hips.position.y = baseHipY + bounce;
    rig.hips.rotation.y = stride * 0.08;
    rig.torso.rotation.y = -stride * 0.09;
    rig.torso.rotation.x = 0.05;
    rig.head.rotation.y = Math.sin(p * 0.25) * 0.08;
    rig.head.rotation.x = -0.02;

    // Legs with natural knee bend (graceful smaller stride on long-skirted woman so knees never clip skirt!)
    const legAmp = rig.gender === 'woman' ? 0.24 : 0.42;
    const kneeAmp = rig.gender === 'woman' ? 0.30 : 0.60;
    rig.leftHip.rotation.set(stride * legAmp, 0.06, 0.03);
    rig.leftKnee.rotation.x = Math.max(0, -stride) * kneeAmp + 0.06;
    rig.rightHip.rotation.set(-stride * legAmp, -0.06, -0.03);
    rig.rightKnee.rotation.x = Math.max(0, stride) * kneeAmp + 0.06;

    // Opposite arms with smooth elbow bend
    rig.leftShoulder.rotation.set(-stride * 0.36, 0, 0.12);
    rig.leftElbow.rotation.x = -0.26 - Math.max(0, stride) * 0.32;
    rig.rightShoulder.rotation.set(stride * 0.36, 0, -0.12);
    rig.rightElbow.rotation.x = -0.26 - Math.max(0, -stride) * 0.32;
    return;
  }

  // Relaxed, living idle pose (gentle breathing, subtle elbow bend, soft natural stance)
  const p = t * 1.8 + seed * 1.3;
  rig.hips.position.y = baseHipY + Math.sin(p) * 0.007;
  rig.hips.rotation.y = Math.sin(p * 0.35) * 0.03;
  rig.torso.rotation.set(Math.sin(p) * 0.015, Math.sin(p * 0.3) * 0.03, 0);
  rig.head.rotation.set(Math.sin(p * 0.45 + 0.8) * 0.04, Math.sin(p * 0.38) * 0.16, Math.sin(p * 0.27) * 0.025);

  // Relaxed natural A-stance with subtle outward foot turn
  rig.leftHip.rotation.set(0.02, 0.11, 0.04);
  rig.leftKnee.rotation.x = 0.04;
  rig.rightHip.rotation.set(-0.02, -0.11, -0.04);
  rig.rightKnee.rotation.x = 0.04;

  // Natural relaxed arms angled slightly out with soft 15° elbow bend
  rig.leftShoulder.rotation.set(0.06 + Math.sin(p * 0.5) * 0.03, 0, 0.13 + Math.sin(p) * 0.015);
  rig.leftElbow.rotation.x = -0.26 - Math.sin(p) * 0.03;
  rig.rightShoulder.rotation.set(0.06 - Math.sin(p * 0.5) * 0.03, 0, -0.13 - Math.sin(p) * 0.015);
  rig.rightElbow.rotation.x = -0.26 - Math.sin(p) * 0.03;
}
