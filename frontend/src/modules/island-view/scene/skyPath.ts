/**
 * Flight paths of passing birds (requirement.md v1.58 §7.3): every pass picks a heading and a
 * shape at random: straight across, a long curve, or circling over the island a turn or so before
 * flying on. Pure (x, z on the ground plane; the height is the caller's), so it is tested.
 */
export type PathShape = 'straight' | 'curve' | 'circle';

export interface SkyPathPlan {
  shape: PathShape;
  /** Heading of the way in, radians (0 = +x). */
  heading: number;
  /** +1 or −1: which way it curves or circles. */
  turn: 1 | -1;
  /** Seconds the pass takes. */
  seconds: number;
}

const SECONDS: Record<PathShape, number> = { straight: 12, curve: 14, circle: 22 };

/** The pass number `n` of a visit: the same `n` and `seed` always give the same path. */
export function skyPathPlan(n: number, seed: number): SkyPathPlan {
  const r = (k: number) => {
    const x = Math.sin((n + 1) * 12.9898 + seed * 78.233 + k * 37.719) * 43758.5453;
    return x - Math.floor(x);
  };
  const pick = r(1);
  const shape: PathShape = pick < 0.4 ? 'straight' : pick < 0.7 ? 'curve' : 'circle';
  return { shape, heading: r(2) * Math.PI * 2, turn: r(3) < 0.5 ? 1 : -1, seconds: SECONDS[shape] };
}

/** Where a bird is at progress k (0 = coming in, 1 = gone) of a pass; `span` = sky width, `radius` = island radius. */
export function skyPathAt(p: SkyPathPlan, k: number, span: number, radius: number): [number, number] {
  const dx = Math.cos(p.heading);
  const dz = Math.sin(p.heading);
  // sideways (left of the heading)
  const sx = -dz;
  const sz = dx;
  const half = span / 2;
  if (p.shape === 'straight') {
    const a = -half + k * span;
    return [dx * a, dz * a];
  }
  if (p.shape === 'curve') {
    const a = -half + k * span;
    const bulge = Math.sin(Math.PI * k) * radius * 0.7 * p.turn;
    return [dx * a + sx * bulge, dz * a + sz * bulge];
  }
  // circle: fly in to the circle, go round it about 1.25 times, leave along the heading
  const r = radius * 0.5;
  const start = Math.atan2(-dz, -dx); // the point of the circle facing the way in
  const turns = 1.25 * Math.PI * 2;
  const into = 0.2;
  const out = 0.8;
  if (k < into) {
    const f = k / into;
    const ex = -dx * half;
    const ez = -dz * half;
    return [ex + (Math.cos(start) * r - ex) * f, ez + (Math.sin(start) * r - ez) * f];
  }
  const round = Math.min(1, (k - into) / (out - into));
  const angle = start + p.turn * turns * round;
  const cx = Math.cos(angle) * r;
  const cz = Math.sin(angle) * r;
  if (k <= out) return [cx, cz];
  const f = (k - out) / (1 - out);
  return [cx + dx * half * 1.2 * f, cz + dz * half * 1.2 * f];
}
