/**
 * Realistic-proportion low-poly base characters (Base Man & Base Woman) for MakeCalgaryTalk.
 *
 * Proportions & styling:
 * - True adult human anatomy (~7.0-head proportion, 50% leg-to-height ratio, natural shoulder/waist/hip
 *   taper, arms reaching mid-thigh — zero chibi/anime oversize heads or cartoon blush/sparkles)
 * - Clean faceted low-poly realism (Firewatch / low-poly diorama style): realistic narrow human
 *   almond eyes (~1/5 face width), sculpted nose bridge, natural jawline, sleek head-hugging hair
 * - Full 2-segment articulated rig (hips, torso, head, shoulder+elbow+hand, hip+knee+boot) with Idle & Walk
 * - Zero external downloads, single shared flat-shaded material, lightweight for mobile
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
  roughness: 0.86,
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

function sculptBlob(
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
 * Realistic-proportion low-poly adult head (10-sided anatomical cranium & jaw):
 * - Slender almond human eyes (~1/5 face width, realistic proportion — no anime oversize eyes/blush)
 * - Sculpted nose bridge, subtle brow ridge, realistic lips, and sleek head-hugging hair
 */
function buildRealisticHead(gender: BaseGender, H: number, W: number, D: number): THREE.BufferGeometry[] {
  const isWoman = gender === 'woman';
  const skin = isWoman ? '#ecc4a8' : '#e0b190';
  const skinShadow = isWoman ? '#dcaf91' : '#cf9d7a';
  const lip = isWoman ? '#bd746c' : '#b07b69';
  const hair = isWoman ? '#4f3222' : '#3a261a';
  const hairHi = isWoman ? '#613f2b' : '#4a3222';
  const brow = isWoman ? '#41281b' : '#2e1d14';

  const parts: THREE.BufferGeometry[] = [];

  // Realistic human neck (slender, natural length connecting cleanly into collar/trapezius)
  parts.push(
    loft(
      [
        { y: -H * 0.28, rx: W * (isWoman ? 0.42 : 0.48), rz: D * (isWoman ? 0.38 : 0.44), z: -D * 0.08 },
        { y: H * 0.06, rx: W * (isWoman ? 0.37 : 0.43), rz: D * (isWoman ? 0.35 : 0.41), z: -D * 0.06 },
      ],
      8,
      skinShadow,
    ),
  );

  // Anatomical 10-sided human cranium & face (realistic chin, jawline, cheekbones, subtle eye-socket recess, brow, cranium)
  parts.push(
    loft(
      [
        { y: 0.0, rx: W * (isWoman ? 0.32 : 0.44), rz: D * 0.36, z: D * 0.10, frontZ: D * 0.14 },
        { y: H * 0.14, rx: W * (isWoman ? 0.68 : 0.80), rz: D * 0.68, z: D * 0.05, frontZ: D * 0.14 },
        { y: H * 0.32, rx: W * 0.92, rz: D * 0.86, z: D * 0.01, frontZ: D * 0.10 },
        { y: H * 0.50, rx: W * 0.94, rz: D * 0.88, frontZ: D * 0.04 }, // eye-socket plane
        { y: H * 0.64, rx: W * 0.96, rz: D * 0.92, frontZ: D * 0.10 }, // realistic brow ridge
        { y: H * 0.82, rx: W * 0.92, rz: D * 0.94, z: -D * 0.04, backZ: D * 0.10 }, // full rear cranium
        { y: H * 0.95, rx: W * 0.62, rz: D * 0.68, z: -D * 0.06 },
        { y: H * 1.0, rx: W * 0.24, rz: D * 0.28, z: -D * 0.06 },
      ],
      10,
      skin,
    ),
  );

  // Subtle anatomical ears
  for (const side of [-1, 1]) {
    parts.push(wedge(W * 0.12, H * 0.20, D * 0.16, side * W * 0.95, H * 0.45, -D * 0.04, skinShadow, 0, side * 0.18, side * -0.06));
  }

  // Sculpted realistic human nose bridge (pronounced low-poly bridge, NOT a cartoon button)
  parts.push(
    loft(
      [
        { y: H * 0.34, rx: W * 0.12, rz: D * 0.16, z: D * 0.90 },
        { y: H * 0.39, rx: W * 0.10, rz: D * 0.20, z: D * 0.93 },
        { y: H * 0.54, rx: W * 0.06, rz: D * 0.09, z: D * 0.89 },
      ],
      4,
      skin,
    ),
  );

  // Realistic human eyes: slender almond shape (~1/5 face width, natural height — NO anime big eyes or sparkles)
  const eyeY = H * 0.51;
  const eyeX = W * 0.35;
  const eyeZ = D * 0.865;
  const eyeYaw = 0.20;
  const scleraRx = W * 0.165;
  const scleraRy = H * (isWoman ? 0.044 : 0.038);

  for (const side of [-1, 1]) {
    const yaw = side * eyeYaw;
    // Subtle warm-white sclera
    parts.push(disc(scleraRx, scleraRy, 8, side * eyeX, eyeY, eyeZ, '#e9e4dc', 0, yaw, 0));
    // Natural dark iris/pupil sized proportionally to real human eye
    const irisR = scleraRy * 0.92;
    parts.push(disc(irisR * 0.95, irisR, 8, side * (eyeX - W * 0.006), eyeY, eyeZ + D * 0.012, '#221814', 0, yaw, 0));
    // Subtle upper eyelid crease / lash line
    parts.push(
      wedge(
        scleraRx * 2.05,
        H * (isWoman ? 0.018 : 0.015),
        D * 0.03,
        side * eyeX,
        eyeY + scleraRy * 0.96,
        eyeZ + D * 0.014,
        '#36261e',
        0,
        yaw,
        side * 0.03,
      ),
    );
    // Natural human eyebrow sitting close above eye socket
    parts.push(
      wedge(
        scleraRx * 2.25,
        H * (isWoman ? 0.020 : 0.028),
        D * 0.038,
        side * eyeX,
        eyeY + H * (isWoman ? 0.088 : 0.078),
        eyeZ + D * 0.032,
        brow,
        0,
        yaw,
        side * (isWoman ? 0.04 : -0.02),
      ),
    );
  }

  // Understated realistic lips
  const mouthY = H * 0.22;
  const mouthZ = D * 0.875;
  parts.push(wedge(W * (isWoman ? 0.26 : 0.28), H * (isWoman ? 0.024 : 0.020), D * 0.035, 0, mouthY, mouthZ, lip));

  // ── SLEEK REALISTIC LOW-POLY HAIR (head-hugging, natural proportions — no bulbous anime hair) ──
  if (isWoman) {
    // Sleek parted hair hugging the cranium and sweeping back cleanly into a realistic low chignon bun
    parts.push(
      loft(
        [
          { y: H * 0.28, rx: W * 0.99, rz: D * 0.96, z: -D * 0.16 },
          { y: H * 0.56, rx: W * 1.03, rz: D * 1.01, z: -D * 0.10 },
          { y: H * 0.82, rx: W * 1.01, rz: D * 1.02, z: -D * 0.05 },
          { y: H * 0.98, rx: W * 0.70, rz: D * 0.76, z: -D * 0.06 },
          { y: H * 1.04, rx: W * 0.28, rz: D * 0.32, z: -D * 0.06 },
        ],
        10,
        hair,
      ),
    );
    // Neat center-parted front sweeps framing the forehead naturally (no floating side blobs!)
    for (const side of [-1, 1]) {
      parts.push(wedge(W * 0.56, H * 0.18, D * 0.34, side * W * 0.44, H * 0.79, D * 0.62, hairHi, 0.24, side * 0.32, side * -0.24));
      parts.push(wedge(W * 0.18, H * 0.38, D * 0.42, side * W * 0.92, H * 0.48, -D * 0.06, hair, 0.08, side * 0.10, side * 0.04));
    }
    // Realistic tidy low bun at nape of neck with subtle ribbon band
    parts.push(
      loft(
        [
          { y: H * 0.22, rx: W * 0.36, rz: D * 0.28, z: -D * 1.04 },
          { y: H * 0.34, rx: W * 0.44, rz: D * 0.34, z: -D * 1.10 },
          { y: H * 0.46, rx: W * 0.34, rz: D * 0.26, z: -D * 1.04 },
        ],
        8,
        hairHi,
      ),
    );
    parts.push(
      loft(
        [
          { y: H * 0.30, rx: W * 0.38, rz: D * 0.12, z: -D * 0.86 },
          { y: H * 0.37, rx: W * 0.38, rz: D * 0.12, z: -D * 0.86 },
        ],
        8,
        '#8c3935',
      ),
    );
  } else {
    // Man: realistic short tapered 19th-century side-part hairstyle hugging the skull cleanly
    parts.push(
      loft(
        [
          { y: H * 0.38, rx: W * 0.96, rz: D * 0.92, z: -D * 0.15 },
          { y: H * 0.64, rx: W * 1.02, rz: D * 0.99, z: -D * 0.09 },
          { y: H * 0.84, rx: W * 1.00, rz: D * 1.00, z: -D * 0.05 },
          { y: H * 0.98, rx: W * 0.70, rz: D * 0.75, z: -D * 0.05 },
          { y: H * 1.04, rx: W * 0.30, rz: D * 0.34, z: -D * 0.05 },
        ],
        10,
        hair,
      ),
    );
    // Clean swept side-part hairline & neat sideburns
    parts.push(wedge(W * 1.18, H * 0.15, D * 0.38, W * 0.08, H * 0.84, D * 0.62, hairHi, 0.20, -0.06, -0.08));
    for (const side of [-1, 1]) {
      parts.push(wedge(W * 0.13, H * 0.24, D * 0.22, side * W * 0.94, H * 0.54, D * 0.12, hair, 0, side * 0.10, 0));
    }
  }

  return parts;
}

