import { describe, expect, it } from 'vitest';
import type { PlacedObject } from '../layout';
import { RISE_FIRST_S, RISE_GAP_S, placeKeys, risingPlaces, sameKeys } from './risingPlaces';

const site = (key: string, x: number, z: number): PlacedObject =>
  ({ id: `lot:${key}`, assetKey: 'construction-site', buildingKey: key, x, z, stage: 0, w: 2, d: 2, facing: 0, variant: 0, title: key, progress: 0, today: 0, level: 1 }) as unknown as PlacedObject;
const built = (key: string, x: number, z: number): PlacedObject =>
  ({ id: `lot:${key}`, assetKey: `building.${key}`, buildingKey: key, x, z, stage: 0, w: 2, d: 2, facing: 0, variant: 0, title: key, level: 1, upgrade: null, next: null }) as unknown as PlacedObject;
const tree = (x: number, z: number): PlacedObject => ({ id: `tree:${x},${z}`, assetKey: 'tree', x, z, stage: 0, variant: 0 }) as unknown as PlacedObject;

describe('places rising after the Welcome sign tutorial (v1.60 §7.6d)', () => {
  it('only places that were not drawn before rise, nearest to the Welcome sign first, one after another', () => {
    const before = placeKeys([site('welcome-sign', 0, 0), tree(1, 1)]);
    const after = [built('welcome-sign', 0, 0), tree(1, 1), site('rink', 6, 0), built('bus-stop', 2, 0), site('court', 0, -4)];
    const rising = risingPlaces(before, after, { x: 0, z: 0 });
    expect([...rising.keys()]).toEqual(['lot:bus-stop', 'lot:court', 'lot:rink']);
    expect([...rising.values()]).toEqual([RISE_FIRST_S, RISE_FIRST_S + RISE_GAP_S, RISE_FIRST_S + 2 * RISE_GAP_S]);
  });

  it('a construction site that became its building does not rise again; scenery never rises', () => {
    const before = placeKeys([site('court', 3, 3)]);
    expect(risingPlaces(before, [built('court', 3, 3), tree(0, 0)], { x: 0, z: 0 }).size).toBe(0);
  });

  it('equal distances keep a stable order', () => {
    const a = risingPlaces(new Set(), [site('b', 1, 0), site('a', -1, 0)], { x: 0, z: 0 });
    const b = risingPlaces(new Set(), [site('a', -1, 0), site('b', 1, 0)], { x: 0, z: 0 });
    expect([...a.keys()]).toEqual([...b.keys()]);
  });

  it('compares place sets', () => {
    expect(sameKeys(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(sameKeys(new Set(['a']), new Set(['a', 'b']))).toBe(false);
    expect(sameKeys(new Set(['a', 'c']), new Set(['a', 'b']))).toBe(false);
  });
});
