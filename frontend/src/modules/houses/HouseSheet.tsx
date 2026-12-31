import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, ReportedFold, SkeletonLines } from '../common';
import { HouseIcon } from './HouseIcon';
import { parseHouse, type House } from './houses';

async function fetchHouse(client: SupabaseClient, id: string): Promise<House> {
  const { data, error } = await client.rpc('houses_get', { house_id: id });
  if (error) throw new Error(error.message);
  return parseHouse(data);
}

/** A resident's house, opened by tapping it on the map (requirement.md v2.1 §9). */
export interface HouseTab {
  id: string;
  label: string;
  content: ReactNode;
}

export function HouseSheet({
  client,
  houseId,
  actions,
  tabs = [],
  nameBadge,
  onClose,
}: {
  client: SupabaseClient;
  houseId: string;
  /** Always shown above the tabs (Favourite, Give a gift, yard). */
  actions?: ReactNode;
  /** Tabs after Talk (requirement v2.30: Market, Guestbook). */
  tabs?: HouseTab[];
  /** Shown right after the owner's name (the market's 🤝 Trusted trader, requirement §9). */
  nameBadge?: ReactNode;
  onClose: () => void;
}) {
  const [house, setHouse] = useState<House | null>(null);
  const [tab, setTab] = useState('talk');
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
          {actions}
          {(() => {
            // Talk first (requirement v2.30); a tab that went away (e.g. Market after a block) falls back to Talk.
            const all: HouseTab[] = [{ id: 'talk', label: 'Talk', content: null }, ...tabs];
            const current = all.some((t) => t.id === tab) ? tab : 'talk';
            return (
              <>
                <div className={`grid gap-1 rounded-xl bg-chip p-1`} style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }} role="tablist" aria-label="House sections">
                  {all.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={current === t.id}
                      onClick={() => setTab(t.id)}
                      className={`min-h-9 rounded-lg px-1 text-[13px] leading-tight font-semibold transition-colors ${current === t.id ? 'bg-panel text-ink shadow-sm' : 'text-muted'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div role="tabpanel" aria-label={all.find((t) => t.id === current)?.label}>
                  {current === 'talk' ? (
                    <div className="space-y-1.5">
                      {house.posts.length === 0 && <p className="text-sm text-muted">Nothing yet.</p>}
                      {house.posts.map((p) => (
                        <ReportedFold key={p.id} reported={p.iReported} className="rounded-xl bg-chip px-3 py-1.5">
                          <p className="rounded-xl bg-chip px-3 py-2 text-sm">
                            <span className="line-clamp-3">{p.body}</span>
                            <span className="text-xs text-muted">Helpful {p.helpfulCount}</span>
                          </p>
                        </ReportedFold>
                      ))}
                    </div>
                  ) : (
                    all.find((t) => t.id === current)?.content
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}
    </BottomSheet>
  );
}
