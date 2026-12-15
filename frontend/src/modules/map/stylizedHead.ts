/**
 * Clean, warm, non-uncanny stylized low-poly character heads & slim fitted winter beanies.
 * Replaces the heavily sculpted Polyfork `-base` head vertices (keeping the animated skeleton,
 * clothes, walk/run clips and proportions intact) so characters look charming, consistent, and
 * human up close while cutting head triangles by ~80%.
 */
import * as THREE from 'three';

export interface HeadSpec {
  /** Radius of the head in Head-bone local space (typically ~0.092–0.098 for Polyfork `-base`). */
  radius: number;
  skin: string;
  hair: string;
  style: 'short' | 'bun' | 'bearded';
  beanieColor: string;
  /** Optional wide-brim frontier hat shown when the winter beanie is off. */
  frontierHat?: string;
}

export interface BuiltHead {
  group: THREE.Group;
  /** Top crown hair hidden when wearing the winter beanie (sideburns/back bun stay visible). */
  crownHair: THREE.Object3D;
  /** Slim fitted knit winter beanie (toggled in winter). */
  beanie: THREE.Group;
  /** Optional frontier hat (shown when beanie is off). */
  hat: THREE.Group | null;
}

/**
 * Strips triangles weighted strongly to the `Head` bone from a Polyfork `body` SkinnedMesh,
 * leaving the neck base, torso, arms, hands and legs untouched.
 */
export function stripHeadTriangles(bodyMesh: THREE.SkinnedMesh): void {
  const headIdx = bodyMesh.skeleton.bones.findIndex((b) => /^Head$/i.test(b.name));
  if (headIdx < 0) return;

  const src = bodyMesh.geometry;
  const si = src.attributes.skinIndex;
  const sw = src.attributes.skinWeight;
  if (!si || !sw) return;

  const isHeadVertex = (v: number): boolean => {
    const indices = [si.getX(v), si.getY(v), si.getZ(v), si.getW(v)];
    const weights = [sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v)];
    let w = 0;
    for (let k = 0; k < 4; k++) if (Math.round(indices[k]) === headIdx) w += weights[k];
    return w > 0.35;
  };

  if (src.index) {
    const arr = src.index.array;
    const kept: number[] = [];
    for (let i = 0; i < arr.length; i += 3) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      if (isHeadVertex(a) || isHeadVertex(b) || isHeadVertex(c)) continue;
      kept.push(a, b, c);
    }
    const next = src.clone();
    next.setIndex(kept);
    bodyMesh.geometry = next;
  } else {
    const pos = src.attributes.position;
    const kept: number[] = [];
    for (let i = 0; i < pos.count; i += 3) {
      if (isHeadVertex(i) || isHeadVertex(i + 1) || isHeadVertex(i + 2)) continue;
      kept.push(i, i + 1, i + 2);
    }
    const next = src.clone();
    next.setIndex(kept);
    bodyMesh.geometry = next;
  }
}

/** Builds a clean, sculpted oval head geometry with a gentle jaw taper. */
function makeOvalHeadGeometry(r: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 16, 12);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Gentle vertical elongation + subtle chin taper below equator
    y *= 1.12;
    if (y < 0) {
      const t = Math.min(1, -y / (r * 1.12));
      const taper = 1 - t * 0.16;
      x *= taper;
      z *= 1 - t * 0.08;
    }
    // Slight front flattening so eyes/face sit cleanly on the front plane
    if (z > r * 0.6) z = r * 0.6 + (z - r * 0.6) * 0.88;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Builds a warm, charming stylized low-poly head, hairstyle, and slim fitted winter beanie. */
