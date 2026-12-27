import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchHouseRecord, type HouseRecord } from './market';

// One request per house while its sheet is open: the section and the 🤝 badge by the name share it.
const cache = new Map<string, { at: number; p: Promise<HouseRecord> }>();
function houseRecord(client: SupabaseClient, houseId: string, viewer: string, fresh = false): Promise<HouseRecord> {
  const key = `${houseId}|${viewer}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetchHouseRecord(client, houseId);
  cache.set(key, { at: Date.now(), p });
  p.catch(() => cache.delete(key));
  return p;
}

// `viewer` changes when someone signs in or out (a ?house= link can open before the session is ready).
export function useHouseRecord(client: SupabaseClient, houseId: string, viewer: string) {
  const [record, setRecord] = useState<HouseRecord | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    houseRecord(client, houseId, viewer, nonce > 0)
      .then((r) => alive && setRecord(r))
      .catch(() => alive && setRecord(null));
    return () => {
      alive = false;
    };
  }, [client, houseId, viewer, nonce]);
  return { record, reload: () => setNonce((n) => n + 1) };
}


/** Whether a house sheet shows its Market tab (requirement v2.30): the market is open and nobody blocked. */
export function useHouseMarketShown(client: SupabaseClient, houseId: string, viewer: string): boolean {
  const { record } = useHouseRecord(client, houseId, viewer);
  return !!record && record.open && !record.hidden;
}
