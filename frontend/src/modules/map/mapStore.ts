import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchStages, parseStages, type CommunityStage } from '../communities';
import { fetchMapBuildings, parseMapBuildings, type MapBuilding } from '../construction';
import { readShowLabels, writeShowLabels } from './labelPrefs';

export interface MapHouse {
  id: string;
  communityCode: string;
  ownerName: string | null;
  level: number;
  colour: string | null;
  dormant: boolean;
  /** A banned resident's house fading over 30 days (0 = not fading, 1 = gone; requirement v2.7 §12.1). */
  fade: number;
  lanterns: number;
  slotSeed: number;
  mine: boolean;
  ownerKey: string | null;
  housewarming: boolean;
}

/** Decorations placed in a yard and the housewarming wreath (from social_yards). */
export interface Yard {
  items: { item: string; slot: number }[];
  wreath: boolean;
}

export interface Signpost {
  communityCode: string;
  placeName: string;
}

interface LatestPost {
  id: string;
  body: string;
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`map: bad ${what}`);
};

export function parseMapHouses(raw: unknown): MapHouse[] {
  if (!Array.isArray(raw)) return fail('houses');
  return raw.map((r) => {
    const o = r as Obj;
    if (typeof o.id !== 'string' || typeof o.community_code !== 'string') fail('house');
    if (typeof o.level !== 'number' || typeof o.slot_seed !== 'number' || typeof o.lanterns !== 'number') fail('house numbers');
    if (typeof o.dormant !== 'boolean' || typeof o.mine !== 'boolean') fail('house flags');
    return {
      id: o.id as string,
      communityCode: o.community_code as string,
      ownerName: typeof o.owner_name === 'string' ? o.owner_name : null,
      level: o.level as number,
      colour: typeof o.colour === 'string' ? o.colour : null,
      dormant: o.dormant as boolean,
      fade: typeof o.fade === 'number' ? Math.min(1, Math.max(0, o.fade)) : 0,
      lanterns: o.lanterns as number,
      slotSeed: o.slot_seed as number,
      mine: o.mine as boolean,
      ownerKey: typeof o.owner_key === 'string' ? o.owner_key : null,
      housewarming: o.housewarming === true,
    };
  });
}

export function parseSignposts(raw: unknown): Signpost[] {
  if (!Array.isArray(raw)) return fail('signposts');
  return raw.map((r) => {
    const o = r as Obj;
    if (typeof o.community_code !== 'string' || typeof o.place_name !== 'string') fail('signpost');
    return { communityCode: o.community_code as string, placeName: o.place_name as string };
  });
}

export function parseYards(raw: unknown): Record<string, Yard> {
  if (!Array.isArray(raw)) return fail('yards');
  const out: Record<string, Yard> = {};
  for (const r of raw) {
    const o = r as Obj;
    if (typeof o.house_id !== 'string' || !Array.isArray(o.items)) fail('yard');
    out[o.house_id as string] = {
      wreath: o.wreath === true,
      items: (o.items as Obj[]).filter((i) => typeof i.item === 'string' && typeof i.slot === 'number').map((i) => ({ item: i.item as string, slot: i.slot as number })),
    };
  }
  return out;
}

const SEEN_KEY = 'mct.fortSeen';
function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

/** A target the camera flies to (x, z), with a counter so the same spot can be asked again. */
export interface Focus {
  x: number;
  z: number;
  n: number;
  /** Camera distance to settle at (zooms in from the city view); undefined keeps the zoom. */
  distance?: number;
}

/** Spots the map laid out, for flying there from the panels (set by the map view). */
export interface Spots {
  mine: [number, number] | null;
  /** Small halls and village halls by community code. */
  halls: Record<string, [number, number]>;
}

interface MapState {
  houses: MapHouse[];
  signposts: Signpost[];
  yards: Record<string, Yard>;
  /** Communities with residents: stage and counts (communities_stages). */
  stages: CommunityStage[];
  /** Community buildings, built and under construction (construction_map). */
  buildings: MapBuilding[];
  latest: LatestPost | null;
  newCount: number;
  residents: number;
  error: string | null;
  focus: Focus | null;
  spots: Spots;
  setSpots: (spots: Spots) => void;
  load: (client: SupabaseClient) => Promise<void>;
  /** The Era Museum: the map shows a saved city (eras_museum snapshot) until `leaveMuseum`. */
  museum: boolean;
  showMuseum: (snapshot: unknown) => void;
  leaveMuseum: (client: SupabaseClient) => Promise<void>;
  /** Opening the Fort Calgary board marks the newest post as seen (the badge resets). */
  markFortSeen: () => void;
  flyTo: (x: number, z: number, distance?: number) => void;
  /** Floating building/place labels on the map (toggled beside the compass). */
  showLabels: boolean;
  setShowLabels: (on: boolean) => void;
  toggleLabels: () => void;
}

