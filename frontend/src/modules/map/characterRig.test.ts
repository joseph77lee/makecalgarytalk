import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CHARACTER_ERAS,
  ETHNICITY_PRESETS,
  EXPRESSIONS,
  HAIR_COLORS,
  HAIRSTYLES,
  applyFacialExpression,
  buttonGeometry,
  classifyFaceColours,
  defaultHairstyleFor,
  hairVisible,
  hasHeadwear,
  isValidHairstyleFor,
  resolveOutfit,
  reskin,
  retint,
  trimAbove,
  type CharacterGender,
  type CharacterRole,
  type CharacterSeason,
  type EthnicityId,
} from './characterRig';
import showcaseModels from './showcaseModels.json';

const GENDERS: CharacterGender[] = ['man', 'woman'];
const ERAS = CHARACTER_ERAS.map((e) => e.id);
const SEASONS: CharacterSeason[] = ['spring', 'summer', 'fall', 'winter'];
const ROLES: CharacterRole[] = ['citizen', 'rcmp', 'railway_official'];

function* everyOutfit() {
  for (const gender of GENDERS)
    for (const era of ERAS)
      for (const season of SEASONS)
        for (const role of ROLES) yield { gender, era, season, role, recipe: resolveOutfit(gender, era, season, role) };
}

/** Parts each base model really has (from the Polyfork files). */
const NATIVE_PARTS: Record<CharacterGender, string[]> = {
  man: ['garment-shirt', 'garment-tee', 'garment-trousers', 'garment-beard', 'garment-hair', 'garment-boots', 'garment-gilet'],
  woman: ['garment-coat', 'garment-shirt', 'garment-hair', 'garment-trousers', 'garment-shoes'],
};

