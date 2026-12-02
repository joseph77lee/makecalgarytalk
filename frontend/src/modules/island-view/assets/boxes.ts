/**
 * Box parts: every MVP model is a list of coloured boxes (requirement.md §19.0).
 * Parts are drawn in batches with one InstancedMesh per material layer, so the
 * draw-call count stays flat however many houses or trees an island has.
 */

/**
 * solid = lit and shadowed, glow = unlit bright (lit windows, lamps), ghost = translucent silhouette,
 * mist = faint future land, sway = solid that moves with the wind (leaves, flags; §10.4).
 * A few things move on their own, kept rare so islands stay calm (M29): bob = solid that rises and
 * falls gently (boats, ducks, birds), jet = translucent water that springs up and down (fountains,
 * splash parks), flicker = glowing flame that flickers (fire pits).
 */
export type Layer = 'solid' | 'glow' | 'ghost' | 'mist' | 'sway' | 'bob' | 'jet' | 'flicker';

export interface BoxPart {
  layer: Layer;
  /** Centre position. */
  p: [number, number, number];
  /** Size. */
  s: [number, number, number];
  c: string;
  /** Euler rotation (radians). */
  r?: [number, number, number];
  /**
   * What the part is, for weather and time of day (requirement.md v1.40 §10.4): `roof` gets snow
   * when snow lies; `village-window` is a house window, lit at night on every house (v1.48 §7.2);
   * `water` is water a model draws itself (a landmark's lake): it takes the island's water colour,
   * so it matches the real water next to it and turns icy with snow (v1.48 §7.6b); `ground` is a
   * flat surface on the ground (a court, a field, its lines) that snow covers fully (v1.55 §7.6c).
   */
  tag?: 'roof' | 'village-window' | 'water' | 'ground';
}

/** Box helper with the BOTTOM at y (easier to stack than centres). */
export function box(
  layer: Layer,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  c: string,
  r?: [number, number, number],
): BoxPart {
  return { layer, p: [x, y + h / 2, z], s: [w, h, d], c, ...(r ? { r } : {}) };
}

export const translate = (parts: BoxPart[], x: number, z: number): BoxPart[] =>
  parts.map((b) => ({ ...b, p: [b.p[0] + x, b.p[1], b.p[2] + z] }));

/** Parts that move with the wind (solid ones only). */
export const asSway = (parts: BoxPart[]): BoxPart[] => parts.map((b) => (b.layer === 'solid' ? { ...b, layer: 'sway' } : b));

/** Parts that rise and fall gently on their own (solid ones only). */
export const asBob = (parts: BoxPart[]): BoxPart[] => parts.map((b) => (b.layer === 'solid' ? { ...b, layer: 'bob' } : b));

export const asGhost = (parts: BoxPart[], c: string): BoxPart[] =>
  parts.map((b) => ({ ...b, layer: 'ghost', c }));
