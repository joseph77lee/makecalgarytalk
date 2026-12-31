import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, DiscardConfirm, errorMessage, newActionId, showToast } from '../common';
import { PhotoPicker, photoHint, usePhotoPicker } from '../photos';
import { createListing, KIND_LABEL, LISTING_KINDS, parsePrice, postHint, type Handover, type ListingKind } from './market';
import { useMarket } from './store';

/** Posting to the market (verified residents): what it is, the price, how it is handed over and the payment accepted (requirement v2.18 §13.3). */
export function NewListingSheet({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const me = useMarket((s) => s.me);
  const reload = useMarket((s) => s.loadListings);
  const allowed = me?.canPost ?? [];
  const [kind, setKind] = useState<ListingKind>(allowed.includes('sell') ? 'sell' : 'free');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [price, setPrice] = useState('');
  // Two ticks each (at least one stays on): pickup at my place / meet somewhere; cash / e-Transfer.
  const [home, setHome] = useState(true);
  const [meet, setMeet] = useState(false);
  const [cash, setCash] = useState(true);
  const [etransfer, setEtransfer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionId] = useState(newActionId);
  const cents = kind === 'sell' ? parsePrice(price) : null;
  const handover: Handover = home && meet ? 'either' : meet ? 'meet' : 'home';
  const picker = usePhotoPicker(client, 'listing');
  const hint = postHint(kind, title, cents) ?? photoHint(picker.photos.map((p) => p.state));
  const ready = hint === null;
  // Closing by accident must not lose what was written, as when writing a post (requirement v2.41 §13.3).
  const [leaving, setLeaving] = useState(false);
  const unsaved = [title, body, price].some((x) => x.trim() !== '') || picker.photos.length > 0;
  const close = () => (unsaved && !busy ? setLeaving(true) : onClose());
  const post = async () => {
    setBusy(true);
    try {
      await createListing(client, {
        actionId,
        kind,
        title: title.trim(),
        body: body.trim(),
        priceCents: cents,
        handover: kind === 'looking' ? 'either' : handover,
        payCash: kind === 'sell' && cash,
        payEtransfer: kind === 'sell' && etransfer,
        photoIds: picker.photos.flatMap((p) => p.id ?? []),
      });
      showToast('Listed!');
      void reload(client);
      onClose();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet title="New listing" onClose={close}>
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
        <PhotoPicker {...picker} />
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
        {kind !== 'looking' && (
          <fieldset className="space-y-1.5">
            <legend className="text-[12.5px] text-muted">How it is handed over (one or both)</legend>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Handover">
              <Tick on={home} label="🏠 Pickup at my place" onClick={() => (meet || !home) && setHome(!home)} />
              <Tick on={meet} label="📍 Meet somewhere" onClick={() => (home || !meet) && setMeet(!meet)} />
            </div>
            <p className="text-[11.5px] text-muted">
              {home
                ? 'No address is shown on the listing. You send it only to the neighbour you reserve the item for.'
                : 'You agree on a public place in the chat.'}
            </p>
          </fieldset>
        )}
        {kind === 'sell' && (
          <fieldset className="space-y-1.5">
            <legend className="text-[12.5px] text-muted">Payment you accept (one or both)</legend>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Payment">
              <Tick on={cash} label="Cash" onClick={() => (etransfer || !cash) && setCash(!cash)} />
              <Tick on={etransfer} label="e-Transfer" onClick={() => (cash || !etransfer) && setEtransfer(!etransfer)} />
            </div>
          </fieldset>
        )}
        <p className="text-[12.5px] text-muted">
          Not allowed: weapons, drugs, alcohol, tobacco or cannabis, animals, recalled items. Never ask for payment in advance.
        </p>
        {hint && <p className="text-[12.5px] text-muted">{hint}</p>}
        <button type="button" disabled={!ready || busy} onClick={() => void post()} className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50">
          Post listing
        </button>
        {leaving && unsaved && (
          <DiscardConfirm question="Discard this listing?" text="What you wrote is not saved." onKeep={() => setLeaving(false)} onDiscard={onClose} />
        )}
      </div>
    </BottomSheet>
  );
}

/** A toggle chip; the sheet keeps at least one chip of each group on. */
function Tick({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-9 rounded-full px-3 text-[12.5px] font-semibold ${on ? 'bg-accent text-on-accent' : 'bg-chip'}`}
    >
      {on ? '✓ ' : ''}
      {label}
    </button>
  );
}