describe('character presets', () => {
  it('has six skin tones with valid colours and default hair colours', () => {
    const keys = Object.keys(ETHNICITY_PRESETS) as EthnicityId[];
    expect(keys).toHaveLength(6);
    for (const id of keys) {
      expect(ETHNICITY_PRESETS[id].skin).toMatch(/^#[0-9a-f]{6}$/i);
      expect(HAIR_COLORS[ETHNICITY_PRESETS[id].defaultHairColor]).toBeDefined();
    }
  });

  it('has six expressions and five hairstyles per gender, validated by gender', () => {
    expect(EXPRESSIONS.map((e) => e.id)).toEqual(['neutral', 'happy', 'laugh', 'surprised', 'sad', 'angry']);
    expect(HAIRSTYLES.man).toHaveLength(5);
    expect(HAIRSTYLES.woman).toHaveLength(5);
    expect(isValidHairstyleFor('man', defaultHairstyleFor('man'))).toBe(true);
    expect(isValidHairstyleFor('woman', defaultHairstyleFor('woman'))).toBe(true);
    expect(isValidHairstyleFor('man', 'long_waves')).toBe(false);
    expect(isValidHairstyleFor('woman', 'side_part')).toBe(false);
  });

  it('offers past (two eras) and present', () => {
    expect(CHARACTER_ERAS.map((e) => e.group)).toEqual(['past', 'past', 'present']);
  });
});

describe('resolveOutfit', () => {
  it('dresses every gender × era × season × role in at least two pieces (a dress is top and bottom)', () => {
    for (const { recipe } of everyOutfit()) {
      expect(recipe.label.length).toBeGreaterThan(0);
      expect(recipe.nativeParts.length + recipe.layers.filter((l) => !l.headwear).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('only uses donors that are in the showcase manifest and native parts the base model has', () => {
    const keys = new Set(Object.keys(showcaseModels.models));
    for (const { gender, recipe } of everyOutfit()) {
      for (const l of recipe.layers) expect(keys.has(`wardrobe.${l.donor}`), `${l.donor}`).toBe(true);
      for (const p of recipe.nativeParts) expect(NATIVE_PARTS[gender]).toContain(p.part);
    }
    for (const gender of GENDERS)
      for (const h of HAIRSTYLES[gender]) if (h.donor) expect(keys.has(`wardrobe.${h.donor}`), h.donor).toBe(true);
  });

  it('wears headwear last-layer only and never shows long hair under it', () => {
    for (const { gender, recipe } of everyOutfit()) {
      for (const h of HAIRSTYLES[gender]) {
        if (hasHeadwear(recipe) && !h.underHat) expect(hairVisible(recipe, h)).toBe(false);
        if (!hasHeadwear(recipe)) expect(hairVisible(recipe, h)).toBe(true);
      }
      // Headwear parts are marked as such (so they are fitted over the hair).
      for (const l of recipe.layers) if (/beanie|hat|cap|beret|headscarf/i.test(l.part)) expect(l.headwear).toBe(true);
    }
  });

  it('gives every winter citizen a coat or padded jacket and something on the head, and keeps summer citizens bareheaded', () => {
    for (const gender of GENDERS) {
      for (const era of ERAS) {
        const winter = resolveOutfit(gender, era, 'winter', 'citizen');
        const coat = winter.nativeParts.some((p) => p.part === 'garment-coat') || winter.layers.some((l) => /coat|jacket/.test(l.part));
        expect(coat, `${gender} ${era}`).toBe(true);
        expect(hasHeadwear(winter), `${gender} ${era}`).toBe(true);
        expect(hasHeadwear(resolveOutfit(gender, era, 'summer', 'citizen')), `${gender} ${era}`).toBe(false);
      }
    }
  });

  it('looks different in each era', () => {
    for (const gender of GENDERS) {
      const looks = ERAS.map((era) =>
        JSON.stringify(resolveOutfit(gender, era, 'summer', 'citizen').layers.map((l) => `${l.donor}/${l.part}`)) +
        JSON.stringify(resolveOutfit(gender, era, 'summer', 'citizen').nativeParts),
      );
      expect(new Set(looks).size).toBe(ERAS.length);
    }
  });

  it('dresses the NWMP in red serge, tall boots and a campaign hat in the past eras', () => {
    for (const gender of GENDERS)
      for (const era of ['fort', 'railway'] as const) {
        const r = resolveOutfit(gender, era, 'summer', 'rcmp');
        expect(r.layers.find((l) => l.part === 'garment-shirt')?.color).toBe('#b3261e');
        expect(r.layers.some((l) => l.donor === 'lighthouse-keeper' && l.part === 'garment-boots')).toBe(true);
        expect(r.layers.some((l) => l.headwear && l.part === 'garment-hat')).toBe(true);
      }
  });

  it('never leaves the base bodies\' missing skin uncovered', () => {
    const covers = (recipe: ReturnType<typeof resolveOutfit>, re: RegExp) =>
      recipe.nativeParts.some((p) => re.test(p.part)) || recipe.layers.some((l) => re.test(l.part));
    for (const { gender, recipe, era, season, role } of everyOutfit()) {
      const what = `${gender} ${era} ${season} ${role}`;
      // Legs and feet: the man has none under his trousers and boots, the woman none under her trousers.
      expect(covers(recipe, /trousers|jeans|stockings|leggings/), what).toBe(true);
      expect(covers(recipe, /boots|shoes/), what).toBe(true);
      // The woman has no forearms under her coat sleeves: only long-sleeved tops.
      if (gender === 'woman') {
        expect(recipe.layers.some((l) => /tank-top|garment-tee$/.test(l.part)), what).toBe(false);
        if (role === 'rcmp') expect(recipe.layers.some((l) => l.donor === 'police-officer' && l.part === 'garment-shirt'), what).toBe(false);
      }
    }
  });
});

describe('classifyFaceColours', () => {
  it('finds eyes, eye whites, brows, painted scalp and lips from colour groups', () => {
    // A tiny synthetic head (Head-local metres): skin everywhere, features painted in flat colours.
    const pts: [number, number, number, [number, number, number]][] = [];
    const skin: [number, number, number] = [0.9, 0.65, 0.5];
    for (let i = 0; i < 200; i++) pts.push([(i % 10) * 0.01 - 0.05, (i / 10) * 0.012, 0.05, skin]);
    for (let i = 0; i < 6; i++) pts.push([i * 0.01 - 0.03, 0.15, 0.1, [0.1, 0.07, 0.05]]); // eyes
    for (let i = 0; i < 6; i++) pts.push([i * 0.01 - 0.03, 0.151, 0.1, [0.82, 0.65, 0.54]]); // eye whites
    for (let i = 0; i < 6; i++) pts.push([i * 0.01 - 0.03, 0.172, 0.1, [0.38, 0.15, 0.08]]); // brows
    for (let i = 0; i < 20; i++) pts.push([0, 0.1 + i * 0.006, -0.05, [0.42, 0.17, 0.1]]); // scalp
    for (let i = 0; i < 6; i++) pts.push([i * 0.005 - 0.015, 0.06, 0.12, [0.49, 0.2, 0.13]]); // lips
    const n = pts.length;
    const colors = new Float32Array(n * 3);
    const local = new Float32Array(n * 3);
    const w = new Float32Array(n).fill(1);
    pts.forEach(([x, y, z, c], i) => {
      local.set([x, y, z], i * 3);
      colors.set(c, i * 3);
    });
    const { regions, skinRef } = classifyFaceColours(colors, local, w);
    expect(skinRef).toEqual(skin.map((v) => Math.fround(v)));
    expect(regions[200]).toBe('eyeDark');
    expect(regions[206]).toBe('sclera');
    expect(regions[212]).toBe('brow');
    expect(regions[218]).toBe('scalp');
    expect(regions[238]).toBe('lip');
    expect(regions[0]).toBe('skin');
  });
});

describe('retint', () => {
  it('turns the main colour into the tint and keeps darker details darker', () => {
    const cols = new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1, 0.1, 0.1]);
    const out = retint(cols, '#ff0000');
    expect(out[0]).toBeCloseTo(1, 5);
    expect(out[1]).toBeCloseTo(0, 5);
    expect(out[9]).toBeLessThan(out[0] * 0.5);
  });

  it('flattens the pattern with detail 0 and keeps half of it with detail 0.5', () => {
    const cols = new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25]);
    const flat = retint(cols, '#808080', 1.8, 0);
    expect(flat[6]).toBeCloseTo(flat[0], 5);
    const half = retint(cols, '#808080', 1.8, 0.5);
    expect(half[6] / half[0]).toBeCloseTo(0.75, 2);
  });
});

describe('buttonGeometry', () => {
  it('puts the buttons down the front centre line, on the cloth, with its skin weights', () => {
    // A flat front panel 0.5 m tall at z = 0.1, weighted to bone 2.
    const pos: number[] = [];
    for (let y = 0; y <= 0.5; y += 0.025) for (let x = -0.2; x <= 0.2; x += 0.05) pos.push(x, y, 0.1);
    const n = pos.length / 3;
    const cloud = {
      pos: new Float32Array(pos),
      nrm: new Float32Array(n * 3),
      idx: new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? 2 : 0)),
      wts: new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)),
    };
    const g = buttonGeometry(cloud, { count: 4, color: '#3b281a', from: 0.1, to: 0.4 });
    const p = g.attributes.position;
    const ys = new Set<number>();
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(p.getX(i))).toBeLessThan(0.02);
      expect(p.getZ(i)).toBeGreaterThan(0.095);
      ys.add(Math.round(p.getY(i) * 20));
      expect(g.attributes.skinIndex.getX(i)).toBe(2);
      expect(g.attributes.skinWeight.getX(i)).toBe(1);
    }
    // Four buttons between 10% and 40% of the height (0.05–0.2 m).
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < p.count; i++) {
      minY = Math.min(minY, p.getY(i));
      maxY = Math.max(maxY, p.getY(i));
    }
    expect(minY).toBeGreaterThan(0.03);
    expect(maxY).toBeLessThan(0.22);
    expect(p.count).toBe(4 * 24);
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

describe('reskin', () => {
  it("turns the donor's skin patches into the character's skin tone and leaves cloth alone", () => {
    const donorSkin: [number, number, number] = [0.87, 0.65, 0.52];
    const original = new Float32Array([0.87, 0.65, 0.52, 0.1, 0.13, 0.23]);
    const out = reskin(original, new Float32Array([0.5, 0.5, 0.5, 0.2, 0.2, 0.2]), donorSkin, '#6e452e');
    const skin = new THREE.Color('#6e452e');
    expect(out[0]).toBeCloseTo(skin.r, 5);
    expect(out[2]).toBeCloseTo(skin.b, 5);
    expect([...out.slice(3)]).toEqual([0.2, 0.2, 0.2].map(Math.fround));
  });
});

describe('trimAbove', () => {
  it('drops the triangles that reach above the height', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 2, 0, 1, 2, 0, 0, 3, 0]), 3));
    g.setIndex([0, 1, 2, 3, 4, 5, 2, 3, 4]);
    expect(trimAbove(g, 1.5)).toEqual([0, 1, 2]);
  });
});