export function buildStylizedHead(spec: HeadSpec): BuiltHead {
  const r = spec.radius;
  const cy = r * 1.05; // head center above the Head bone pivot (neck top)
  const group = new THREE.Group();

  const skinCol = new THREE.Color(spec.skin);
  const skinMat = new THREE.MeshStandardMaterial({ color: skinCol, flatShading: false, roughness: 0.72 });
  const noseMat = new THREE.MeshStandardMaterial({
    color: skinCol.clone().lerp(new THREE.Color('#c8826b'), 0.14),
    flatShading: false,
    roughness: 0.75,
  });
  const blushMat = new THREE.MeshStandardMaterial({
    color: skinCol.clone().lerp(new THREE.Color('#d9786a'), 0.28),
    flatShading: false,
    roughness: 0.85,
  });
  const hairMat = new THREE.MeshStandardMaterial({ color: spec.hair, flatShading: true, roughness: 0.92 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#1f1916', flatShading: false, roughness: 0.28 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: '#f7f4ee', flatShading: false, roughness: 0.35 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: '#9c5f54', flatShading: false, roughness: 0.8 });

  // Seamless neck connector extending down into V-neck dresses and open collars (zero gap)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.52, r * 1.4, 10), skinMat);
  neck.position.set(0, r * 0.02, -r * 0.04);
  group.add(neck);

  // Main head
  const head = new THREE.Mesh(makeOvalHeadGeometry(r), skinMat);
  head.position.set(0, cy, 0);
  head.castShadow = true;
  group.add(head);

  // Subtle side ears
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(r * 0.18, 8, 6), skinMat);
    ear.scale.set(0.55, 1.05, 0.75);
    ear.position.set(s * r * 0.94, cy - r * 0.04, -r * 0.04);
    group.add(ear);
  }

  // Clear, friendly eyes with tiny sclera highlight & expressive brows
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(r * 0.125, 10, 8), eyeMat);
    eye.scale.set(0.88, 1.15, 0.52);
    eye.position.set(s * r * 0.34, cy + r * 0.04, r * 0.87);
    group.add(eye);

    // Subtle specular eye dot for lifelike warmth
    const glint = new THREE.Mesh(new THREE.SphereGeometry(r * 0.036, 6, 6), eyeWhiteMat);
    glint.position.set(s * r * 0.34 + r * 0.036, cy + r * 0.095, r * 0.92);
    group.add(glint);

    // Clean eyebrow well above the eye
    const brow = new THREE.Mesh(new THREE.BoxGeometry(r * 0.26, r * 0.048, r * 0.05), hairMat);
    brow.position.set(s * r * 0.34, cy + r * 0.25, r * 0.875);
    brow.rotation.z = s * (spec.style === 'bun' ? -0.07 : -0.04);
    group.add(brow);
  }

  // Gentle small rounded nose (no sharp flat-shaded shadow creases)
  const nose = new THREE.Mesh(new THREE.SphereGeometry(r * 0.095, 8, 6), noseMat);
  nose.scale.set(0.85, 1.1, 0.9);
  nose.position.set(0, cy - r * 0.12, r * 0.92);
  group.add(nose);

  // Soft warm cheek tint for women
  if (spec.style === 'bun') {
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(r * 0.16, 8, 6), blushMat);
      cheek.scale.set(1.0, 0.65, 0.35);
      cheek.position.set(s * r * 0.48, cy - r * 0.16, r * 0.78);
      group.add(cheek);
    }
  }

  // Friendly mouth or neat beard/mustache
  if (spec.style === 'bearded') {
    // Full neat chin beard + mustache
    const beard = new THREE.Mesh(new THREE.SphereGeometry(r * 0.72, 10, 8, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52), hairMat);
    beard.scale.set(1.02, 0.95, 0.95);
    beard.position.set(0, cy - r * 0.38, r * 0.26);
    group.add(beard);
    const stache = new THREE.Mesh(new THREE.BoxGeometry(r * 0.52, r * 0.11, r * 0.18), hairMat);
    stache.position.set(0, cy - r * 0.28, r * 0.86);
    group.add(stache);
  } else {
    // Subtle warm smile curve
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(r * 0.14, r * 0.024, 6, 10, Math.PI * 0.75), mouthMat);
    mouth.rotation.z = Math.PI * 1.125;
    mouth.position.set(0, cy - r * 0.28, r * 0.87);
    group.add(mouth);
  }

  // Lower/side/back hair (stays visible naturally underneath the winter beanie!)
  const baseHair = new THREE.Group();
  const backHair = new THREE.Mesh(new THREE.SphereGeometry(r * 1.03, 12, 8, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.52), hairMat);
  backHair.scale.set(0.98, 1.04, 1.02);
  backHair.position.set(0, cy + r * 0.02, -r * 0.12);
  baseHair.add(backHair);

  if (spec.style === 'bun') {
    // Soft side-swept waves framing the temples + neat low bun at back
    for (const s of [-1, 1]) {
      const sideWave = new THREE.Mesh(new THREE.SphereGeometry(r * 0.34, 8, 6), hairMat);
      sideWave.scale.set(0.65, 1.4, 1.0);
      sideWave.position.set(s * r * 0.82, cy + r * 0.06, r * 0.18);
      baseHair.add(sideWave);
    }
    const bun = new THREE.Mesh(new THREE.SphereGeometry(r * 0.44, 10, 8), hairMat);
    bun.position.set(0, cy - r * 0.08, -r * 1.08);
    bun.castShadow = true;
    baseHair.add(bun);
  } else {
    // Neat sideburns
    for (const s of [-1, 1]) {
      const sb = new THREE.Mesh(new THREE.BoxGeometry(r * 0.16, r * 0.46, r * 0.34), hairMat);
      sb.position.set(s * r * 0.9, cy + r * 0.1, r * 0.12);
      baseHair.add(sb);
    }
  }
  group.add(baseHair);

  // Top crown hair (tilted cleanly back behind the forehead so eyes/brows stay 100% clear)
  const crownHair = new THREE.Group();
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 1.04, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat);
  cap.scale.set(1.0, 1.05, 1.03);
  cap.position.set(0, cy + r * 0.16, -r * 0.1);
  cap.rotation.x = -0.32;
  cap.castShadow = true;
  crownHair.add(cap);

  if (spec.style === 'bun') {
    // Gentle center-parted waves high along the hairline (never covering eyebrows)
    for (const s of [-1, 1]) {
      const bang = new THREE.Mesh(new THREE.SphereGeometry(r * 0.38, 8, 6), hairMat);
      bang.scale.set(1.18, 0.52, 0.72);
      bang.position.set(s * r * 0.44, cy + r * 0.72, r * 0.46);
      bang.rotation.z = -s * 0.44;
      crownHair.add(bang);
    }
  } else {
    // Neat swept top hair sitting cleanly above the forehead
    const front = new THREE.Mesh(new THREE.BoxGeometry(r * 1.44, r * 0.28, r * 0.62), hairMat);
    front.position.set(0, cy + r * 0.86, r * 0.22);
    front.rotation.x = -0.15;
    crownHair.add(front);
  }
  group.add(crownHair);

  // Slim, snug, naturally proportioned Canadian winter knit beanie (NEVER oversized like a helmet!)
  const beanie = new THREE.Group();
  const mainCol = new THREE.Color(spec.beanieColor);
  const cuffCol = mainCol.clone().multiplyScalar(0.84);
  const pomCol = mainCol.clone().lerp(new THREE.Color('#f4efe4'), 0.48);
  const cuffMat = new THREE.MeshStandardMaterial({ color: cuffCol, flatShading: true, roughness: 0.96 });
  const domeMat = new THREE.MeshStandardMaterial({ color: mainCol, flatShading: true, roughness: 0.96 });
  const pomMat = new THREE.MeshStandardMaterial({ color: pomCol, flatShading: true, roughness: 0.98 });

  // Snug thin folded cuff sitting cleanly along the upper hairline (well above eyebrows!)
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.07, r * 0.28, 14), cuffMat);
  cuff.position.set(0, cy + r * 0.46, -r * 0.08);
  cuff.rotation.x = -0.24;
  cuff.castShadow = true;
  beanie.add(cuff);

  // Low-profile snug knit dome hugging the skull closely
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r * 1.04, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.54), domeMat);
  dome.scale.set(1.0, 0.78, 1.04);
  dome.position.set(0, cy + r * 0.52, -r * 0.11);
  dome.rotation.x = -0.24;
  dome.castShadow = true;
  beanie.add(dome);

  // Small tasteful knit pom-pom
  const pom = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.24, 0), pomMat);
  pom.position.set(0, cy + r * 1.32, -r * 0.34);
  pom.castShadow = true;
  beanie.add(pom);
  group.add(beanie);

  // Optional wide-brim frontier hat (shown when beanie is off)
  let hat: THREE.Group | null = null;
  if (spec.frontierHat) {
    hat = new THREE.Group();
    const hatMat = new THREE.MeshStandardMaterial({ color: spec.frontierHat, flatShading: true, roughness: 0.92 });
    const bandMat = new THREE.MeshStandardMaterial({ color: '#3b2517', flatShading: true, roughness: 0.9 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.65, r * 1.72, r * 0.07, 14), hatMat);
    brim.position.set(0, cy + r * 0.72, -r * 0.08);
    brim.rotation.x = -0.14;
    brim.castShadow = true;
    hat.add(brim);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 1.0, r * 0.14, 12), bandMat);
    band.position.set(0, cy + r * 0.82, -r * 0.1);
    band.rotation.x = -0.14;
    hat.add(band);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.74, r * 0.94, r * 0.58, 12), hatMat);
    crown.position.set(0, cy + r * 1.12, -r * 0.14);
    crown.rotation.x = -0.14;
    crown.castShadow = true;
    hat.add(crown);
    group.add(hat);
  }

  return { group, crownHair, beanie, hat };
}
