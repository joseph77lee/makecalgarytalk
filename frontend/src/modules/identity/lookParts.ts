/** Labels for the villager look parts (requirement.md v1.52 §10.2), in the order the look indexes them. */
import { fixLook, type AvatarLook } from '../common';

export const HAIR_LABELS = ['Short', 'Long', 'Bun', 'Curly', 'Ponytail', 'Bald', 'Headscarf'] as const;
/** The headscarf's index: then the colour choice is the scarf's. */
export const HEADSCARF = 6;

/** A look with one part changed, the rules applied (always grown-up, v1.56). */
export function withPart<K extends keyof AvatarLook>(look: AvatarLook, key: K, value: AvatarLook[K]): AvatarLook {
  return fixLook({ ...look, [key]: value });
}
