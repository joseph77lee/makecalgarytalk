import { describe, expect, it } from 'vitest';
import { SKIN, isValidHairstyleFor } from './characterRig';
import { FORT_ADULT_MAN_PALETTE, fortAdultManConcept } from './conceptCharacters';

describe('fortAdultManConcept', () => {
  const c = fortAdultManConcept();
  const part = (name: string) => c.outfit.nativeParts.find((p) => p.part === name);

  it('wears the concept: plain shirt, buttoned waistcoat, slate trousers, boots, dark beard', () => {
    expect(part('garment-shirt')).toMatchObject({ color: FORT_ADULT_MAN_PALETTE.shirt, detail: 0 });
    expect(part('garment-gilet')?.closeFront).toBeDefined();
    expect(part('garment-gilet')?.buttons?.count).toBe(4);
    expect(part('garment-trousers')?.color).toBe(FORT_ADULT_MAN_PALETTE.trousers);
    expect(part('garment-boots')).toBeDefined();
    expect(part('garment-tee')?.color).toBe(SKIN);
    expect(c.config).toMatchObject({ gender: 'man', era: 'fort', season: 'summer', beard: true, hairColor: 'dark_brown' });
    expect(isValidHairstyleFor('man', c.config.hairstyle)).toBe(true);
  });

  it('keeps the buttons below the bottom of the V', () => {
    const g = part('garment-gilet')!;
    expect(g.buttons!.to).toBeLessThan(g.closeFront!.vBottom);
  });
});
