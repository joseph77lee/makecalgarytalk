import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { msUntil } from './time';
import { useServerTime } from './serverTimeStore';

/** Loads server time once, then again just after each Calgary midnight. */
export function useServerTimeRefresh(client: SupabaseClient | null): void {
  const value = useServerTime((s) => s.value);
  const offsetMs = useServerTime((s) => s.offsetMs);
  const load = useServerTime((s) => s.load);

  useEffect(() => {
    if (client && !value) void load(client);
  }, [client, value, load]);

  useEffect(() => {
    if (!client || !value) return;
    const serverNow = new Date(Date.now() + offsetMs);
    // A second of margin so the server is already on the new day.
    const id = setTimeout(() => void load(client), msUntil(value.nextDayStart, serverNow) + 1_000);
    return () => clearTimeout(id);
  }, [client, value, offsetMs, load]);
}
