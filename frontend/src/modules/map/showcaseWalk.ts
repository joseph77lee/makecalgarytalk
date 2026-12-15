/**
 * A walking track for the showcase: an oval (two straight lanes joined by half circles), so the
 * characters really travel while their Walk plays, showing their side on the straights and their
 * front and back on the turns.
 */
export interface OvalTrack {
  cx: number;
  cz: number;
  /** Length of each straight lane (metres). */
  straight: number;
  /** Radius of the turns (metres); the lanes are 2 × radius apart. */
  radius: number;
}

export interface TrackPose {
  x: number;
  z: number;
  /** Rotation about Y so a model facing +Z faces the way it walks. */
  heading: number;
}

export function ovalLength(o: OvalTrack): number {
  return 2 * o.straight + 2 * Math.PI * o.radius;
}

/**
 * Where a walker is after `s` metres along the track (wraps; negative works too). It starts at the
 * left end of the front lane (nearer +Z) walking towards +X, turns at the right end, comes back
 * along the back lane and turns again.
 */
export function ovalPose(o: OvalTrack, s: number): TrackPose {
  const len = ovalLength(o);
  let d = ((s % len) + len) % len;
  const half = o.straight / 2;
  const turn = Math.PI * o.radius;
  if (d < o.straight) return { x: o.cx - half + d, z: o.cz + o.radius, heading: Math.PI / 2 };
  d -= o.straight;
  if (d < turn) {
    // Right turn: round the centre (cx + half, cz) from the front lane to the back lane.
    const a = d / o.radius;
    return { x: o.cx + half + Math.sin(a) * o.radius, z: o.cz + Math.cos(a) * o.radius, heading: Math.PI / 2 + a };
  }
  d -= turn;
  if (d < o.straight) return { x: o.cx + half - d, z: o.cz - o.radius, heading: -Math.PI / 2 };
  d -= o.straight;
  const a = d / o.radius;
  return { x: o.cx - half - Math.sin(a) * o.radius, z: o.cz - Math.cos(a) * o.radius, heading: -Math.PI / 2 + a };
}
