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
  play: (n: number | null) => void;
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
  play: (n) => set({ playing: n }),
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
