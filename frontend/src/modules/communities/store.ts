import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchCommunities, type Community } from './communities';

interface CommunitiesState {
  list: Community[] | null;
  error: string | null;
  load: (client: SupabaseClient) => Promise<void>;
}

/** All communities, loaded once (static reference data). */
export const useCommunities = create<CommunitiesState>((set, get) => ({
  list: null,
  error: null,
  load: async (client) => {
    if (get().list) return;
    try {
      set({ list: await fetchCommunities(client), error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
}));