/**
 * Builds one realistic-proportion (~7-head) articulated low-poly base character ('man' or 'woman').
 */
export function buildBaseCharacter(gender: BaseGender): BaseCharacterRig {
  const isWoman = gender === 'woman';
  const H = isWoman ? 1.06 : 1.12;
  const s = H / 1.12;

  // Realistic 7.0-head human vertical proportions (legs = 50% of total height!)
  const hipY = H * 0.50;
  const kneeY = H * 0.265;
  const waistY = H * 0.61;
  const chestY = H * 0.735;
  const shoulderY = H * 0.812;
  const neckY = H * 0.855;
  const headH = H * (isWoman ? 0.145 : 0.142);
  const headW = headH * (isWoman ? 0.42 : 0.44);
  const headD = headH * 0.48;

  // Realistic adult human widths & depths
  const shoulderW = (isWoman ? 0.136 : 0.168) * s;
  const chestW = (isWoman ? 0.118 : 0.148) * s;
  const waistW = (isWoman ? 0.090 : 0.116) * s;
  const hipW = (isWoman ? 0.126 : 0.124) * s;
  const torsoD = (isWoman ? 0.074 : 0.084) * s;

  let totalTris = 0;

  const root = new THREE.Group();
  const hipsGroup = new THREE.Group();
  hipsGroup.position.set(0, hipY, 0);
  root.add(hipsGroup);

  const torsoGroup = new THREE.Group();
  hipsGroup.add(torsoGroup);

  // ── 1. HEAD ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, neckY - hipY, 0);
  const headBuilt = finalizePart(buildRealisticHead(gender, headH, headW, headD));
  headGroup.add(headBuilt.mesh);
  torsoGroup.add(headGroup);
  totalTris += headBuilt.tris;

  // ── 2. TORSO & 1875 FRONTIER BASE WARDROBE ──
  const torsoParts: THREE.BufferGeometry[] = [];
  const y0 = (worldY: number) => worldY - hipY;

  if (isWoman) {
    const blouse = '#f2eadc';
    const bodice = '#823d38';
    const bodiceTrim = '#662d29';
    const skirt = '#455c75';
    const petticoat = '#eae2d2';

    // Upper blouse + realistic slender sloped trapezius/shoulders
    torsoParts.push(
      loft(
        [
          { y: y0(chestY - 0.02), rx: chestW * 0.96, rz: torsoD * 0.98 },
          { y: y0(shoulderY - 0.012), rx: shoulderW * 0.94, rz: torsoD * 0.96 },
          { y: y0(shoulderY + 0.022), rx: shoulderW * 0.62, rz: torsoD * 0.76 },
          { y: y0(neckY + 0.004), rx: headW * 0.48, rz: headD * 0.44 },
        ],
        10,
        blouse,
      ),
    );
    // Modest 1875 blouse collar
    torsoParts.push(
      loft(
        [
          { y: y0(neckY - 0.024), rx: headW * 0.86, rz: headD * 0.78, z: 0.006 },
          { y: y0(neckY - 0.002), rx: headW * 0.56, rz: headD * 0.52, z: 0.003 },
        ],
        10,
        '#faf6ee',
      ),
    );
    // Fitted bodice vest (natural waist -> bust)
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.022), rx: waistW * 1.06, rz: torsoD * 1.05 },
          { y: y0(waistY + 0.032), rx: waistW * 1.02, rz: torsoD * 1.03 },
          { y: y0(chestY + 0.015), rx: chestW * 1.03, rz: torsoD * 1.08, frontZ: 0.016 * s },
        ],
        10,
        bodice,
      ),
    );
    // Waist sash & buttons
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.028), rx: waistW * 1.12, rz: torsoD * 1.10 },
          { y: y0(waistY - 0.002), rx: waistW * 1.10, rz: torsoD * 1.08 },
        ],
        10,
        bodiceTrim,
      ),
    );
    for (let b = 0; b < 3; b++) {
      torsoParts.push(disc(0.008 * s, 0.008 * s, 6, 0, y0(waistY + 0.024 + b * 0.034 * s), torsoD * 1.16, '#d9b25e'));
    }

    // Long realistic 1875 A-line skirt (from high waist down to ankle, ample walk clearance)
    torsoParts.push(
      loft(
        [
          { y: y0(H * 0.095), rx: hipW * 1.62, rz: torsoD * 1.88, pleat: 0.03 },
          { y: y0(H * 0.28), rx: hipW * 1.40, rz: torsoD * 1.64, pleat: 0.02 },
          { y: y0(hipY), rx: hipW * 1.14, rz: torsoD * 1.24, pleat: 0.012 },
          { y: y0(waistY - 0.015), rx: waistW * 1.06, rz: torsoD * 1.06 },
        ],
        12,
        skirt,
      ),
    );
    // Peeking petticoat hem
    torsoParts.push(
      loft(
        [
          { y: y0(H * 0.078), rx: hipW * 1.52, rz: torsoD * 1.78, pleat: 0.025 },
          { y: y0(H * 0.104), rx: hipW * 1.54, rz: torsoD * 1.80, pleat: 0.025 },
        ],
        12,
        petticoat,
      ),
    );
  } else {
    const shirt = '#ede4d3';
    const vest = '#364a5e';
    const vestTrim = '#28394a';
    const trousers = '#3d3935';
    const belt = '#4b301e';

    // Pelvis / upper trousers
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
    // Shirt torso + realistic athletic shoulders
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.01), rx: waistW * 1.00, rz: torsoD * 0.98 },
          { y: y0(chestY), rx: chestW * 0.98, rz: torsoD * 1.02, frontZ: 0.008 * s },
          { y: y0(shoulderY - 0.010), rx: shoulderW * 0.96, rz: torsoD * 1.00 },
          { y: y0(shoulderY + 0.024), rx: shoulderW * 0.64, rz: torsoD * 0.80 },
          { y: y0(neckY + 0.004), rx: headW * 0.52, rz: headD * 0.48 },
        ],
        10,
        shirt,
      ),
    );
    // Turned-down collar flaps
    for (const side of [-1, 1]) {
      torsoParts.push(wedge(headW * 0.52, 0.026 * s, 0.036 * s, side * headW * 0.36, y0(neckY - 0.014), torsoD * 0.56, '#f7f1e5', 0.26, side * 0.35, side * -0.22));
    }
    // Tailored waistcoat wrapping cleanly over the chest
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.012), rx: waistW * 1.07, rz: torsoD * 1.09 },
          { y: y0(chestY + 0.015), rx: chestW * 1.06, rz: torsoD * 1.12, frontZ: 0.008 * s },
          { y: y0(shoulderY - 0.005), rx: shoulderW * 0.88, rz: torsoD * 1.04 },
        ],
        10,
        vest,
      ),
    );
    // Crisp triangular V-neck shirt inset + center brass buttons
    torsoParts.push(
      loft(
        [
          { y: y0(chestY - 0.004), rx: waistW * 0.06, rz: 0.015 * s, z: torsoD * 1.15 },
          { y: y0(shoulderY + 0.004), rx: waistW * 0.42, rz: 0.020 * s, z: torsoD * 1.02 },
        ],
        6,
        shirt,
      ),
    );
    for (let b = 0; b < 3; b++) {
      torsoParts.push(disc(0.008 * s, 0.008 * s, 6, 0, y0(waistY + 0.022 + b * 0.035 * s), torsoD * 1.19, '#d9b25e'));
    }
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.020), rx: waistW * 1.09, rz: torsoD * 1.10 },
          { y: y0(waistY - 0.004), rx: waistW * 1.08, rz: torsoD * 1.10 },
        ],
        10,
        vestTrim,
      ),
    );
    // Leather belt + brass buckle
    torsoParts.push(
      loft(
        [
          { y: y0(waistY - 0.042), rx: waistW * 1.11, rz: torsoD * 1.12 },
          { y: y0(waistY - 0.016), rx: waistW * 1.11, rz: torsoD * 1.12 },
        ],
        10,
        belt,
      ),
    );
    torsoParts.push(wedge(0.032 * s, 0.028 * s, 0.020 * s, 0, y0(waistY - 0.029), torsoD * 1.14, '#d9b25e'));
  }

  const torsoBuilt = finalizePart(torsoParts);
  torsoGroup.add(torsoBuilt.mesh);
  totalTris += torsoBuilt.tris;

  // ── 3. REALISTIC TWO-SEGMENT ARMS (fingertips reach mid-thigh, realistic slim wrists & hands) ──
  const upperLen = (isWoman ? 0.205 : 0.222) * s;
  const foreLen = (isWoman ? 0.195 : 0.210) * s;
  const armR = (isWoman ? 0.029 : 0.036) * s;
  const sleeveCol = isWoman ? '#f2eadc' : '#ede4d3';
  const cuffCol = isWoman ? '#e3d9c8' : '#dbd0bc';
  const skinCol = isWoman ? '#ecc4a8' : '#e0b190';

  const makeArm = (side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (shoulderW * 0.85 + armR * 0.15), y0(shoulderY - 0.014 * s), 0);
    torsoGroup.add(shoulder);

    const upperParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: -upperLen, rx: armR * 0.82, rz: armR * 0.84 },
          { y: -upperLen * 0.50, rx: armR * 0.94, rz: armR * 0.96 },
          { y: -upperLen * 0.14, rx: armR * (isWoman ? 1.16 : 1.04), rz: armR * (isWoman ? 1.16 : 1.04) },
          { y: 0.016 * s, rx: armR * 0.88, rz: armR * 0.90, x: -side * armR * 0.22 },
          { y: 0.032 * s, rx: armR * 0.42, rz: armR * 0.46, x: -side * armR * 0.36 },
        ],
        8,
        sleeveCol,
      ),
      sculptBlob(armR * 0.82, armR * 0.82, armR * 0.82, 0, -upperLen, 0, sleeveCol),
    ];
    const upperBuilt = finalizePart(upperParts);
    shoulder.add(upperBuilt.mesh);
    totalTris += upperBuilt.tris;

    const elbow = new THREE.Group();
    elbow.position.set(0, -upperLen, 0);
    shoulder.add(elbow);

    const foreParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: -foreLen * 0.80, rx: armR * 0.64, rz: armR * 0.68 },
          { y: -foreLen * 0.38, rx: armR * 0.76, rz: armR * 0.78 },
          { y: 0.0, rx: armR * 0.82, rz: armR * 0.84 },
        ],
        8,
        sleeveCol,
      ),
      loft(
        [
          { y: -foreLen * 0.85, rx: armR * 0.70, rz: armR * 0.74 },
          { y: -foreLen * 0.75, rx: armR * 0.74, rz: armR * 0.78 },
        ],
        8,
        cuffCol,
      ),
      // Realistic slender low-poly hand + thumb
      loft(
        [
          { y: -foreLen * 1.03, rx: armR * 0.40, rz: armR * 0.62, z: 0.005 * s },
          { y: -foreLen * 0.93, rx: armR * 0.54, rz: armR * 0.74, z: 0.005 * s },
          { y: -foreLen * 0.85, rx: armR * 0.50, rz: armR * 0.64, z: 0.002 * s },
        ],
        6,
        skinCol,
      ),
      wedge(armR * 0.34, armR * 0.68, armR * 0.34, -side * armR * 0.36, -foreLen * 0.92, 0.018 * s, skinCol, 0.22, 0, side * -0.35),
    ];
    const foreBuilt = finalizePart(foreParts);
    elbow.add(foreBuilt.mesh);
    totalTris += foreBuilt.tris;

    return { shoulder, elbow };
  };

  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  // ── 4. REALISTIC LONG TWO-SEGMENT LEGS + SLEEK BOOTS (50% of total body height!) ──
  const thighLen = hipY - kneeY;
  const calfLen = kneeY;
  const legR = (isWoman ? 0.039 : 0.047) * s;
  const legCol = isWoman ? '#e8e0d2' : '#3d3935';
  const bootCol = isWoman ? '#472f21' : '#4b3221';
  const soleCol = '#281c14';

  const makeLeg = (side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(side * (hipW * 0.46), 0, 0);
    hipsGroup.add(hip);

    const thighParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: -thighLen, rx: legR * 0.80, rz: legR * 0.82 },
          { y: -thighLen * 0.46, rx: legR * 0.92, rz: legR * 0.96 },
          { y: 0.02 * s, rx: legR * 1.04, rz: legR * 1.04 },
        ],
        8,
        legCol,
      ),
      sculptBlob(legR * 0.80, legR * 0.80, legR * 0.80, 0, -thighLen, 0, legCol),
    ];
    const thighBuilt = finalizePart(thighParts);
    hip.add(thighBuilt.mesh);
    totalTris += thighBuilt.tris;

    const knee = new THREE.Group();
    knee.position.set(0, -thighLen, 0);
    hip.add(knee);

    const bootTop = -calfLen * 0.44;
    const calfParts: THREE.BufferGeometry[] = [
      loft(
        [
          { y: bootTop, rx: legR * 0.70, rz: legR * 0.74 },
          { y: -calfLen * 0.22, rx: legR * 0.82, rz: legR * 0.86, z: -0.005 * s }, // subtle realistic calf curve
          { y: 0.0, rx: legR * 0.80, rz: legR * 0.82 },
        ],
        8,
        legCol,
      ),
      // Sleek frontier leather boot shaft
      loft(
        [
          { y: -calfLen + 0.050 * s, rx: legR * 0.70, rz: legR * 0.76 },
          { y: bootTop - 0.012 * s, rx: legR * 0.78, rz: legR * 0.82 },
          { y: bootTop + 0.016 * s, rx: legR * 0.84, rz: legR * 0.88 },
        ],
        8,
        bootCol,
      ),
      // Sleek sculpted boot foot grounded cleanly at y = -calfLen
      loft(
        [
          { y: -calfLen + 0.015 * s, rx: legR * 0.78, rz: legR * 1.44, z: legR * 0.56 },
          { y: -calfLen + 0.042 * s, rx: legR * 0.74, rz: legR * 1.32, z: legR * 0.46 },
          { y: -calfLen + 0.066 * s, rx: legR * 0.66, rz: legR * 0.86, z: legR * 0.14 },
        ],
        8,
        bootCol,
      ),
      loft(
        [
          { y: -calfLen, rx: legR * 0.82, rz: legR * 1.48, z: legR * 0.56 },
          { y: -calfLen + 0.016 * s, rx: legR * 0.80, rz: legR * 1.46, z: legR * 0.56 },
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

/** Natural adult Idle or Walk animation for the 7-head realistic rig. */
export function animateBaseCharacter(rig: BaseCharacterRig, t: number, seed: number, mode: 'idle' | 'walk'): void {
  const baseHipY = rig.gender === 'woman' ? 1.06 * 0.50 : 1.12 * 0.50;
  if (mode === 'walk') {
    const p = t * 5.0 + seed * 1.7;
    const stride = Math.sin(p);
    const bounce = Math.abs(Math.cos(p)) * 0.020;
    rig.hips.position.y = baseHipY + bounce;
    rig.hips.rotation.y = stride * 0.07;
    rig.torso.rotation.y = -stride * 0.08;
    rig.torso.rotation.x = 0.04;
    rig.head.rotation.y = Math.sin(p * 0.25) * 0.07;
    rig.head.rotation.x = -0.02;

    const legAmp = rig.gender === 'woman' ? 0.24 : 0.40;
    const kneeAmp = rig.gender === 'woman' ? 0.28 : 0.55;
    rig.leftHip.rotation.set(stride * legAmp, 0.05, 0.025);
    rig.leftKnee.rotation.x = Math.max(0, -stride) * kneeAmp + 0.05;
    rig.rightHip.rotation.set(-stride * legAmp, -0.05, -0.025);
    rig.rightKnee.rotation.x = Math.max(0, stride) * kneeAmp + 0.05;

    rig.leftShoulder.rotation.set(-stride * 0.34, 0, 0.09);
    rig.leftElbow.rotation.x = -0.22 - Math.max(0, stride) * 0.28;
    rig.rightShoulder.rotation.set(stride * 0.34, 0, -0.09);
    rig.rightElbow.rotation.x = -0.22 - Math.max(0, -stride) * 0.28;
    return;
  }

  // Relaxed natural adult idle stance
  const p = t * 1.6 + seed * 1.3;
  rig.hips.position.y = baseHipY + Math.sin(p) * 0.005;
  rig.hips.rotation.y = Math.sin(p * 0.32) * 0.025;
  rig.torso.rotation.set(Math.sin(p) * 0.012, Math.sin(p * 0.28) * 0.025, 0);
  rig.head.rotation.set(Math.sin(p * 0.42 + 0.8) * 0.03, Math.sin(p * 0.35) * 0.14, Math.sin(p * 0.24) * 0.02);

  rig.leftHip.rotation.set(0.015, 0.09, 0.035);
  rig.leftKnee.rotation.x = 0.03;
  rig.rightHip.rotation.set(-0.015, -0.09, -0.035);
  rig.rightKnee.rotation.x = 0.03;

  rig.leftShoulder.rotation.set(0.05 + Math.sin(p * 0.45) * 0.025, 0, 0.095 + Math.sin(p) * 0.012);
  rig.leftElbow.rotation.x = -0.20 - Math.sin(p) * 0.025;
  rig.rightShoulder.rotation.set(0.05 - Math.sin(p * 0.45) * 0.025, 0, -0.095 - Math.sin(p) * 0.012);
  rig.rightElbow.rotation.x = -0.20 - Math.sin(p) * 0.025;
}
