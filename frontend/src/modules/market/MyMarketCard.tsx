import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, SkeletonLines } from '../common';
import {
  DONE_LABEL,
  fetchMyRecord,
  myListingState,
  otherTradeLine,
  priceLabel,
  trustLine,
  type HouseNote,
  type MyListing,
  type MyRecord,
  type Trade,
} from './market';
import { ListingSheet } from './ListingSheet';
import { TradeChatSheet } from './TradeChatSheet';

/** One of my listings: title, price and where it stands (requirement v2.28 Home → Market). */
export function MyListingRow({ l, month, onOpen }: { l: MyListing; month?: string | null; onOpen: () => void }) {
  const state = myListingState(l);
  const finished = l.status === 'closed';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left ${finished ? 'bg-chip/60 text-muted' : 'bg-chip'}`}
      >
        <span className="min-w-0">
          <b className={`block truncate text-[13.5px] ${finished ? '' : 'text-ink'}`}>{l.title}</b>
          <span className="block text-[12px] text-muted">
            {priceLabel(l)}
            {l.done && month ? ` · ${month}` : ''}
          </span>
        </span>
        <span
          className={`max-w-[55%] shrink-0 truncate rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            l.reserved ? 'border border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200' : 'bg-panel text-muted'
          }`}
        >
          {state}
        </span>
      </button>
    </li>
  );
}

export function NoteList({ notes, empty, action }: { notes: HouseNote[]; empty: string; action?: (n: HouseNote) => ReactNode }) {
  if (notes.length === 0) return <p className="text-[12.5px] text-muted">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {notes.map((n) => (
        <li key={n.id} className="rounded-xl bg-chip px-3 py-2 text-[13px] [overflow-wrap:anywhere]">
          <p>“{n.note}”</p>
          <p className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11.5px] text-muted">
            <span>
              A neighbour in {n.communityName ?? 'Calgary'} · {n.month}
            </span>
            {action?.(n)}
          </p>
        </li>
      ))}
    </ul>
  );
}

const SHOWN = 5;

/**
 * Home → Market (requirement v2.28 §9): my own market record. My listings (any kind, with where each
 * stands; tap opens the listing and its chats), other trades (done trades on other residents' listings;
 * tap opens the chat), the 👍 notes I received and my trust details. Each trade shows once.
 */
export function MyMarketCard({ client }: { client: SupabaseClient }) {
  const [record, setRecord] = useState<MyRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'listings' | 'other'>('listings');
  const [showAll, setShowAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [chat, setChat] = useState<Trade | null>(null);

  const load = useCallback(() => {
    fetchMyRecord(client)
      .then((r) => {
        setRecord(r);
        setError(null);
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [client]);
  useEffect(() => {
    load();
  }, [load]);

  const chip = (on: boolean) => `min-h-9 flex-1 rounded-lg px-2 text-[13px] font-semibold ${on ? 'bg-panel text-ink shadow-sm' : 'text-muted'}`;
  const listings = record?.listings ?? [];
  const others = record?.otherTrades ?? [];
  const rows = tab === 'listings' ? listings.length : others.length;

  return (
    <section className="panel space-y-2.5 px-3 py-2.5" aria-label="My market">
      <h1 className="text-[17px] font-bold">Market</h1>
      {error && (
        <p className="text-[13px] text-accent" role="alert">
          {error}
        </p>
      )}
      {!record && !error && <SkeletonLines rows={3} label="Loading your market record…" />}
      {record && (
        <>
          <p className="text-[12.5px] text-muted">{trustLine(record.trust)}</p>
          <div className="flex gap-1 rounded-xl bg-chip p-1" role="tablist" aria-label="My market record">
            <button type="button" role="tab" aria-selected={tab === 'listings'} onClick={() => setTab('listings')} className={chip(tab === 'listings')}>
              My listings ({listings.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'other'} onClick={() => setTab('other')} className={chip(tab === 'other')}>
              Other trades ({others.length})
            </button>
          </div>
          {tab === 'listings' &&
            (listings.length === 0 ? (
              <p className="text-[12.5px] text-muted">You have not posted anything yet. Tap + New listing in the Market.</p>
            ) : (
              <ul className="space-y-1.5" aria-label="My listings">
                {(showAll ? listings : listings.slice(0, SHOWN)).map((l) => (
                  <MyListingRow key={l.id} l={l} month={l.doneMonth} onOpen={() => setOpenId(l.id)} />
                ))}
              </ul>
            ))}
          {tab === 'other' &&
            (others.length === 0 ? (
              <p className="text-[12.5px] text-muted">Things you buy or get from neighbours show here.</p>
            ) : (
              <ul className="space-y-1.5" aria-label="Other trades">
                {(showAll ? others : others.slice(0, SHOWN)).map(({ trade: t, month }) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => setChat(t)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-left">
                      <span className="min-w-0">
                        <b className="block truncate text-[13.5px] text-ink">{t.listingTitle}</b>
                        <span className="block text-[12px] text-muted">
                          {otherTradeLine(t)}
                          {month ? ` · ${month}` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full bg-panel px-2 py-0.5 text-[11px] font-semibold text-muted">
                        {t.canReview ? 'Review?' : DONE_LABEL[t.listingKind]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}
          {rows > SHOWN && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[12px] font-semibold text-accent">
              {showAll ? 'Show fewer' : `Show all ${rows}`}
            </button>
          )}
          <div className="space-y-1.5">
            <h2 className="text-[13px] font-semibold text-muted">👍 notes from neighbours</h2>
            <NoteList notes={record.notes} empty="Notes neighbours leave with a 👍 show here and on your house." />
          </div>
        </>
      )}
      {openId && (
        <ListingSheet
          key={openId}
          client={client}
          id={openId}
          onOpenChat={(t) => setChat(t)}
          onClose={() => {
            setOpenId(null);
            load();
          }}
        />
      )}
      {chat && (
        <TradeChatSheet
          key={chat.id}
          client={client}
          trade={chat}
          onChange={(t) => setChat(t)}
          onClose={() => {
            setChat(null);
            load();
          }}
        />
      )}
    </section>
  );
}
