import { describe, expect, it } from 'vitest';
import manifest from './polyforkModels.json';
import { buildingModelKey, SPECS } from './buildingSpecs';
import { houseVariant } from './houseAssets';

const MODELS = manifest.models as Record<string, unknown>;

describe('building models', () => {
  it('gives the showcase buildings a model that is in the manifest, and keeps the rest code-built', () => {
    for (const key of ['well', 'blacksmith', 'stable', 'schoolhouse', 'village_school', 'ferry_landing', 'lookout', 'bakery', 'village_bakery']) {
      const m = buildingModelKey(key, 'b-1', houseVariant);
      expect(m, key).not.toBeNull();
      expect(MODELS[m!], m!).toBeTruthy();
    }
    for (const key of ['general_store', 'hotel', 'library', 'fire_hall', 'nope']) expect(buildingModelKey(key, 'b-1', houseVariant)).toBeNull();
    // Every catalogue key still has a code-built shape (the fallback).
    for (const key of Object.keys(SPECS)) expect(SPECS[key as keyof typeof SPECS]).toBeTruthy();
  });

  it('mixes the two stable models by building id, fixed per building', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `building-${i}`);
    const keys = ids.map((id) => buildingModelKey('stable', id, houseVariant));
    expect(new Set(keys)).toEqual(new Set(['building.stable', 'building.stable.b']));
    expect(keys.filter((k) => k === 'building.stable.b').length).toBeGreaterThan(60);
    for (const id of ids.slice(0, 10)) expect(buildingModelKey('stable', id, houseVariant)).toBe(buildingModelKey('stable', id, houseVariant));
    // A single-model building never gets a second model.
    for (const id of ids) expect(buildingModelKey('well', id, houseVariant)).toBe('building.well');
  });
});
