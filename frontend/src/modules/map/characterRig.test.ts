import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ETHNICITY_PRESETS,
  EXPRESSIONS,
  HAIR_COLORS,
  HAIRSTYLES,
  applyFacialExpression,
  defaultHairstyleFor,
  isValidHairstyleFor,
  resolveOutfit,
  type CharacterEra,
  type CharacterGender,
  type CharacterRole,
  type CharacterSeason,
  type EthnicityId,
} from './characterRig';

const GENDERS: CharacterGender[] = ['man', 'woman'];
const ERAS: CharacterEra[] = ['fort', 'railway'];
const SEASONS: CharacterSeason[] = ['spring', 'summer', 'fall', 'winter'];
const ROLES: CharacterRole[] = ['citizen', 'rcmp', 'railway_official'];

describe('characterRig presets & validation', () => {
  it('provides 6 respectful ethnicity presets with valid hex skin, shadow, and lip palettes', () => {
    const keys = Object.keys(ETHNICITY_PRESETS) as EthnicityId[];
    expect(keys).toHaveLength(6);
    for (const id of keys) {
      const p = ETHNICITY_PRESETS[id];
      expect(p.skin).toMatch(/^#[0-9a-f]{6}$/i);
      expect(p.skinShadow).toMatch(/^#[0-9a-f]{6}$/i);
      expect(p.lipUpper).toMatch(/^#[0-9a-f]{6}$/i);
      expect(p.lipLine).toMatch(/^#[0-9a-f]{6}$/i);
      expect(p.lipLower).toMatch(/^#[0-9a-f]{6}$/i);
      expect(HAIR_COLORS[p.defaultHairColor]).toBeDefined();
    }
  });

  it('exposes 6 facial expressions including neutral and 5+ hairstyles per gender', () => {
    expect(EXPRESSIONS.map((e) => e.id)).toEqual(['neutral', 'happy', 'laugh', 'surprised', 'sad', 'angry']);
    expect(HAIRSTYLES.man.length).toBeGreaterThanOrEqual(5);
    expect(HAIRSTYLES.woman.length).toBeGreaterThanOrEqual(5);
    expect(isValidHairstyleFor('man', defaultHairstyleFor('man'))).toBe(true);
    expect(isValidHairstyleFor('woman', defaultHairstyleFor('woman'))).toBe(true);
    expect(isValidHairstyleFor('man', 'long_waves')).toBe(false);
    expect(isValidHairstyleFor('woman', 'side_part')).toBe(false);
  });
});

describe('resolveOutfit era × season × role rules', () => {
  it('returns a non-empty outfit recipe for every gender × era × season × role combination', () => {
    for (const gender of GENDERS) {
      for (const era of ERAS) {
        for (const season of SEASONS) {
          for (const role of ROLES) {
            const recipe = resolveOutfit(gender, era, season, role);
            expect(recipe.label.length).toBeGreaterThan(0);
            expect(recipe.nativeParts.length + recipe.donorParts.length).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });

  it('always hides garment-hair whenever a headwear part (beanie, hat, cap) is worn', () => {
    const headwearRe = /beanie|hat|cap|headscarf/i;
    for (const gender of GENDERS) {
      for (const era of ERAS) {
        for (const season of SEASONS) {
          for (const role of ROLES) {
            const recipe = resolveOutfit(gender, era, season, role);
            const hasHeadwear = recipe.donorParts.some((d) => headwearRe.test(d.partName));
            if (hasHeadwear) {
              expect(recipe.hidesHair).toBe(true);
            }
          }
        }
      }
    }
  });

  it('dresses every winter outfit in a warm coat and headwear while keeping summer hair visible for citizens', () => {
    for (const gender of GENDERS) {
      for (const era of ERAS) {
        const winter = resolveOutfit(gender, era, 'winter', 'citizen');
        const hasCoat =
          winter.nativeParts.some((p) => p.partName === 'garment-coat') ||
          winter.donorParts.some((p) => p.partName === 'garment-coat');
        expect(hasCoat).toBe(true);
        expect(winter.hidesHair).toBe(true);

        const summer = resolveOutfit(gender, era, 'summer', 'citizen');
        expect(summer.hidesHair).toBe(false);
      }
    }
  });

  it('distinguishes Fort Era (1875) citizen clothing from Railway Era (1883) citizen clothing', () => {
    const fortMan = resolveOutfit('man', 'fort', 'summer', 'citizen');
    const railMan = resolveOutfit('man', 'railway', 'summer', 'citizen');
    expect(fortMan.nativeParts.some((p) => p.partName === 'garment-gilet')).toBe(true);
    expect(railMan.donorParts.some((p) => p.partName === 'garment-jacket')).toBe(true);

    const fortWoman = resolveOutfit('woman', 'fort', 'summer', 'citizen');
    const railWoman = resolveOutfit('woman', 'railway', 'summer', 'citizen');
    expect(fortWoman.donorParts.some((p) => p.partName === 'garment-dress')).toBe(true);
    expect(railWoman.donorParts.some((p) => p.partName === 'garment-cardigan')).toBe(true);
  });
});

describe('applyFacialExpression', () => {
  it('activates only the chosen morph target and clamps blink weight to [0, 1]', () => {
    const mesh = new THREE.SkinnedMesh();
    mesh.morphTargetInfluences = [0, 0, 0, 0, 0, 0];

    applyFacialExpression(mesh, 'happy', 0.4);
    expect(mesh.morphTargetInfluences).toEqual([1, 0, 0, 0, 0, 0.4]);

    applyFacialExpression(mesh, 'angry', 2.0);
    expect(mesh.morphTargetInfluences).toEqual([0, 0, 0, 0, 1, 1]);

    applyFacialExpression(mesh, 'neutral', -0.5);
    expect(mesh.morphTargetInfluences).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
