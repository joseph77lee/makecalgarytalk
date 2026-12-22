import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast, SkeletonLines } from '../common';
import { ADULT_TEXT, declareAdult, KIND_LABEL, LISTING_KINDS, myListingState, priceLabel, REPLY_BUCKET_LABEL, sortActive, watchListing, type Listing, type MyListing, type Trade } from './market';
import { useMarket } from './store';
import { VerifyCard } from './VerifyCard';
import { ListingSheet, TradeCard } from './ListingSheet';
import { NewListingSheet } from './NewListingSheet';
import { TradeChatSheet } from './TradeChatSheet';

function ListingRow({ l, onOpen }: { l: Listing; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-start justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <b className="truncate text-[14px]">{l.title}</b>
            {l.mine && (
              <span className="shrink-0 rounded-full border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] font-bold text-accent">Yours</span>
            )}
            {l.reserved && (
              <span className="shrink-0 rounded-full border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                Reserved
              </span>
            )}
          </span>
          <span className="block text-[12px] text-muted">
            {l.communityName} · {l.sellerName ?? 'a neighbour'}
            {l.sellerTrust.verified ? ' ✓' : ''}
            {l.sellerTrust.trusted ? ' 🤝' : ''}
            {l.daysAgo === 0 ? ' · today' : ` · ${l.daysAgo}d`}
            {l.warnings.length > 0 ? ' · ⚠︎ careful' : ''}
          </span>
          {l.sellerReplyBucket && (
            <span className="block text-[11px] text-muted">⏱ {REPLY_BUCKET_LABEL[l.sellerReplyBucket]}</span>
          )}
        </span>
        <span className="shrink-0 text-[14px] font-bold">{priceLabel(l)}</span>
      </button>
    </li>
  );
}

/** One of my listings in My trades (requirement v2.17): title, price and where it stands. */
function MyListingRow({ l, onOpen }: { l: MyListing; onOpen: () => void }) {
  const state = myListingState(l);
  const done = l.status === 'closed';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left ${done ? 'bg-chip/60 text-muted' : 'bg-chip'}`}
      >
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            {l.needsMe && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="Waiting for you" />}
            <b className={`block truncate text-[13.5px] ${done ? '' : 'text-ink'}`}>{l.title}</b>
          </span>
          <span className="block text-[12px] text-muted">{priceLabel(l)}</span>
        </span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            l.reserved || l.needsMe ? 'border border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200' : 'bg-panel text-muted'
          }`}
        >
          {state}
        </span>
      </button>
    </li>
  );
}

/** The 18+ self-declaration (requirement.md §6.1), recorded with its wording version. */
function AdultGate({ client }: { client: SupabaseClient }) {
  const setMe = useMarket((s) => s.setMe);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="18+">
      <h2 className="text-[15px] font-bold">The market is for adults</h2>
      <label className="flex gap-2 text-[13px]">
        <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5" />
        <span>{ADULT_TEXT}</span>
      </label>
      <button
        type="button"
        disabled={!ticked || busy}
        onClick={() => {
          setBusy(true);
          declareAdult(client)
            .then(setMe)
            .catch((e) => showToast(errorMessage(e), 'error'))
            .finally(() => setBusy(false));
        }}
        className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50"
      >
        Continue to the market
      </button>
    </section>
  );
}

/**
 * The Market tab (requirement.md v2.8 §13): listings from my community and its neighbours (or all of
 * Calgary), my trades, location verification, and posting.
 */
