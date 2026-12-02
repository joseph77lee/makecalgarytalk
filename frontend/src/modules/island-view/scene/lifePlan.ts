import type { FeatureKey } from '../plan/features';
import WILDNESS from '../plan/wildness.json';
import FLIGHT_PATHS from '../plan/flightPaths.json';

/** Which visitors this session gets (decided once when the island opens). */
export interface LifePlan {
  balloon: boolean;
  rabbits: number;
  deer: number;
  cougar: boolean;
  geeseOnGround: number;
  /** Seconds between planes. */
  planeEvery: number;
  /**
   * Birds passing over this visit (v1.58 §7.3), at most one kind and often none: magpies anywhere,
   * gulls only over big water, Canada geese in a V only in the spring and fall migration.
   */
  skyBirds: SkyBirds;
}

export type SkyBirds = 'none' | 'magpies' | 'gulls' | 'geese';

/** Seconds between two passes of each kind (one pass takes about 12 s). */
export const SKY_BIRDS_EVERY: Record<Exclude<SkyBirds, 'none'>, number> = { magpies: 70, gulls: 60, geese: 180 };

/** What the sky can hold: big water (lakes, the rivers) and the migration months. */
export interface SkyContext {
  bigWater: boolean;
  migration: boolean;
}

/** Spring (March–May) and fall (September–November) migration, from the server's Calgary day. */
export function migrationSeason(calgaryDay: string): boolean {
  const month = Number(calgaryDay.slice(5, 7));
  return (month >= 3 && month <= 5) || (month >= 9 && month <= 11);
}

/** One kind of bird for this visit, or none. */
export function pickSkyBirds(sky: SkyContext, rand: () => number): SkyBirds {
  if (sky.migration && rand() < 0.25) return 'geese';
  if (sky.bigWater && rand() < 0.3) return 'gulls';
  if (rand() < 0.4) return 'magpies';
  return 'none';
}

/**
 * Seconds between planes (v1.58 §7.3): often under YYC's take-off and landing lines
 * (scripts/flight_paths.py: metres past the runway end), now and then a little further out, and
 * only rarely anywhere else.
 */
export function planeEvery(code: string): number {
  const past = (FLIGHT_PATHS as Record<string, number>)[code];
  if (past === undefined) return 300;
  return past <= 4000 ? 25 : 90;
}

/** 0 = city centre … 1 = city edge (scripts/wildness.py); unknown codes count as halfway. */
export function wildnessOf(code: string): number {
  return (WILDNESS as Record<string, number>)[code] ?? 0.4;
}

/** 0 = the smallest islands … 1 = big ones, from the number of risen land tiles. */
export function islandSize(landTiles: number): number {
  return Math.min(1, Math.max(0, (landTiles - 40) / 260));
}

/**
 * Wildlife by where the community is and how big its island is (requirement.md v1.41 §7.3):
 * downtown and inner city rarely see animals, communities near the city edge often do; small
 * islands get fewer. Deer and cougars need a park, hill, creek (deer: or water); geese need water.
 */
export function lifePlan(code: string, features: FeatureKey[], hasWater: boolean, landTiles: number, rand: () => number, sky: SkyContext = { bigWater: false, migration: false }): LifePlan {
  const wildFeature = features.some((f) => f === 'big-park' || f === 'hill' || f === 'creek');
  const w = wildnessOf(code);
  const size = islandSize(landTiles);
  const roomy = 0.4 + 0.6 * size;
  return {
    balloon: rand() < 0.35,
    rabbits: rand() < (0.1 + 0.45 * w) * roomy ? 1 + (size > 0.5 && rand() < 0.5 ? 1 : 0) : 0,
    deer: (wildFeature || hasWater) && rand() < 0.5 * w * roomy ? (size > 0.4 ? 2 : 1) : 0,
    cougar: wildFeature && w >= 0.6 && rand() < 0.06,
    geeseOnGround: hasWater && rand() < (0.02 + 0.18 * w) * roomy ? 1 : 0,
    planeEvery: planeEvery(code),
    skyBirds: pickSkyBirds(sky, rand),
  };
}