/** Everything the map shows, loaded together; reloaded after posting and on tab changes. */
const same = <T>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);

/** The newest post for the fort's speech bubble: its id marks the board as seen; the words skip posts folded for me. */
export function latestFor(posts: Obj[]): { id: string; body: string } | null {
  const id = posts[0]?.id;
  if (typeof id !== 'string') return null;
  const body = posts.find((p) => p.i_folded !== true && typeof p.body === 'string')?.body;
  return { id, body: typeof body === 'string' ? body : '' };
}

export const useMapData = create<MapState>((set, get) => ({
  houses: [],
  signposts: [],
  yards: {},
  stages: [],
  buildings: [],
  latest: null,
  newCount: 0,
  residents: 0,
  error: null,
  focus: null,
  spots: { mine: null, halls: {} },
  setSpots: (spots) => set({ spots }),
  museum: false,
  showMuseum: (snapshot) => {
    const o = (snapshot ?? {}) as Obj;
    set({
      museum: true,
      // Saved without whose house is whose (nobody's "mine" in the museum).
      houses: parseMapHouses((Array.isArray(o.houses) ? o.houses : []).map((h) => ({ ...(h as Obj), mine: false }))),
      signposts: parseSignposts(o.signposts ?? []),
      stages: parseStages(o.stages ?? []),
      buildings: parseMapBuildings(o.buildings ?? []),
      yards: {},
      residents: typeof o.residents === 'number' ? o.residents : 0,
    });
  },
  leaveMuseum: async (client) => {
    set({ museum: false });
    await get().load(client);
  },
  load: async (client) => {
    // The museum keeps its saved city until it is left.
    if (get().museum) return;
    try {
      const [houses, signposts, board, newCount, residents, yards, stages, buildings] = await Promise.all([
        client.rpc('houses_settlement'),
        client.rpc('questions_signposts'),
        client.rpc('talk_board', { community: null, category: null, before: null, page_size: 5 }),
        client.rpc('talk_new_count', { seen_post: readSeen() }),
        client.rpc('accounts_resident_count'),
        client.rpc('social_yards'),
        fetchStages(client),
        fetchMapBuildings(client),
      ]);
      for (const r of [houses, signposts, board, newCount, residents, yards]) if (r.error) throw new Error(r.error.message);
      const first = Array.isArray(board.data) && board.data.length > 0 ? (board.data[0] as Obj) : null;
      const nextLatest = first ? latestFor(board.data as Obj[]) : null;
      // Preserve array/object references when server data has not changed so 3D NPCs, animals,
      // carts, and boats keep moving seamlessly when opening or closing panels/tabs.
      set((prev) => ({
        houses: same(prev.houses, parseMapHouses(houses.data)),
        signposts: same(prev.signposts, parseSignposts(signposts.data)),
        yards: same(prev.yards, parseYards(yards.data)),
        stages: same(prev.stages, stages),
        buildings: same(prev.buildings, buildings),
        latest: same(prev.latest, nextLatest),
        newCount: typeof newCount.data === 'number' ? newCount.data : 0,
        residents: typeof residents.data === 'number' ? residents.data : 0,
        error: null,
      }));
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
  markFortSeen: () => {
    const latest = get().latest;
    if (!latest) return;
    try {
      localStorage.setItem(SEEN_KEY, latest.id);
    } catch {
      // Private mode: the badge just comes back next time.
    }
    set({ newCount: 0 });
  },
  flyTo: (x, z, distance) => set((s) => ({ focus: { x, z, n: (s.focus?.n ?? 0) + 1, distance } })),
  showLabels: readShowLabels(),
  setShowLabels: (on) => {
    writeShowLabels(on);
    set({ showLabels: on });
  },
  toggleLabels: () => {
    const next = !get().showLabels;
    writeShowLabels(next);
    set({ showLabels: next });
  },
}));

// Development only: the store the app really uses, so a screen check can move the camera (like __eras).
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __map?: typeof useMapData }).__map = useMapData;
