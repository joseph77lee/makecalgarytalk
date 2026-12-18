import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { fetchBlockedList, unblockNeighbour, type BlockedNeighbour } from './social';

/** Self-serve list of neighbours blocked from the resident's guestbook (requirement.md v2.9 §14). */
export function BlockedNeighboursCard({ client }: { client: SupabaseClient }) {
  const [list, setList] = useState<BlockedNeighbour[] | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchBlockedList(client)
      .then(setList)
      .catch(() => setList([]));
  }, [client]);

  useEffect(load, [load]);

  const unblock = async (b: BlockedNeighbour) => {
    setBusyKey(b.key);
    try {
      await unblockNeighbour(client, b.key);
      showToast(`${b.name ?? 'Neighbour'} unblocked`);
      load();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="Blocked neighbours">
      <div>
        <h2 className="text-[15px] font-bold">Blocked neighbours</h2>
        <p className="text-[12.5px] text-muted">
          People you blocked from signing your guestbook. Blocking is quiet — they are never notified.
        </p>
      </div>
      {list === null && <p className="text-sm text-muted">Loading…</p>}
      {list?.length === 0 && <p className="text-sm text-muted">No blocked neighbours.</p>}
      {list && list.length > 0 && (
        <ul className="space-y-1.5">
          {list.map((b) => (
            <li key={b.key} className="flex items-center justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-sm">
              <span className="truncate font-semibold">{b.name ?? 'A neighbour'}</span>
              <button
                type="button"
                disabled={busyKey === b.key}
                onClick={() => void unblock(b)}
                className="min-h-8 shrink-0 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-ink disabled:opacity-50"
              >
                {busyKey === b.key ? 'Unblocking…' : 'Unblock'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
