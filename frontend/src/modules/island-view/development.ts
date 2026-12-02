/**
 * Community development level 0–4 (requirement.md v1.55 §7.4, §9): what players see instead of
 * Vitality. Same rule as the server's `gamecore.development_level()` and the World Map:
 * 0 no Welcome sign · 1 Welcome sign · 2 + the first persona place · 3 + the Community hall ·
 * 4 + the signature landmark. A building counts once built (or upgrading past level 1).
 */
import { buildingSpec } from './plan/buildingTree';
import type { BuildingView } from './types';

export function developmentLevel(buildings: Pick<BuildingView, 'key' | 'status' | 'level'>[]): number {
  const built = buildings.filter((b) => b.status === 'built' || b.level > 1);
  const has = (test: (key: string) => boolean) => built.some((b) => test(b.key));
  const spec = (key: string) => buildingSpec(key);
  if (!has((k) => k === 'welcome-sign')) return 0;
  if (has((k) => spec(k)?.track === 'persona' && spec(k)?.step === 4)) return 4;
  if (has((k) => k === 'community-hall')) return 3;
  if (has((k) => spec(k)?.track === 'persona' && spec(k)?.step === 1)) return 2;
  return 1;
}
