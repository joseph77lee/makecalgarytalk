import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, SkeletonLines } from '../common';
import {
  DONE_LABEL,
  fetchMyRecord,
  fetchMyRecordListings,
  fetchMyRecordNotes,
  fetchMyRecordOthers,
  myListingState,
  otherTradeLine,
  myPriceLabel,
  trustLine,
  type HouseNote,
  type MyListing,
  type MyRecord,
  type OtherTrade,
  type RecordListing,
  type Trade,
} from './market';
import { PhotoCover } from '../photos';
import { ListingSheet } from './ListingSheet';
import { TradeChatSheet } from './TradeChatSheet';
import { usePaged } from './usePaged';

/** One of my listings: title, price and where it stands (requirement v2.28 Home → Market). */
export function MyListingRow({ client, l, month, onOpen }: { client: SupabaseClient; l: MyListing; month?: string | null; onOpen: () => void }) {
  const state = myListingState(l);
  const finished = l.status === 'closed';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left ${finished ? 'bg-chip/60 text-muted' : 'bg-chip'}`}
      >
        <PhotoCover client={client} photos={l.photos} />
        <span className="min-w-0 flex-1">
          <b className={`block truncate text-[13.5px] ${finished ? '' : 'text-ink'}`}>{l.title}</b>
          <span className="flex items-center justify-between gap-2 text-[12px] text-muted">
            <span className="shrink-0">
              {myPriceLabel(l)}
              {l.done && month ? ` · ${month}` : ''}
            </span>
            <span
              className={`min-w-0 truncate rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                l.reserved ? 'border border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200' : 'bg-panel text-muted'
              }`}
            >
              {state}
            </span>
          </span>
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
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11.5px] text-muted">
            <span>
              A neighbour in {n.communityName ?? 'Calgary'} · {n.month}
            </span>
            {action?.(n)}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function LoadMore({ shown, total, loading, onMore, label = 'Load more' }: { shown: number; total: number; loading: boolean; onMore: () => void; label?: string }) {
  if (shown >= total && !loading) return null;
  return (
    <button type="button" disabled={loading} onClick={onMore} className="w-full rounded-xl py-1.5 text-[12.5px] font-semibold text-accent disabled:opacity-60">
      {loading ? 'Loading…' : `${label} (${shown} of ${total})`}
    </button>
  );
}

function OtherTradeRow({ o, onOpen }: { o: OtherTrade; onOpen: () => void }) {
  const t = o.trade;
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-left">
        <span className="min-w-0">
          <b className="block truncate text-[13.5px] text-ink">{t.listingTitle}</b>
          <span className="block text-[12px] text-muted">
            {otherTradeLine(t)}
            {o.month ? ` · ${o.month}` : ''}
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-panel px-2 py-0.5 text-[11px] font-semibold text-muted">{t.canReview ? 'Review?' : DONE_LABEL[t.listingKind]}</span>
      </button>
    </li>
  );
}

/**
 * Home → Market (requirement v2.29 §9): my own market record. My listings (Active / Done; tap opens the
 * listing and its chats), From others (done trades on other residents' listings; tap opens the chat), the
 * latest 👍 notes I received with See all, and my trust details. Lists load 20 at a time; each trade once.
 */
export function MyMarketCard({ client }: { client: SupabaseClient }) {
  const [record, setRecord] = useState<MyRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'listings' | 'others'>('listings');
  const [state, setState] = useState<'active' | 'done'>('active');
  const [allNotes, setAllNotes] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [chat, setChat] = useState<Trade | null>(null);
  const [round, setRound] = useState(0);

  const load = useCallback(() => {
    fetchMyRecord(client)
      .then((r) => {
        setRecord(r);
        setError(null);
        setRound((n) => n + 1);
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [client]);
  useEffect(() => {
    load();
  }, [load]);

  const c = record?.counts ?? { active: 0, done: 0, others: 0, notes: 0 };
  const listings = usePaged<RecordListing>(`${state}-${round}`, (o) => fetchMyRecordListings(client, state, o), c[state], !!record && tab === 'listings');
  const others = usePaged<OtherTrade>(`others-${round}`, (o) => fetchMyRecordOthers(client, o), c.others, !!record && tab === 'others');
  const notes = usePaged<HouseNote>(`notes-${round}`, (o) => fetchMyRecordNotes(client, o), c.notes, !!record && allNotes);

  const seg = (on: boolean) => `min-h-9 flex-1 rounded-lg px-2 text-[13px] font-semibold ${on ? 'bg-panel text-ink shadow-sm' : 'text-muted'}`;
  const chip = (on: boolean) => `min-h-8 rounded-full px-3 text-[12.5px] font-semibold ${on ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`;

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
            <button type="button" role="tab" aria-selected={tab === 'listings'} onClick={() => setTab('listings')} className={seg(tab === 'listings')}>
              My listings ({c.active + c.done})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'others'} onClick={() => setTab('others')} className={seg(tab === 'others')}>
              From others ({c.others})
            </button>
          </div>
          {tab === 'listings' && (
            <>
              <div className="flex gap-1.5" role="group" aria-label="Show my listings">
                <button type="button" aria-pressed={state === 'active'} onClick={() => setState('active')} className={chip(state === 'active')}>
                  Active ({c.active})
                </button>
                <button type="button" aria-pressed={state === 'done'} onClick={() => setState('done')} className={chip(state === 'done')}>
                  Done ({c.done})
                </button>
              </div>
              {c[state] === 0 ? (
                <p className="text-[12.5px] text-muted">
                  {state === 'active' ? 'Nothing for sale or wanted right now. Tap + New listing in the Market.' : 'Sold, given away and closed listings show here.'}
                </p>
              ) : (
                <ul className="space-y-1.5" aria-label="My listings">
                  {listings.items.map((l) => (
                    <MyListingRow key={l.id} client={client} l={l} month={l.doneMonth} onOpen={() => setOpenId(l.id)} />
                  ))}
                </ul>
              )}
              {listings.error && <p className="text-[12.5px] text-accent">{listings.error}</p>}
              <LoadMore shown={listings.items.length} total={c[state]} loading={listings.loading} onMore={listings.loadMore} />
            </>
          )}
          {tab === 'others' && (
            <>
              {c.others === 0 ? (
                <p className="text-[12.5px] text-muted">Things you buy or get from neighbours’ listings show here.</p>
              ) : (
                <ul className="space-y-1.5" aria-label="From others">
                  {others.items.map((o) => (
                    <OtherTradeRow key={o.trade.id} o={o} onOpen={() => setChat(o.trade)} />
                  ))}
                </ul>
              )}
              {others.error && <p className="text-[12.5px] text-accent">{others.error}</p>}
              <LoadMore shown={others.items.length} total={c.others} loading={others.loading} onMore={others.loadMore} />
            </>
          )}
          <div className="space-y-1.5">
            <h2 className="text-[13px] font-semibold text-muted">👍 notes from neighbours{c.notes > 0 ? ` (${c.notes})` : ''}</h2>
            <NoteList notes={allNotes ? notes.items : record.notes} empty="Notes neighbours leave with a 👍 show here and on your house." />
            {!allNotes && c.notes > record.notes.length && (
              <button type="button" onClick={() => setAllNotes(true)} className="text-[12.5px] font-semibold text-accent">
                See all notes ({c.notes})
              </button>
            )}
            {allNotes && <LoadMore shown={notes.items.length} total={c.notes} loading={notes.loading} onMore={notes.loadMore} />}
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
