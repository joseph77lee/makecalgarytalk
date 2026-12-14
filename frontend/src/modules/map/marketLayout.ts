/**
 * Where the market hall and the traders' stalls stand in the market lot (pure, tested).
 */
import { MARKET_HALF, MARKET_LOT } from './scene';

/** A stall on the map: a trader's public key and how decorated it is. */
export interface MapStall {
  key: string;
  tier: 1 | 2 | 3;
}

/** At most this many stalls fit in front of the hall. */
export const MAX_STALLS = 5;

/** Where the hall and each stall stand in the lot, facing the plaza (pure, tested). */
export function marketLayout(count: number): { hall: { x: number; z: number; rotation: number }; stalls: { x: number; z: number; rotation: number }[] } {
  const [lx, lz] = MARKET_LOT;
  // Toward the plaza in front of the fort gate.
  const dx = 0 - lx;
  const dz = 13.5 - lz;
  const d = Math.hypot(dx, dz) || 1;
  const fx = dx / d;
  const fz = dz / d;
  const rotation = Math.atan2(fx, fz);
  const hall = { x: lx - fx * 1.1, z: lz - fz * 1.1, rotation };
  const n = Math.min(MAX_STALLS, Math.max(0, count));
  const stalls = Array.from({ length: n }, (_, i) => {
    // Alternating left and right of the centre line, in a shallow arc toward the plaza.
    const k = i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 === 1 ? 1 : -1);
    const along = k * 1.25;
    const ahead = MARKET_HALF - 0.9 - Math.abs(k) * 0.25;
    return { x: lx + fx * ahead + -fz * along, z: lz + fz * ahead + fx * along, rotation };
  });
  return { hall, stalls };
}
