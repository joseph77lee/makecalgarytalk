import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useAccount } from './store';

/** Starts the account store for the app's lifetime. */
export function useAccountSession(client: SupabaseClient | null): void {
  const start = useAccount((s) => s.start);
  useEffect(() => (client ? start(client) : undefined), [client, start]);
}
