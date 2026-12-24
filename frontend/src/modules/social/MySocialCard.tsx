import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, showToast } from '../common';
import { HouseSocial } from './HouseSocial';
import { itemName } from './items';
import { fetchMine, fetchSummary, placeItem, summaryLines, type Mine, type Summary } from './social';

/** On Home: badges, decorations and yard slots, and my guestbook (requirement.md v2.8 §9, §14). */
export function MySocialCard({
  client,
  yardSlots,
  section = 'all',
}: {
  client: SupabaseClient;
  yardSlots: number;
  section?: 'all' | 'badges' | 'guestbook';
}) {
  const [mine, setMine] = useState<Mine | null>(null);
  const reload = useCallback(() => fetchMine(client).then(setMine), [client]);
  useEffect(() => {
    let alive = true;
    fetchMine(client)
      .then((m) => alive && setMine(m))
      .catch(() => alive && setMine(null));
    return () => {
      alive = false;
    };
  }, [client]);

  if (!mine) return null;
  const place = async (itemId: string, slot: number | null) => {
    try {
      await placeItem(client, itemId, slot);
      await reload();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };
  const used = new Set(mine.items.filter((i) => i.slot !== null).map((i) => i.slot));
  const freeSlot = Array.from({ length: yardSlots }, (_, i) => i).find((i) => !used.has(i));

  if (section === 'guestbook') {
    if (!mine.houseId) return null;
    return (
      <section className="panel space-y-2 px-3 py-2.5" aria-label="My house guestbook">
        <HouseSocial client={client} houseId={mine.houseId} mine canWrite />
      </section>
    );
  }

  return (
    <section className="panel space-y-3 px-3 py-2.5" aria-label="Neighbours and decorations">
      <div>
        <h2 className="text-[15px] font-bold">Badges</h2>
        {mine.badges.length === 0 ? (
          <p className="text-sm text-muted">Post, answer the crier and sign guestbooks to earn badges.</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {mine.badges.map((b) => (
              <span key={b.badge} className="rounded-full bg-chip px-2.5 py-1 text-[12.5px] font-semibold">
                {b.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div>
        <h2 className="text-[15px] font-bold">Decorations</h2>
        <p className="text-xs text-muted">
          {yardSlots === 0 ? 'Yard slots open at house level 4.' : `${yardSlots} yard slot${yardSlots === 1 ? '' : 's'} open.`}
        </p>
        {mine.items.length === 0 && <p className="text-sm text-muted">No decorations yet.</p>}
        <ul className="mt-1 space-y-1">
          {mine.items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 rounded-xl bg-chip px-3 py-1.5 text-sm">
              <span>
                {itemName(i.item)}
                {i.from && <span className="text-muted"> · from {i.from}</span>}
              </span>
              {i.slot !== null ? (
                <button type="button" className="text-xs underline" onClick={() => void place(i.id, null)}>
                  Take in
                </button>
              ) : freeSlot !== undefined ? (
                <button type="button" className="text-xs font-semibold text-accent underline" onClick={() => void place(i.id, freeSlot)}>
                  Put in the yard
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      {section === 'all' && mine.houseId && <HouseSocial client={client} houseId={mine.houseId} mine canWrite />}
    </section>
  );
}

// The summary call records today as seen, so it runs once per user per page load
// (effects can run twice in development; a second call would always say "nothing new").
const summaryCalls = new Map<string, Promise<Summary>>();
function summaryOnce(client: SupabaseClient, userKey: string): Promise<Summary> {
  let call = summaryCalls.get(userKey);
  if (!call) {
    call = fetchSummary(client);
    summaryCalls.set(userKey, call);
  }
  return call;
}

/** Once per day after an absence: what changed (real changes only). */
export function ReturnSummary({ client, userKey }: { client: SupabaseClient; userKey: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let alive = true;
    summaryOnce(client, userKey)
      .then((s) => alive && s.show && summaryLines(s).length > 0 && setSummary(s))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, userKey]);
  if (!summary) return null;
  return (
    <BottomSheet title="While you were away" onClose={() => setSummary(null)}>
      <ul className="space-y-1.5" aria-label="What changed">
        {summaryLines(summary).map((l) => (
          <li key={l} className="rounded-xl bg-chip px-3 py-2">
            {l}
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