export function MarketScreen({
  client,
  signedIn,
  communityName,
  userKey = 'visitor',
  onSignIn,
  onClose,
}: {
  client: SupabaseClient;
  signedIn: boolean;
  communityName?: string | null;
  userKey?: string;
  onSignIn?: () => void;
  onClose?: () => void;
}) {
  const s = useMarket();
  const [marketTab, setMarketTab] = useState<'browse' | 'trades'>('browse');
  const [tradeFilter, setTradeFilter] = useState<'all' | 'selling' | 'buying'>('all');
  const [creating, setCreating] = useState(false);
  const [showVerifiedInfo, setShowVerifiedInfo] = useState(false);
  const [activeTrade, setActiveTrade] = useState<Trade | null>(null);
  const [showAllMine, setShowAllMine] = useState(false);
  const { loadMe, loadListings, loadTrades, loadMyListings, setScope } = s;

  // Visitors have no home community: keep their scope on All Calgary so the UI is honest.
  useEffect(() => {
    void loadMe(client);
    if (!signedIn && s.scope === 'near') {
      setScope(client, 'calgary');
    } else {
      void loadListings(client);
    }
    if (signedIn) {
      void loadTrades(client);
      void loadMyListings(client);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, signedIn, loadMe, loadListings, loadTrades, loadMyListings, setScope]);

  // Live updates (requirement v2.12): the open chat always shows the trade from the (re)loaded list;
  // the trade it was opened with only covers the moment before the list has it.
  const shownTrade = activeTrade ? (s.trades.find((t) => t.id === activeTrade.id) ?? activeTrade) : null;

  const me = s.me;
  // Selling = I hand the item over (on a "looking for" listing that is the responder).
  const matchesRole = (t: Trade) => (tradeFilter === 'all' ? true : tradeFilter === 'selling' ? t.iGive : !t.iGive);
  // Live chats, done ones still waiting for my review, and unread news on ended ones stay in Active until opened.
  const allLive = s.trades.filter((t) => t.status === 'live' || (t.status === 'done' && t.canReview) || t.unread);
  const live = sortActive(allLive.filter(matchesRole));
  const mine = s.myListings ?? [];
  const MINE_SHOWN = 3;
  const mineShown = showAllMine ? mine : mine.slice(0, MINE_SHOWN);
  const past = s.trades.filter((t) => !allLive.includes(t)).filter(matchesRole);
  const unreadLive = allLive.filter((t) => t.unread).length;
  const openChat = (t: Trade) => setActiveTrade(t);
  const chip = (on: boolean) => `min-h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold ${on ? 'bg-accent text-on-accent' : 'bg-chip'}`;

  return (
    <>
      {signedIn && me && !me.adult && <AdultGate client={client} />}
      {/* Unverified residents see the compact, dismissible verification card at the top so listings never bury it. */}
      {signedIn && me?.adult && !me.verified && (
        <VerifyCard client={client} communityName={communityName} userKey={userKey} onVerified={() => void loadMe(client)} />
      )}

      <section className="panel space-y-2.5 px-3 py-2.5" aria-label="Market">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h2 className="text-[16px] font-bold">Neighbour market</h2>
            {signedIn && me?.verified && (
              <button
                type="button"
                aria-expanded={showVerifiedInfo}
                onClick={() => setShowVerifiedInfo((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/45 bg-emerald-500/15 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-800 dark:text-emerald-200"
              >
                <span aria-hidden="true">✓</span> Verified
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {signedIn && me?.adult && me.verified && (
              <button type="button" onClick={() => setCreating(true)} className="min-h-9 rounded-full bg-accent px-3 text-[13px] font-semibold text-on-accent">
                + New listing
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Back to map"
                title="Back to map"
                className="grid size-9 place-items-center rounded-full border border-line bg-chip text-ink hover:border-accent/40"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Clean 2-tab switcher so Browse stays uncluttered even with 10+ active trade conversations. */}
        {signedIn && me?.adult && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-chip p-1" role="tablist" aria-label="Market sections">
            <button
              type="button"
              role="tab"
              aria-selected={marketTab === 'browse'}
              onClick={() => setMarketTab('browse')}
              className={`min-h-9 rounded-lg px-2 text-[13px] font-semibold transition-colors ${
                marketTab === 'browse' ? 'bg-panel text-ink shadow-sm' : 'text-muted'
              }`}
            >
              Browse
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={marketTab === 'trades'}
              onClick={() => setMarketTab('trades')}
              className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold transition-colors ${
                marketTab === 'trades' ? 'bg-panel text-ink shadow-sm' : 'text-muted'
              }`}
            >
              <span>My trades{allLive.length > 0 ? ` (${allLive.length})` : ''}</span>
              {unreadLive > 0 && (
                <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] leading-5 font-bold text-on-accent">
                  {unreadLive}
                </span>
              )}
            </button>
          </div>
        )}

        {/* "Tell me if it's available again": one notice per listing, gone once opened. */}
        {signedIn &&
          me?.availableAgain.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => {
                s.open(a.id);
                void watchListing(client, a.id, false).finally(() => void loadMe(client));
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/10 px-3 py-2 text-left text-[13px] font-semibold text-ink"
            >
              <span>🔔 {a.title} is available again</span>
              <span className="text-accent">Open →</span>
            </button>
          ))}

        {/* Compact 1-line unread nudge on Browse so new messages are never missed without crowding listings. */}
        {signedIn && me?.adult && marketTab === 'browse' && unreadLive > 0 && (
          <button
            type="button"
            onClick={() => setMarketTab('trades')}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-accent/45 bg-accent/10 px-3 py-2 text-left text-[13px] font-semibold text-ink"
          >
            <span className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-accent" aria-hidden="true" />
              {unreadLive} unread trade message{unreadLive === 1 ? '' : 's'}
            </span>
            <span className="text-accent">Open →</span>
          </button>
        )}

        {showVerifiedInfo && me?.verified && (
          <p className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-[12px] text-emerald-900 dark:text-emerald-200">
            Verified resident{communityName ? ` of ${communityName}` : ''} — you can post listings and message neighbours to trade.
          </p>
        )}
        {signedIn && me?.adult && !me.verified && (
          <p className="text-[12px] text-muted">
            Browse-only until verified — verify your neighbourhood above to post listings or message sellers.
          </p>
        )}

        {marketTab === 'trades' && signedIn && me?.adult ? (
          <div className="space-y-3" aria-label="My trades and messages">
            <div className="flex gap-1.5" role="group" aria-label="Filter trades by role">
              {(
                [
                  ['all', 'All'],
                  ['selling', 'Selling'],
                  ['buying', 'Buying'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tradeFilter === id}
                  onClick={() => setTradeFilter(id)}
                  className={chip(tradeFilter === id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {tradeFilter !== 'buying' && mine.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[12.5px] font-semibold text-muted">My listings ({mine.length})</h3>
                <ul className="space-y-1.5" aria-label="My listings">
                  {mineShown.map((l) => (
                    <MyListingRow key={l.id} l={l} onOpen={() => s.open(l.id)} />
                  ))}
                </ul>
                {mine.length > MINE_SHOWN && (
                  <button type="button" onClick={() => setShowAllMine((v) => !v)} className="text-[12px] font-semibold text-accent">
                    {showAllMine ? 'Show fewer' : `Show all ${mine.length}`}
                  </button>
                )}
              </div>
            )}
            {live.length === 0 && past.length === 0 && (
              <p className="py-3 text-center text-[13px] text-muted">
                {tradeFilter === 'all'
                  ? 'No trade chats yet. Tap any listing on Browse to message a neighbour.'
                  : `No ${tradeFilter} chats yet.`}
              </p>
            )}
            {live.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[12.5px] font-semibold text-muted">Active ({live.length})</h3>
                {live.map((t) => (
                  <TradeCard key={t.id} trade={t} onOpenChat={openChat} />
                ))}
              </div>
            )}
            {past.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[12.5px] font-semibold text-muted">Past ({past.length})</h3>
                {past.map((t) => (
                  <TradeCard key={t.id} trade={t} onOpenChat={openChat} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Where">
                {signedIn ? (
                  <>
                    <button type="button" aria-pressed={s.scope === 'near'} onClick={() => s.setScope(client, 'near')} className={chip(s.scope === 'near')}>
                      Near {communityName ?? 'me'}
                    </button>
                    <button type="button" aria-pressed={s.scope === 'calgary'} onClick={() => s.setScope(client, 'calgary')} className={chip(s.scope === 'calgary')}>
                      All Calgary
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" aria-pressed={true} onClick={() => s.setScope(client, 'calgary')} className={chip(true)}>
                      All Calgary
                    </button>
                    {onSignIn && (
                      <button type="button" onClick={onSignIn} className="min-h-9 shrink-0 rounded-full border border-line bg-chip px-3 text-[12.5px] font-semibold text-muted hover:text-ink">
                        Near my community (Sign in)
                      </button>
                    )}
                  </>
                )}
              </div>
              {signedIn && s.scope === 'near' && (
                <p className="text-[11.5px] text-muted">
                  Showing {communityName ?? 'your community'} &amp; neighbouring communities.
                </p>
              )}
            </div>

            <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Kind">
              <button type="button" aria-pressed={s.kind === null} onClick={() => s.setKind(client, null)} className={chip(s.kind === null)}>
                All
              </button>
              {LISTING_KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={s.kind === k} onClick={() => s.setKind(client, k)} className={chip(s.kind === k)}>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>

            {s.error && <p className="text-[13px] text-accent">{s.error}</p>}
            {s.listings === null && !s.error && <SkeletonLines rows={3} label="Loading listings…" />}
            {s.listings?.length === 0 && (
              <p className="text-[13px] text-muted">
                {signedIn && s.scope === 'near'
                  ? `Nothing near ${communityName ?? 'you'} yet. Try All Calgary, or post the first listing.`
                  : 'No listings yet.'}
              </p>
            )}
            <ul className="space-y-1.5">
              {s.listings?.map((l) => (
                <ListingRow key={l.id} l={l} onOpen={() => s.open(l.id)} />
              ))}
            </ul>

            {!signedIn && (
              <div className="space-y-2 rounded-xl border border-line bg-chip p-3">
                <p className="text-[13px] text-muted">Browse freely as a visitor. Join with your community to post listings or trade safely.</p>
                {onSignIn && (
                  <button type="button" onClick={onSignIn} className="min-h-11 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent">
                    Sign in / Join to post or trade
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>
      {s.openId && (
        <ListingSheet
          key={s.openId}
          client={client}
          id={s.openId}
          onSignIn={onSignIn}
          onOpenChat={openChat}
          onClose={() => {
            s.open(null);
            if (signedIn) void loadMyListings(client);
          }}
        />
      )}
      {shownTrade && (
        <TradeChatSheet
          key={shownTrade.id}
          client={client}
          trade={shownTrade}
          onChange={(updated) => {
            s.patchTrade(updated);
            setActiveTrade(updated);
            void loadTrades(client);
            // A chat change can reserve, reopen or close its listing: refresh Browse and My listings too.
            void loadListings(client);
            void loadMyListings(client);
          }}
          onClose={() => {
            setActiveTrade(null);
            void loadTrades(client);
            void loadListings(client);
            void loadMyListings(client);
          }}
        />
      )}
      {creating && (
        <NewListingSheet
          client={client}
          onClose={() => {
            setCreating(false);
            void loadMyListings(client);
          }}
        />
      )}
    </>
  );
}
