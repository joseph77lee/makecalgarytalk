import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { showToast } from '../common';
import { claimInvite, forgetInvite } from './growth';
import { useGrowth } from './store';

/** Once the new resident has a name and a community, records who invited them (once). */
export function useInviteClaim(client: SupabaseClient, ready: boolean): void {
  const code = useGrowth((s) => s.code);
  const clear = useGrowth((s) => s.clear);
  useEffect(() => {
    if (!ready || !code) return;
    claimInvite(client, code)
      .then((r) => {
        if (r.claimed) showToast(`Welcome! ${r.preview?.inviterName ?? 'Your neighbour'} invited you.`);
      })
      .catch(() => {})
      .finally(() => {
        forgetInvite();
        clear();
      });
  }, [client, ready, code, clear]);
}
