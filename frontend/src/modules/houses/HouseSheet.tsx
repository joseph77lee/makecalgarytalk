import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, SkeletonLines } from '../common';
import { HouseIcon } from './HouseIcon';
import { parseHouse, type House } from './houses';

async function fetchHouse(client: SupabaseClient, id: string): Promise<House> {
  const { data, error } = await client.rpc('houses_get', { house_id: id });
  if (error) throw new Error(error.message);
  return parseHouse(data);
}

/** A resident's house, opened by tapping it on the map (requirement.md v2.1 §9). */
export function HouseSheet({
  client,
  houseId,
  extra,
  nameBadge,
  onClose,
}: {
  client: SupabaseClient;
  houseId: string;
  extra?: ReactNode;
  /** Shown right after the owner's name (the market's 🤝 Trusted trader, requirement §9). */
  nameBadge?: ReactNode;
  onClose: () => void;
}) {
  const [house, setHouse] = useState<House | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetchHouse(client, houseId)
      .then((h) => alive && setHouse(h))
      .catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [client, houseId]);
  const title = house ? (house.houseName ?? `${house.ownerName ?? 'A neighbour'}'s ${house.levelName.toLowerCase()}`) : 'House';
  return (
    <BottomSheet title={title} onClose={onClose}>
      {error && (
        <p className="text-accent" role="alert">
          {error}
        </p>
      )}
      {!house && !error && <SkeletonLines rows={2} label="Loading house…" />}
      {house && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <HouseIcon level={house.level} colour={house.colour} dormant={house.dormant} size={80} />
            <div>
              <p className="text-[12.5px] text-muted">
                Level {house.level} · {house.communityName}
              </p>
              <p className="font-semibold [overflow-wrap:anywhere]">
                {house.ownerName ?? 'A neighbour'}
                {nameBadge}
              </p>
              {house.lanterns > 0 && (
                <p className="text-sm text-muted">
                  <b className="text-gold">✦</b> {house.lanterns}-day answer streak
                </p>
              )}
            </div>
          </div>
          {house.statusLine && <p className="rounded-xl bg-chip px-3 py-2 italic">“{house.statusLine}”</p>}
          {house.dormant && <p className="text-sm text-muted">Vines are growing here — this neighbour has been quiet for a while.</p>}
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-muted">Recent Talk</h3>
            {house.posts.length === 0 && <p className="text-sm text-muted">Nothing yet.</p>}
            {house.posts.map((p) => (
              <p key={p.id} className="rounded-xl bg-chip px-3 py-2 text-sm">
                <span className="line-clamp-3">{p.body}</span>
                <span className="text-xs text-muted">Helpful {p.helpfulCount}</span>
              </p>
            ))}
          </div>
          {extra}
        </div>
      )}
    </BottomSheet>
  );
}
