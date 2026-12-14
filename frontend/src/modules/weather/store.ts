import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { newActionId } from '../common';
import { parseWeather, type Weather } from './weather';

interface WeatherStore {
  value: Weather | null;
  visitorsToday: number | null;
  error: string | null;
  load: (client: SupabaseClient) => Promise<void>;
  /** Records today's visit once per user per page load (the call has a side effect) and reads the count. */
  seen: (client: SupabaseClient, userKey: string | null) => Promise<void>;
  holdWall: (client: SupabaseClient) => Promise<number>;
}

const seenCalls = new Map<string, Promise<void>>();

export const useWeather = create<WeatherStore>((set, get) => ({
  value: null,
  visitorsToday: null,
  error: null,
  load: async (client) => {
    const { data, error } = await client.rpc('weather_now');
    if (error) return set({ error: error.message });
    try {
      set({ value: parseWeather(data), error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },
  seen: (client, userKey) => {
    const key = userKey ?? 'visitor';
    let call = seenCalls.get(key);
    if (!call) {
      call = (async () => {
        const { data, error } = await client.rpc('accounts_seen_today');
        if (!error && typeof data?.visitors_today === 'number') set({ visitorsToday: data.visitors_today });
      })();
      seenCalls.set(key, call);
    }
    return call;
  },
  holdWall: async (client) => {
    const { data, error } = await client.rpc('weather_hold_wall', { action_id: newActionId() });
    if (error) throw new Error(error.message);
    const defenders = typeof data?.defenders === 'number' ? data.defenders : 0;
    const v = get().value;
    if (v) set({ value: { ...v, wall: { ...v.wall, mine: true, defenders } } });
    return defenders;
  },
}));
