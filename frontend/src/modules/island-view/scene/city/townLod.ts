/**
 * Which chunks of the World Map's towns get the full island models (M32; requirement.md v1.59 §9:
 * island models only when zoomed in, light blocks otherwise; never all communities at once).
 *
 * The map camera is orthographic, looking at `view` from the south at about 38° above the ground,
 * so a screen of w × h pixels at `zoom` pixels per unit shows w / zoom units across and about
 * 1.63 × h / zoom units of ground from top to bottom.
 */
const DEV_DETAIL = import.meta.env.DEV && typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('detail')) : NaN;
/** Zoom (pixels per map unit) above which the chunks on screen get the full models. `?detail=N` overrides it on the dev server (phone checks). */
export const DETAIL_ZOOM = Number.isFinite(DEV_DETAIL) && DEV_DETAIL > 0 ? DEV_DETAIL : 18;
/** At most this many chunks get the full models at once (the nearest to the middle of the screen). */
export const MAX_DETAIL_CHUNKS = 12;
/** Ground depth seen per unit of screen height (1 / sin of the camera's elevation). */
const GROUND_DEPTH = 1.63;

export interface ChunkPos {
  key: string;
  cx: number;
  cz: number;
}

export function detailedChunks(chunks: ChunkPos[], view: { zoom: number; x: number; z: number }, screen: { w: number; h: number }, chunkSize: number): Set<string> {
  if (view.zoom <= DETAIL_ZOOM) return new Set();
  const halfW = screen.w / (2 * view.zoom) + chunkSize / 2;
  const halfD = (GROUND_DEPTH * screen.h) / (2 * view.zoom) + chunkSize / 2;
  return new Set(
    chunks
      .filter((c) => Math.abs(c.cx - view.x) <= halfW && Math.abs(c.cz - view.z) <= halfD)
      .sort((a, b) => Math.hypot(a.cx - view.x, a.cz - view.z) - Math.hypot(b.cx - view.x, b.cz - view.z))
      .slice(0, MAX_DETAIL_CHUNKS)
      .map((c) => c.key),
  );
}
