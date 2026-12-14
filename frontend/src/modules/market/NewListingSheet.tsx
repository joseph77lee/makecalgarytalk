import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast } from '../common';
import { createListing, KIND_LABEL, LISTING_KINDS, parsePrice, type ListingKind } from './market';
import { useMarket } from './store';

/** Posting to the market: sell and swap for verified residents, giveaways and "looking for" for everyone. */
export function NewListingSheet({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const me = useMarket((s) => s.me);
  const reload = useMarket((s) => s.loadListings);
  const allowed = me?.canPost ?? [];
  const [kind, setKind] = useState<ListingKind>(allowed.includes('sell') ? 'sell' : 'free');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionId] = useState(newActionId);
  const cents = kind === 'sell' ? parsePrice(price) : null;
  const ready = title.trim().length >= 3 && (kind !== 'sell' || cents !== null);
  const post = async () => {
    setBusy(true);
    try {
      const r = await createListing(client, { actionId, kind, title: title.trim(), body: body.trim(), priceCents: cents });
      showToast(r.earned > 0 ? `Listed! +${r.earned} Materials` : 'Listed!', r.earned > 0 ? 'reward' : 'info');
      void reload(client);
      onClose();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet title="New listing" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Kind</legend>
          {LISTING_KINDS.map((k) => {
            const ok = allowed.includes(k);
            return (
              <button
                key={k}
                type="button"
                disabled={!ok}
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={`min-h-9 rounded-full px-3 text-[13px] font-semibold disabled:opacity-40 ${kind === k ? 'bg-accent text-on-accent' : 'bg-chip'}`}
              >
                {KIND_LABEL[k]}
              </button>
            );
          })}
        </fieldset>
        {!allowed.includes('sell') && <p className="text-[12.5px] text-muted">Selling and swapping open once you are a verified resident.</p>}
        <label className="block">
          <span className="text-[12.5px] text-muted">Title</span>
          <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" />
        </label>
        {kind === 'sell' && (
          <label className="block">
            <span className="text-[12.5px] text-muted">Price (CAD)</span>
            <input inputMode="decimal" value={price} placeholder="$" onChange={(e) => setPrice(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" />
          </label>
        )}
        <label className="block">
          <span className="text-[12.5px] text-muted">Description</span>
          <textarea value={body} maxLength={1000} rows={4} onChange={(e) => setBody(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-panel px-2 py-1.5" />
        </label>
        <p className="text-[12.5px] text-muted">
          Not allowed: weapons, drugs, alcohol, tobacco or cannabis, animals, recalled items. Never ask for payment in advance.
        </p>
        <button type="button" disabled={!ready || busy} onClick={() => void post()} className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50">
          Post listing
        </button>
      </div>
    </BottomSheet>
  );
}
