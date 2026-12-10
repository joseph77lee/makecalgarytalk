import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { headingOf } from './compassLink';

const t = new THREE.Vector3(0, 0, 0);
describe('headingOf', () => {
  it('is 0 looking north (camera south of the target)', () => expect(headingOf(new THREE.Vector3(0, 30, 40), t)).toBeCloseTo(0));
  it('is a quarter turn looking west (camera east)', () => expect(headingOf(new THREE.Vector3(40, 30, 0), t)).toBeCloseTo(Math.PI / 2));
  it('is a half turn looking south', () => expect(Math.abs(headingOf(new THREE.Vector3(0, 30, -40), t))).toBeCloseTo(Math.PI));
});
