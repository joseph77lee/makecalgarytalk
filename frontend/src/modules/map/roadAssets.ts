/**
 * Road looks by asset key (requirement.md v2.3 §4.5, §19.5): one route is drawn by era through its
 * key, so the Railway Era can swap `road.fort.trail` for graded streets without touching the layout.
 * Unknown keys draw a grey placeholder.
 */
import type { MapSeason } from './scene';

export interface RoadStyle {
  /** Surface colour by season. */
  colour: Record<MapSeason, string>;
  /** Wheel ruts (two darker stripes), by season. */
  ruts?: Record<MapSeason, string>;
  /** How far above the drawn ground it lies. */
  lift: number;
}

const all = (c: string): Record<MapSeason, string> => ({ spring: c, summer: c, autumn: c, winter: c });

const STYLES: Record<string, RoadStyle> = {
  'road.fort.trail': {
    colour: { spring: '#a98a5e', summer: '#b39262', autumn: '#a1815a', winter: '#d8d0c3' },
    ruts: { spring: '#83663f', summer: '#8b6c45', autumn: '#7f6346', winter: '#b3a796' },
    lift: 0.06,
  },
  'road.fort.lane': { colour: { spring: '#b59c72', summer: '#bb9f6e', autumn: '#ab9068', winter: '#e2dcd2' }, lift: 0.05 },
  'road.fort.ford': { colour: all('#cbb894'), lift: 0.02 },
  'land.fort.village': { colour: { spring: '#9bc670', summer: '#8bb75b', autumn: '#d7b25c', winter: '#f4f7f9' }, lift: 0.025 },
  'land.fort.village.edge': { colour: { spring: '#6f8f4a', summer: '#62843f', autumn: '#a88443', winter: '#c9d2d8' }, lift: 0.035 },
};

export const PLACEHOLDER_ROAD: RoadStyle = { colour: all('#8a8a8a'), lift: 0.05 };

export function roadStyle(key: string): RoadStyle {
  return STYLES[key] ?? PLACEHOLDER_ROAD;
}

/** Mixes two #rrggbb colours (t 0 → a, 1 → b). */
export function mixHex(a: string, b: string, t: number): string {
  const k = Math.min(1, Math.max(0, t));
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => Math.round(((pa >> shift) & 255) * (1 - k) + ((pb >> shift) & 255) * k);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

/**
 * A style colour for a season under the server's snow cover: the season's colour (in winter with
 * no snow, the autumn one: bare earth) blended toward its winter (snowy) colour.
 */
export function seasonColour(colours: Record<MapSeason, string>, season: MapSeason, snow: number): string {
  const bare = season === 'winter' ? colours.autumn : colours[season];
  return mixHex(bare, colours.winter, snow);
}
