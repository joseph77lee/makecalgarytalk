import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clockOffset, fetchServerTime, type ServerTime } from './serverTime';

interface ServerTimeState {
  value: ServerTime | null;
  /** Add to `Date.now()` to estimate server time. */
  offsetMs: number;
  error: string | null;
  load: (client: SupabaseClient) => Promise<void>;
}

/** Shared server time; reloaded by `useServerTimeRefresh` when the Calgary day rolls over. */
export const useServerTime = create<ServerTimeState>((set) => ({
  value: null,
  offsetMs: 0,
  error: null,
  load: async (client) => {
    const sentAt = Date.now();
    try {
      const value = await fetchServerTime(client);
      set({ value, offsetMs: clockOffset(value.now, sentAt, Date.now()), error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
}));
