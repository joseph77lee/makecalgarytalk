import type { SupabaseClient } from '@supabase/supabase-js';

export const COLOURS = ['red', 'ochre', 'green', 'teal', 'blue', 'plum', 'white', 'charcoal'] as const;
/** Roof skins from supporter packs (requirement §17); only their owners can choose them. */
export const SKIN_COLOURS = ['gold', 'copper'] as const;
export type HouseColour = (typeof COLOURS)[number] | (typeof SKIN_COLOURS)[number];

export const COLOUR_HEX: Record<HouseColour, string> = {
  red: '#b5322a',
  ochre: '#c9963a',
  green: '#5d8a4a',
  teal: '#2f8a8a',
  blue: '#3f6fa0',
  plum: '#7a3f6b',
  white: '#efe9dc',
  charcoal: '#3b3f45',
  gold: '#d4a537',
  copper: '#b0643a',
};

export type Needs = 'first_talk' | 'verified' | 'top_contributor' | null;

export interface Unlocks {
  namePlate: boolean;
  colour: boolean;
  yardSlots: number;
  visitPage: boolean;
  houseName: boolean;
  crest: boolean;
  landmark: boolean;
}

export interface MyPost {
  id: string;
  body: string;
  day: string;
  daysAgo: number;
  helpfulCount: number;
  iReported: boolean;
}

export interface House {
  id: string;
  ownerName: string | null;
  communityName: string | null;
  level: number;
  levelName: string;
  assetKey: string;
  colour: HouseColour | null;
  houseName: string | null;
  statusLine: string | null;
  dormant: boolean;
  slotSeed: number;
  /** Answer-streak lanterns by the house. */
  lanterns: number;
  posts: MyPost[];
}

export interface MyHouse extends House {
  materials: number;
  nextLevel: { level: number; name: string; materials: number; needs: Needs } | null;
  unlocks: Unlocks;
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`house: bad ${what}`);
};
const str = (o: Obj, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : fail(k));
const strOrNull = (o: Obj, k: string) => (o[k] === null || o[k] === undefined ? null : str(o, k));
const int = (o: Obj, k: string) => (typeof o[k] === 'number' && Number.isInteger(o[k]) ? (o[k] as number) : fail(k));
const bool = (o: Obj, k: string) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : fail(k));

function parsePosts(raw: unknown): MyPost[] {
  if (!Array.isArray(raw)) return fail('posts');
  return raw.map((r) => {
    const o = r as Obj;
    return { id: str(o, 'id'), body: str(o, 'body'), day: str(o, 'day'), daysAgo: int(o, 'days_ago'), helpfulCount: int(o, 'helpful_count'), iReported: o.i_reported === true };
  });
}

export function parseHouse(raw: unknown): House {
  if (typeof raw !== 'object' || raw === null) return fail('object');
  const o = raw as Obj;
  const level = int(o, 'level');
  if (level < 1 || level > 8) fail('level');
  const colour = strOrNull(o, 'colour');
  if (colour !== null && !([...COLOURS, ...SKIN_COLOURS] as readonly string[]).includes(colour)) fail('colour');
  return {
    id: str(o, 'id'),
    ownerName: strOrNull(o, 'owner_name'),
    communityName: strOrNull(o, 'community_name'),
    level,
    levelName: str(o, 'level_name'),
    assetKey: str(o, 'asset_key'),
    colour: colour as HouseColour | null,
    houseName: strOrNull(o, 'house_name'),
    statusLine: strOrNull(o, 'status_line'),
    dormant: bool(o, 'dormant'),
    slotSeed: int(o, 'slot_seed'),
    lanterns: int(o, 'lanterns'),
    posts: o.posts === undefined ? [] : parsePosts(o.posts),
  };
}

export function parseMyHouse(raw: unknown): MyHouse {
  const house = parseHouse(raw);
  const o = raw as Obj;
  const u = (typeof o.unlocks === 'object' && o.unlocks !== null ? o.unlocks : fail('unlocks')) as Obj;
  const n = o.next_level === null ? null : (o.next_level as Obj);
  const needs = n ? strOrNull(n, 'needs') : null;
  if (needs !== null && !['first_talk', 'verified', 'top_contributor'].includes(needs)) fail('needs');
  return {
    ...house,
    materials: int(o, 'materials'),
    nextLevel: n ? { level: int(n, 'level'), name: str(n, 'name'), materials: int(n, 'materials'), needs: needs as Needs } : null,
    unlocks: {
      namePlate: bool(u, 'name_plate'),
      colour: bool(u, 'colour'),
      yardSlots: int(u, 'yard_slots'),
      visitPage: bool(u, 'visit_page'),
      houseName: bool(u, 'house_name'),
      crest: bool(u, 'crest'),
      landmark: bool(u, 'landmark'),
    },
  };
}

/** How far I am toward the next level's Materials (0–100), and what else it needs. */
export function progress(h: MyHouse): { pct: number; text: string } {
  const next = h.nextLevel;
  if (!next) return { pct: 100, text: 'Your house is complete.' };
  if (next.needs === 'first_talk') return { pct: 0, text: 'Write your first post to turn your tent into a cabin.' };
  if (h.materials < next.materials) {
    const prev = h.level <= 2 ? 0 : (LEVEL_MATERIALS[h.level] ?? 0);
    const pct = Math.round(((h.materials - prev) / Math.max(1, next.materials - prev)) * 100);
    return { pct: Math.max(0, Math.min(100, pct)), text: `${next.materials - h.materials} more Materials to a ${next.name.toLowerCase()}.` };
  }
  if (next.needs === 'verified') return { pct: 100, text: `A ${next.name.toLowerCase()} needs a verified address (opens with the market).` };
  if (next.needs === 'top_contributor') {
    return { pct: 100, text: `A ${next.name.toLowerCase()} goes to the top builder of a finished community building.` };
  }
  return { pct: 100, text: '' };
}

/** Materials each level starts at (§9). */
export const LEVEL_MATERIALS: Record<number, number> = { 1: 0, 2: 0, 3: 30, 4: 150, 5: 400, 6: 1000, 7: 2500, 8: 5000 };

// --- API ---

export async function fetchMyHouse(client: SupabaseClient): Promise<MyHouse> {
  const { data, error } = await client.rpc('houses_mine');
  if (error) throw new Error(error.message);
  return parseMyHouse(data);
}

async function callHouse(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<House> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return parseHouse(data);
}

export const saveStatus = (client: SupabaseClient, status: string) => callHouse(client, 'houses_set_status', { status });
export const saveColour = (client: SupabaseClient, colour: HouseColour) => callHouse(client, 'houses_set_colour', { colour });
export const saveHouseName = (client: SupabaseClient, name: string) => callHouse(client, 'houses_set_name', { name });
