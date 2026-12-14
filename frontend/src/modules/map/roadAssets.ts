/**
 * Road looks by asset key (requirement.md v2.3 §4.5, §19.5): one route is drawn by era through its
 * key, so the Railway Era can swap `road.fort.trail` for graded streets without touching the layout.
 * Unknown keys draw a grey placeholder.
 */
import type { MapSeason } from './scene';

export interface RoadStyle {
  /** Surface colour by season. */
  colour: Record<MapSeason, string>;
  /** How far above the drawn ground it lies. */
  lift: number;
}

const all = (c: string): Record<MapSeason, string> => ({ spring: c, summer: c, autumn: c, winter: c });

const STYLES: Record<string, RoadStyle> = {
  'road.fort.trail': {
    colour: { spring: '#a98a5e', summer: '#b39262', autumn: '#a1815a', winter: '#d8d0c3' },
    lift: 0.06,
  },
  'road.fort.lane': { colour: { spring: '#b59c72', summer: '#bb9f6e', autumn: '#ab9068', winter: '#e2dcd2' }, lift: 0.05 },
  /** Where a road fords a river: pale gravel showing through shallow water. */
  'road.fort.ford': { colour: { spring: '#b7b49c', summer: '#bdb89c', autumn: '#b3ad94', winter: '#d6dbd9' }, lift: 0.035 },
  'road.fort.path': { colour: { spring: '#b9a37c', summer: '#bfa677', autumn: '#b09872', winter: '#e6e1d8' }, lift: 0.045 },
  'road.fort.plaza': { colour: { spring: '#b8a079', summer: '#bea274', autumn: '#ad926b', winter: '#e4ded4' }, lift: 0.04 },
  // Railway Era: the same routes graded into gravel streets (paler, greyer, smoother).
  'road.railway.trail': { colour: { spring: '#b3a68c', summer: '#bcae90', autumn: '#ab9d84', winter: '#dcd6cc' }, lift: 0.06 },
  'road.railway.lane': { colour: { spring: '#bbad92', summer: '#c2b394', autumn: '#b2a48a', winter: '#e3ded5' }, lift: 0.05 },
  'road.railway.path': { colour: { spring: '#b9a37c', summer: '#bfa677', autumn: '#b09872', winter: '#e6e1d8' }, lift: 0.045 },
  'road.railway.ford': { colour: { spring: '#b7b49c', summer: '#bdb89c', autumn: '#b3ad94', winter: '#d6dbd9' }, lift: 0.035 },
  'road.railway.plaza': { colour: { spring: '#c0b294', summer: '#c6b796', autumn: '#b6a88c', winter: '#e6e1d8' }, lift: 0.04 },
  'land.fort.village': { colour: { spring: '#9bc670', summer: '#8bb75b', autumn: '#d7b25c', winter: '#f4f7f9' }, lift: 0.025 },
  'land.fort.village.edge': { colour: { spring: '#6f8f4a', summer: '#62843f', autumn: '#a88443', winter: '#c9d2d8' }, lift: 0.035 },
};

export const PLACEHOLDER_ROAD: RoadStyle = { colour: all('#8a8a8a'), lift: 0.05 };

/** A road's key in an era: the Fort Era's routes become the Railway Era's graded streets. */
export const eraRoadKey = (key: string, era: string): string => (era === 'fort' ? key : key.replace(/^road\.fort\./, `road.${era}.`));

export function roadStyle(key: string): RoadStyle {
  return STYLES[key] ?? PLACEHOLDER_ROAD;
}

/**
 * Polygon offset layers (drawn toward the camera by this much): ground layers 1–3 (village land,
 * roads), the water above them, the ford stones above the water.
 */
export const WATER_LAYER = 5;
export const STONE_LAYER = 6;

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
