/**
 * Characters built from the approved 2D concept sheets (`docs/references/3d-turnarounds/`) on the
 * Polyfork `-base` rig, so they share the skeleton, the Idle/Walk/Run clips and the art family of
 * every other person in the game.
 */
import { SKIN, type CharacterConfig, type OutfitRecipe } from './characterRig';

export interface ConceptCharacter {
  id: string;
  label: string;
  /** The 2D reference this was built from (repository path). */
  reference: string;
  config: CharacterConfig;
  outfit: OutfitRecipe;
}

/** Colours sampled from `fort-era-summer/adult_man_front.jpg`. */
export const FORT_ADULT_MAN_PALETTE = {
  shirt: '#e6dccb',
  vest: '#7a5639',
  button: '#3b281a',
  trousers: '#5f6973',
  boots: '#7a5a40',
} as const;

/**
 * Fort Era (1875) Adult Man, summer: plain cream shirt with rolled sleeves, a brown waistcoat
 * buttoned up with a V-neck, slate trousers and brown work boots, dark brown hair and full beard.
 * The farm worker's own clothes are the closest cut, so they are kept and re-coloured; his plaid
 * shirt is flattened and his open gilet is closed into the concept's four-button waistcoat.
 */
export function fortAdultManConcept(): ConceptCharacter {
  const P = FORT_ADULT_MAN_PALETTE;
  return {
    id: 'fort-adult-man',
    label: 'Fort Era Adult Man',
    reference: 'docs/references/3d-turnarounds/fort-era-summer/adult_man_front.jpg',
    config: {
      gender: 'man',
      ethnicity: 'european',
      hairstyle: 'side_part',
      hairColor: 'dark_brown',
      beard: true,
      expression: 'neutral',
      era: 'fort',
      season: 'summer',
      role: 'citizen',
    },
    outfit: {
      label: '1875 Fort Settler · Summer (2D concept)',
      nativeParts: [
        { part: 'garment-shirt', color: P.shirt, detail: 0 },
        // The open collar shows the chest, as in the concept (the patch is grey on the farm worker).
        { part: 'garment-tee', color: SKIN, detail: 0 },
        { part: 'garment-trousers', color: P.trousers, detail: 0.5 },
        { part: 'garment-boots', color: P.boots },
        {
          part: 'garment-gilet',
          color: P.vest,
          closeFront: { vBottom: 0.45, vTop: 0.7 },
          buttons: { count: 4, color: P.button, from: 0.12, to: 0.42 },
        },
      ],
      layers: [],
    },
  };
}
