import type { LotRect, Tile } from '../../plan/islandPlan';

/**
 * What the World Map needs from a community's island plan to lay its town (M32): built once into
 * `public/worldmap/towns.json` by `frontend/scripts/world_map_towns.py`, so the map makes one
 * request instead of one per community.
 */
export interface MapTown {
  persona: string | null;
  /** The island's land bounds in tiles: x0, z0, x1, z1 (exclusive). */
  bounds: [number, number, number, number];
  lots: Record<string, LotRect>;
  /** House lots, centre outward (residents take them in order). */
  houses: Tile[];
  trees: Tile[];
  /** The community's most distinctive place, enlarged from level 3 (requirement v1.65 §9). */
  feature: string | null;
  /** Up to three of its real places, drawn small at their lots from level 2. */
  smalls: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInts = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => Number.isInteger(n));
const pairs = (a: number[]): Tile[] => {
  const out: Tile[] = [];
  for (let i = 0; i + 1 < a.length; i += 2) out.push({ x: a[i]!, z: a[i + 1]! });
  return out;
};

/** Checks and decodes towns.json; a bad file fails loudly instead of drawing half a city. */
export function decodeTowns(raw: unknown): Record<string, MapTown> {
  const fail = (what: string): never => {
    throw new Error(`Invalid towns.json: ${what}`);
  };
  if (!isObj(raw) || raw.v !== 1 || !isObj(raw.towns)) return fail('not a v1 file');
  const out: Record<string, MapTown> = {};
  for (const [code, t] of Object.entries(raw.towns)) {
    if (!isObj(t)) return fail(code);
    if (!isInts(t.bounds) || t.bounds.length !== 4) fail(`${code} bounds`);
    if (!isInts(t.houses) || t.houses.length % 2 || !isInts(t.trees) || t.trees.length % 2) fail(`${code} houses/trees`);
    if (!isObj(t.lots)) fail(`${code} lots`);
    if (t.persona !== null && typeof t.persona !== 'string') fail(`${code} persona`);
    if (t.feature !== null && typeof t.feature !== 'string') fail(`${code} feature`);
    if (!Array.isArray(t.smalls) || !t.smalls.every((k) => typeof k === 'string')) fail(`${code} smalls`);
    const lots: Record<string, LotRect> = {};
    for (const [k, v] of Object.entries(t.lots as Record<string, unknown>)) {
      if (!isInts(v) || (v.length !== 4 && v.length !== 5)) return fail(`${code} lot ${k}`);
      const [x, z, w, d, face] = v;
      lots[k] = face === undefined ? { x: x!, z: z!, w: w!, d: d! } : { x: x!, z: z!, w: w!, d: d!, face };
    }
    out[code] = {
      persona: (t.persona as string | null) ?? null,
      bounds: t.bounds as [number, number, number, number],
      lots,
      houses: pairs(t.houses as number[]),
      trees: pairs(t.trees as number[]),
      feature: (t.feature as string | null) ?? null,
      smalls: t.smalls as string[],
    };
  }
  return out;
}
