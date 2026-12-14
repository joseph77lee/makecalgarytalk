import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { headingOf, turnStep, turnTarget, TURN_STEP, wrapAngle } from './compassLink';

const t = new THREE.Vector3(0, 0, 0);
describe('headingOf', () => {
  it('is 0 looking north (camera south of the target)', () => expect(headingOf(new THREE.Vector3(0, 30, 40), t)).toBeCloseTo(0));
  it('is a quarter turn looking west (camera east)', () => expect(headingOf(new THREE.Vector3(40, 30, 0), t)).toBeCloseTo(Math.PI / 2));
  it('is a half turn looking south', () => expect(Math.abs(headingOf(new THREE.Vector3(0, 30, -40), t))).toBeCloseTo(Math.PI));
});

describe('turning', () => {
  it('wraps angles into (-π, π]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI / 2 - 2 * Math.PI)).toBeCloseTo(-Math.PI / 2);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI);
  });
  it('turns 45° per step and goes all the way round in 8 steps', () => {
    let h = 0;
    for (let i = 0; i < 8; i++) h = turnTarget(h, 'right');
    expect(Math.abs(wrapAngle(h))).toBeLessThan(1e-9);
    expect(turnTarget(0, 'left')).toBeCloseTo(TURN_STEP);
    expect(turnTarget(0, 'right')).toBeCloseTo(-TURN_STEP);
  });
  it('turns right from north to face east (camera west of the target)', () => {
    const east = headingOf(new THREE.Vector3(-40, 30, 0), t);
    expect(turnTarget(0, 'right') * 2).toBeCloseTo(east);
  });
  it('eases the short way round across ±π and stops when there', () => {
    const s = turnStep(Math.PI - 0.1, -Math.PI + 0.1, 0.016)!;
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(0.2);
    let h = 0;
    for (let i = 0; i < 200; i++) {
      const step = turnStep(h, TURN_STEP, 0.016);
      if (step === null) break;
      h += step;
    }
    expect(h).toBeCloseTo(TURN_STEP, 2);
    expect(turnStep(TURN_STEP, TURN_STEP, 0.016)).toBeNull();
  });
});
