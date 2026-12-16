import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast, SkeletonLines } from '../common';
import { ADULT_TEXT, declareAdult, KIND_LABEL, LISTING_KINDS, priceLabel, type Listing } from './market';
import { useMarket } from './store';
import { VerifyCard } from './VerifyCard';
import { ListingSheet, TradeCard } from './ListingSheet';
import { NewListingSheet } from './NewListingSheet';

function ListingRow({ l, onOpen }: { l: Listing; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-start justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-left">
        <span className="min-w-0">
          <b className="block truncate text-[14px]">{l.title}</b>
          <span className="block text-[12px] text-muted">
            {l.communityName} · {l.sellerName ?? 'a neighbour'}
            {l.sellerTrust.verified ? ' ✓' : ''}
            {l.daysAgo === 0 ? ' · today' : ` · ${l.daysAgo}d`}
            {l.warnings.length > 0 ? ' · ⚠︎ careful' : ''}
          </span>
        </span>
        <span className="shrink-0 text-[14px] font-bold">{priceLabel(l)}</span>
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
 * The Market tab (requirement.md v2.6 §13): listings from my community and its neighbours (or all of
 * Calgary), my trades, location verification, and posting.
 */
export function MarketScreen({ client, signedIn }: { client: SupabaseClient; signedIn: boolean }) {
  const s = useMarket();
  const [creating, setCreating] = useState(false);
  const { loadMe, loadListings, loadTrades } = s;
  useEffect(() => {
    void loadMe(client);
    void loadListings(client);
    if (signedIn) void loadTrades(client);
  }, [client, signedIn, loadMe, loadListings, loadTrades]);
  const me = s.me;
  const live = s.trades.filter((t) => t.status === 'proposed' || t.status === 'confirmed' || (t.status === 'completed' && !t.iReviewed));
  const chip = (on: boolean) => `min-h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold ${on ? 'bg-accent text-on-accent' : 'bg-chip'}`;
  return (
    <>
      {signedIn && me && !me.adult && <AdultGate client={client} />}
      {signedIn && me?.adult && live.length > 0 && (
        <section className="panel space-y-1.5 px-3 py-2.5" aria-label="My trades">
          <h2 className="text-[15px] font-bold">My trades</h2>
          {live.map((t) => (
            <TradeCard key={t.id} client={client} trade={t} onChange={() => void loadTrades(client)} />
          ))}
        </section>
      )}
      <section className="panel space-y-2 px-3 py-2.5" aria-label="Market">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold">Neighbour market</h2>
          {signedIn && me?.adult && (
            <button type="button" onClick={() => setCreating(true)} className="min-h-9 rounded-full bg-accent px-3 text-[13px] font-semibold text-on-accent">
              + New listing
            </button>
          )}
        </div>
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Where">
          <button type="button" aria-pressed={s.scope === 'near'} onClick={() => s.setScope(client, 'near')} className={chip(s.scope === 'near')}>
            Near me
          </button>
          <button type="button" aria-pressed={s.scope === 'calgary'} onClick={() => s.setScope(client, 'calgary')} className={chip(s.scope === 'calgary')}>
            All Calgary
          </button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Kind">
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
          <p className="text-[13px] text-muted">{s.scope === 'near' ? 'Nothing near you yet. Try All Calgary, or post the first listing.' : 'No listings yet.'}</p>
        )}
        <ul className="space-y-1.5">
          {s.listings?.map((l) => (
            <ListingRow key={l.id} l={l} onOpen={() => s.open(l.id)} />
          ))}
        </ul>
        {!signedIn && <p className="text-[12.5px] text-muted">Sign in on Home to post or trade.</p>}
      </section>
      {signedIn && me?.adult && <VerifyCard client={client} onVerified={() => void loadMe(client)} />}
      {s.openId && <ListingSheet key={s.openId} client={client} id={s.openId} onClose={() => s.open(null)} />}
      {creating && <NewListingSheet client={client} onClose={() => setCreating(false)} />}
    </>
  );
}
