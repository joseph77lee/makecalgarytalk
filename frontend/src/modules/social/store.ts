import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchFavourites } from './social';

interface FavState {
  keys: string[];
  load: (client: SupabaseClient | null) => Promise<void>;
}

/** My favourite neighbours, as public keys (posts and houses carry the same keys). */
export const useFavourites = create<FavState>((set) => ({
  keys: [],
  load: async (client) => {
    if (!client) return set({ keys: [] });
    try {
      set({ keys: await fetchFavourites(client) });
    } catch {
      set({ keys: [] });
    }
  },
}));
