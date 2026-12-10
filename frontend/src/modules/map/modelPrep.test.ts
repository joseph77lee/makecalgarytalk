import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { isGlass, isRoof, prepareModel } from './modelPrep';

/** A small house in metres: walls, a blue window on the front, a sloped roof. */
function toyHouse(): THREE.Object3D {
  const root = new THREE.Group();
  const add = (g: THREE.BufferGeometry, colour: string) => {
    const n = g.toNonIndexed();
    const c = new THREE.Color(colour);
    const arr = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    root.add(new THREE.Mesh(n, new THREE.MeshStandardMaterial()));
  };
  const walls = new THREE.BoxGeometry(6, 3, 5);
  walls.translate(0, 1.5, 0);
  add(walls, '#8a6240');
  const pane = new THREE.PlaneGeometry(1, 1);
  pane.translate(1.5, 1.6, 2.52);
  add(pane, '#1b2f6b');
  const roof = new THREE.ConeGeometry(4.2, 2, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 4, 0);
  add(roof, '#5a4433');
  root.position.set(10, 0, -4);
  return root;
}

describe('face marks', () => {
  it('finds bluish wall panes', () => {
    expect(isGlass(0, 0.05, 0.08, 0.3)).toBe(true);
    expect(isGlass(0.9, 0.05, 0.08, 0.3)).toBe(false);
    expect(isGlass(0, 0.5, 0.3, 0.2)).toBe(false);
  });
  it('finds roofs high up', () => {
    expect(isRoof(0.7, 4, 5)).toBe(true);
    expect(isRoof(0.7, 0.2, 5)).toBe(false);
    expect(isRoof(0, 4, 5)).toBe(false);
  });
});

describe('prepareModel', () => {
  const m = prepareModel(toyHouse(), 3);
  const box = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute);
  it('scales to the width, stands on the ground and centres', () => {
    expect(Math.max(m.size.w, m.size.d)).toBeCloseTo(3, 5);
    expect(box.min.y).toBeCloseTo(0, 5);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 5);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 5);
  });
  it('marks the roof for paint and the pane as glass', () => {
    const paint = m.geometry.attributes.paint;
    const glass = m.geometry.attributes.glass;
    let painted = 0;
    let lit = 0;
    for (let i = 0; i < paint.count; i++) {
      if (paint.getX(i) > 0) painted++;
      if (glass.getX(i) > 0) lit++;
    }
    expect(painted).toBeGreaterThan(0);
    expect(lit).toBe(6);
  });
  it('turns the model when asked', () => {
    const turned = prepareModel(toyHouse(), 3, 90);
    expect(turned.size.w).toBeLessThan(turned.size.d);
  });
});
