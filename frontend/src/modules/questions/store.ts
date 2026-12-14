import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchToday, type Today } from './questions';

interface TodayState {
  today: Today | null;
  error: string | null;
  load: (client: SupabaseClient) => Promise<void>;
}

/** The question the crier shows me; reloaded after answering and when the user changes. */
export const useToday = create<TodayState>((set) => ({
  today: null,
  error: null,
  load: async (client) => {
    try {
      set({ today: await fetchToday(client), error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
}));
