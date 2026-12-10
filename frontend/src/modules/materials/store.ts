import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchMyMaterials, type MyMaterials } from './materials';

interface MaterialsState {
  mine: MyMaterials | null;
  refresh: (client: SupabaseClient) => Promise<void>;
  clear: () => void;
}

/** My Materials; refreshed after each rewarded action. */
export const useMyMaterials = create<MaterialsState>((set) => ({
  mine: null,
  refresh: async (client) => {
    try {
      set({ mine: await fetchMyMaterials(client) });
    } catch {
      // Not signed in or offline: keep what we have; the next action refreshes again.
    }
  },
  clear: () => set({ mine: null }),
}));
