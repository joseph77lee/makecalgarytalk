/**
 * Turns a loaded model (Polyfork GLB, vertex colours, no textures) into one flat-shaded geometry
 * ready for instancing on the map, scaled to a footprint width, standing on y = 0, centred.
 *
 * It also marks two kinds of faces, so every model gets the same treatment without hand-tuning:
 * - `paint` (> 0 on roof faces): the resident's house colour replaces the roof colour, keeping the
 *   model's light and dark stripes (the value is the face's brightness relative to the roof's);
 * - `glass` (1 on bluish window faces): windows glow at dusk and night.
 * Snow needs no mark: the material whitens upward faces in winter.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface PreparedModel {
  geometry: THREE.BufferGeometry;
  size: { w: number; d: number; h: number };
}

const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** A window pane: a wall-facing, darkish, blue face. */
export function isGlass(ny: number, r: number, g: number, b: number): boolean {
  return Math.abs(ny) < 0.35 && b > r * 1.15 && b >= g * 0.95 && lum(r, g, b) < 0.4;
}

/** A roof face: facing up or sloping, in the upper part of the model. */
export function isRoof(ny: number, centreY: number, height: number): boolean {
  return ny > 0.3 && centreY > height * 0.42;
}

/** Plain float copy of an attribute (positions may be quantized and normalized by meshopt). */
function floatAttribute(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, itemSize: number): THREE.BufferAttribute {
  const out = new Float32Array(a.count * itemSize);
  for (let i = 0; i < a.count; i++) {
    out[i * itemSize] = a.getX(i);
    if (itemSize > 1) out[i * itemSize + 1] = a.getY(i);
    if (itemSize > 2) out[i * itemSize + 2] = a.getZ(i);
  }
  return new THREE.BufferAttribute(out, itemSize);
}

export function prepareModel(root: THREE.Object3D, width: number, rotateDeg = 0): PreparedModel {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', floatAttribute(g.attributes.position, 3));
    out.applyMatrix4(mesh.matrixWorld);
    const colour = g.attributes.color;
    if (colour) {
      out.setAttribute('color', floatAttribute(colour, 3));
    } else {
      const c = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const base = c?.color ?? new THREE.Color('#999999');
      const arr = new Float32Array(out.attributes.position.count * 3);
      for (let i = 0; i < arr.length; i += 3) arr.set([base.r, base.g, base.b], i);
      out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    parts.push(out);
  });
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts);
  if (!merged) throw new Error('model: nothing to draw');
  if (rotateDeg) merged.rotateY((rotateDeg * Math.PI) / 180);

  // Scale to the footprint width, stand on the ground, centre on x and z.
  merged.computeBoundingBox();
  const box = merged.boundingBox!;
  const span = box.getSize(new THREE.Vector3());
  const s = width / Math.max(span.x, span.z);
  const centre = box.getCenter(new THREE.Vector3());
  merged.translate(-centre.x, -box.min.y, -centre.z);
  merged.scale(s, s, s);
  merged.computeVertexNormals();
  const size = { w: span.x * s, d: span.z * s, h: span.y * s };

  // Mark roof and glass faces.
  const pos = merged.attributes.position;
  const nor = merged.attributes.normal;
  const col = merged.attributes.color;
  const paint = new Float32Array(pos.count);
  const glass = new Float32Array(pos.count);
  let roofLum = 0;
  let roofCount = 0;
  const roofFaces: number[] = [];
  for (let f = 0; f < pos.count; f += 3) {
    const ny = (nor.getY(f) + nor.getY(f + 1) + nor.getY(f + 2)) / 3;
    const cy = (pos.getY(f) + pos.getY(f + 1) + pos.getY(f + 2)) / 3;
    const r = col.getX(f);
    const g = col.getY(f);
    const b = col.getZ(f);
    if (isGlass(ny, r, g, b)) glass.fill(1, f, f + 3);
    else if (isRoof(ny, cy, size.h)) {
      roofFaces.push(f);
      roofLum += lum(r, g, b);
      roofCount++;
    }
  }
  const mean = roofCount ? roofLum / roofCount : 1;
  for (const f of roofFaces) {
    const shade = Math.min(1.6, Math.max(0.5, lum(col.getX(f), col.getY(f), col.getZ(f)) / Math.max(1e-4, mean)));
    paint.fill(shade, f, f + 3);
  }
  merged.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
  merged.setAttribute('glass', new THREE.BufferAttribute(glass, 1));
  return { geometry: merged, size };
}
