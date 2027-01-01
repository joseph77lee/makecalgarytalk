/** Space left between a label kept inside and the screen's side (px). */
const SIDE_GAP = 8;

/** Where a label's middle goes so that all of it fits on the screen (centred when it is wider than that). */
export function insideX(x: number, labelWidth: number, screenWidth: number): number {
  const half = labelWidth / 2 + SIDE_GAP;
  return half * 2 >= screenWidth ? screenWidth / 2 : Math.min(screenWidth - half, Math.max(half, x));
}
