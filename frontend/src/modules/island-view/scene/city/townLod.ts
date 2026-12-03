/**
 * Which towns on the World Map get the full island models (M32; requirement.md v1.59 §9: island
 * models only when zoomed in, light blocks otherwise; never all communities at once).
 * Operator decision 2026-12-03: full models only at the map's closest zoom, for the towns on
 * screen and a margin around it, so dragging never shows blocks at the edge.
 *
 * The map camera is orthographic, looking at `view` from the south at about 38° above the ground,
 * so a screen of w × h pixels at `zoom` pixels per unit shows w / zoom units across and about
 * 1.63 × h / zoom units of ground from top to bottom.
 */
/** The map's closest zoom (pixels per map unit). */
export const MAX_ZOOM = 60;
const DEV_DETAIL = import.meta.env.DEV && typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('detail')) : NaN;
/** Zoom from which towns get the full models (the closest zoom; pinch zoom may stop a hair short). `?detail=N` overrides it on the dev server. */
export const DETAIL_ZOOM = Number.isFinite(DEV_DETAIL) && DEV_DETAIL > 0 ? DEV_DETAIL : MAX_ZOOM * 0.95;
/** Map units around the screen whose towns are ready in full before a drag brings them in (the camera reports every 3 units). */
export const DETAIL_MARGIN = 5;
/** Cap on towns with full models at once; towns on screen always get them, the margin fills up to this. */
export const MAX_DETAIL_TOWNS = 16;
/** Ground depth seen per unit of screen height (1 / sin of the camera's elevation). */
const GROUND_DEPTH = 1.63;

export interface TownArea {
  key: string;
  /** Ground area: x0, z0, x1, z1. */
  bounds: [number, number, number, number];
}

export function detailedChunks(towns: TownArea[], view: { zoom: number; x: number; z: number }, screen: { w: number; h: number }): Set<string> {
  if (view.zoom < DETAIL_ZOOM) return new Set();
  const halfW = screen.w / (2 * view.zoom);
  const halfD = (GROUND_DEPTH * screen.h) / (2 * view.zoom);
  const overlaps = (t: TownArea, m: number) => t.bounds[0] <= view.x + halfW + m && t.bounds[2] >= view.x - halfW - m && t.bounds[1] <= view.z + halfD + m && t.bounds[3] >= view.z - halfD - m;
  const mid = (t: TownArea) => Math.hypot((t.bounds[0] + t.bounds[2]) / 2 - view.x, (t.bounds[1] + t.bounds[3]) / 2 - view.z);
  // towns on screen always; towns in the margin, nearest first, up to the cap
  const onScreen = towns.filter((t) => overlaps(t, 0));
  const margin = towns
    .filter((t) => !overlaps(t, 0) && overlaps(t, DETAIL_MARGIN))
    .sort((a, b) => mid(a) - mid(b))
    .slice(0, Math.max(0, MAX_DETAIL_TOWNS - onScreen.length));
  return new Set([...onScreen, ...margin].map((t) => t.key));
}
