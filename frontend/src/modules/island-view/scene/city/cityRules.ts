/**
 * Pure rules of the city diorama (requirement.md v1.59 §9), kept apart so they are tested: the
 * season of a Calgary day and which community names fit at a zoom.
 */
export type Season = 'spring' | 'summer' | 'fall' | 'winter';

const SEASON_BY_MONTH: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'fall', 'fall', 'fall', 'winter'];

/** The season of the server's Calgary day (YYYY-MM-DD); winter (the launch look) when unknown. */
export function seasonOf(calgaryDay: string): Season {
  const month = Number(calgaryDay.slice(5, 7));
  return month ? SEASON_BY_MONTH[month - 1]! : 'winter';
}

/** What name placement needs of the map shapes. */
export interface NameShapes {
  communities: { code: string; name: string; label: [number, number] }[];
}

/** How far above a community's top the picked pin sits (map units; CityDiorama uses the same). */
export const PIN_LIFT = 1.4;

/** Metres per map unit (as in CityDiorama). */
const U = 250;

/** A long name on two lines (split at the space nearest the middle). */
export function nameLines(name: string): string[] {
  if (name.length <= 14) return [name];
  const mid = name.length / 2;
  let best = -1;
  for (let i = 0; i < name.length; i++) if ((name[i] === ' ' || name[i] === '/') && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  return best < 0 ? [name] : [name.slice(0, best + (name[best] === '/' ? 1 : 0)), name.slice(best + 1)];
}

/**
 * Which names fit at this zoom, as map apps do: names keep one size; they are placed in order of
 * priority (the picked community, then bigger communities first) and a name that would overlap
 * one already placed is left out. Zooming in makes room, so smaller communities' names appear;
 * zooming out hides them first. Panning changes nothing (only the zoom matters).
 */
export function fittingNames(shapes: NameShapes, tops: number[], areas: number[], zoom: number, first: number | null, myCode: string): Set<number> {
  // screen offsets (px) on this camera: across = x · zoom; down = (70 z − 90 y) / 114 · zoom
  // the picked community's name is in its pin, so it is not placed again
  const order = shapes.communities.map((_, k) => k).filter((k) => shapes.communities[k]!.code !== myCode && k !== first);
  order.sort((a, b) => areas[b]! - areas[a]!);
  const placed: [number, number, number, number][] = [];
  const shown = new Set<number>();
  // my community's tag takes its own room first
  const mineK = shapes.communities.findIndex((c) => c.code === myCode);
  /** A label of w × h px centred `lift` map units above the community's top at its label point. */
  const rectOf = (k: number, w: number, h: number, lift = 0.35): [number, number, number, number] => {
    const c = shapes.communities[k]!;
    const x = (c.label[0] / U) * zoom;
    const y = ((70 * (c.label[1] / U) - 90 * (tops[k]! + lift)) / 114) * zoom;
    return [x - w / 2 - 4, y - h / 2 - 3, x + w / 2 + 4, y + h / 2 + 3];
  };
  // the picked community's pin (name and status card) and my community's tag take their room first
  if (first !== null) placed.push(rectOf(first, Math.max(170, shapes.communities[first]!.name.length * 8 + 30), 60, PIN_LIFT));
  if (mineK >= 0) placed.push(rectOf(mineK, shapes.communities[mineK]!.name.length * 7 + 30, 20, 1.1));
  for (const k of order) {
    const lines = nameLines(shapes.communities[k]!.name);
    const r = rectOf(k, Math.max(...lines.map((l) => l.length)) * 7, lines.length * 14);
    if (placed.some((p) => r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1])) continue;
    placed.push(r);
    shown.add(k);
  }
  return shown;
}

