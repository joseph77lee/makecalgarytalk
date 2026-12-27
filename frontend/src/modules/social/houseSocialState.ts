import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { fetchHouseSocial, recordVisit, type HouseSocial as HouseSocialData } from './social';

/** Loads a house's social side once; `act` runs a change, reloads and shows a toast. */
export function useHouseSocialState(client: SupabaseClient, houseId: string, mine: boolean, canWrite: boolean, enabled = true) {
  const [data, setData] = useState<HouseSocialData | null>(null);
  const reload = useCallback(() => fetchHouseSocial(client, houseId).then(setData), [client, houseId]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchHouseSocial(client, houseId)
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    // A visit leaves a footprint (counted per day, never shown by name).
    if (canWrite && !mine) void recordVisit(client, houseId).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, houseId, canWrite, mine, enabled]);
  const act = useCallback(
    async (work: () => Promise<unknown>, done?: string) => {
      try {
        await work();
        await reload();
        if (done) showToast(done);
      } catch (e) {
        showToast(errorMessage(e), 'error');
      }
    },
    [reload],
  );
  return { data, reload, act };
}
export type HouseSocialState = ReturnType<typeof useHouseSocialState>;
