import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { devEraOverride, fetchEraStatus, markArrivalSeen, type EraKey, type EraStatus } from './status';

interface EraStore {
  status: EraStatus | null;
  /** The era the map draws: the city's, or a development preview (`?era=`). */
  shown: EraKey;
  load: (client: SupabaseClient) => Promise<void>;
  /** The arrival cutscene was watched (once per resident; signed-in residents only). */
  seen: (client: SupabaseClient, n: number) => Promise<void>;
  /** The arrival cutscene playing (era number), or null. */
  playing: number | null;
  /** Bumped on every play, so the map restarts the cutscene. */
  playKey: number;
  /** Played by itself on arrival (marked seen when it ends), not replayed from the board. */
  auto: boolean;
  /** The cutscene has finished (the share card shows). */
  done: boolean;
  play: (n: number | null, auto?: boolean) => void;
  finish: () => void;
  /** The era shown in the Era Museum (its key), or null. */
  museum: string | null;
  openMuseum: (key: string | null) => void;
}

const preview = () => (typeof window === 'undefined' ? null : devEraOverride(window.location.search, import.meta.env.DEV));

export const useEras = create<EraStore>((set, get) => ({
  status: null,
  shown: preview() ?? 'fort',
  load: async (client) => {
    try {
      const status = await fetchEraStatus(client);
      set({ status, shown: preview() ?? status.era.key });
    } catch {
      // The top card keeps its last status; the map stays in its era.
    }
  },
  playing: null,
  playKey: 0,
  auto: false,
  done: false,
  play: (n, auto = false) => set((st) => ({ playing: n, auto, done: false, playKey: st.playKey + 1 })),
  finish: () => set({ done: true }),
  museum: null,
  openMuseum: (key) => set({ museum: key }),
  seen: async (client, n) => {
    const s = get().status;
    if (s?.arrival?.n === n) set({ status: { ...s, arrival: null } });
    try {
      await markArrivalSeen(client, n);
    } catch {
      // Shown again next visit at worst.
    }
  },
}));

// Development only: the store the app really uses (a dynamic import from the console can load a
// second copy of this module after hot reloads), for screen checks.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __eras?: typeof useEras }).__eras = useEras;
