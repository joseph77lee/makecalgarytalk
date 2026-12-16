/**
 * Pure progress calculation for the initial 3D map loading overlay (requirement.md v2.8).
 * Kept in its own module so React Fast Refresh only sees components in Loading.tsx.
 */

export interface MapLoadStage {
  pct: number;
  label: string;
  done: boolean;
}

/** Computes a smooth, bounded progress percentage and stage text for the initial 3D map load. */
export function mapLoadStage(chunkReady: boolean, sceneReady: boolean, assetProgress: number, assetActive: boolean): MapLoadStage {
  const clamped = Number.isFinite(assetProgress) ? Math.max(0, Math.min(100, assetProgress)) : 0;
  if (!chunkReady) return { pct: 18, label: 'Loading Calgary map…', done: false };
  if (!sceneReady) return { pct: Math.round(28 + clamped * 0.47), label: 'Building Fort Calgary & houses…', done: false };
  if (assetActive && clamped < 100) return { pct: Math.round(78 + clamped * 0.18), label: 'Placing neighbours & trees…', done: false };
  return { pct: 100, label: 'Ready', done: true };
}
