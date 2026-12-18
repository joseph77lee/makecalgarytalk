import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast } from '../common';
import {
  closeListing,
  fetchListing,
  KIND_LABEL,
  priceLabel,
  REPLY_BUCKET_LABEL,
  reportListing,
  startTrade,
  trustLine,
  WARNING_TEXT,
  type ListingDetail,
  type Trade,
  type TradeStage,
} from './market';
import { useMarket } from './store';

const STAGE_TEXT: Record<TradeStage, string> = {
  chatting: 'Chatting',
  deal_requested: 'Confirm deal',
  deal_accepted: 'Pick meeting',
  pickup_proposed: 'Confirm meeting',
  pickup_confirmed: 'Pickup set',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

/** Compact trade thread card in the inbox or on a listing; opens the full 1:1 TradeChatSheet. */
export function TradeCard({
  trade,
  onOpenChat,
}: {
  trade: Trade;
  onOpenChat: (t: Trade) => void;
}) {
  const t = trade;
  return (
    <button
      type="button"
      onClick={() => onOpenChat(t)}
      className={`w-full space-y-1 rounded-xl border px-3 py-2 text-left text-[13px] transition-colors ${
        t.unread ? 'border-accent/55 bg-accent/10' : 'border-transparent bg-chip hover:border-line'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {t.unread && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="Unread message" />}
          <b className="truncate">{t.listingTitle ?? 'Trade'}</b>
        </span>
        <span className="shrink-0 text-[11.5px] font-semibold text-muted">{STAGE_TEXT[t.stage]}</span>
      </div>
      <p className="text-[12px] text-muted">
        With <b className="text-ink">{t.withName ?? 'a neighbour'}</b>
        {t.meetLocal ? ` · ${t.meetLocal}` : t.pickupKind === 'porch' ? ' · Porch pickup' : ''}
      </p>
      {t.lastMessage && (
        <p className="truncate text-[12.5px] text-ink/85">“{t.lastMessage}”</p>
      )}
      <span className="inline-block text-[12px] font-semibold text-accent">
        {t.unread ? 'New message — open chat →' : 'Open trade chat →'}
      </span>
    </button>
  );
}

/** A listing: what it is, who offers it, scam warnings, and 1:1 verified-only trade chat. */
export function ListingSheet({
  client,
  id,
  onSignIn,
  onOpenChat,
  onClose,
}: {
  client: SupabaseClient;
  id: string;
  onSignIn?: () => void;
  onOpenChat: (t: Trade) => void;
  onClose: () => void;
}) {
  const me = useMarket((s) => s.me);
  const reloadList = useMarket((s) => s.loadListings);
  const reloadTrades = useMarket((s) => s.loadTrades);
  const [d, setD] = useState<ListingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionId] = useState(newActionId);
  const load = useCallback(() => {
    fetchListing(client, id)
      .then(setD)
      .catch((e) => setError(errorMessage(e)));
  }, [client, id]);
  useEffect(load, [load]);
  const l = d?.listing;
  const hasLiveTrade = !!d?.trades.some((t) => t.status === 'proposed' || t.status === 'confirmed');
  const canStartChat = !!me?.signedIn && !!me.adult && me.verified && !!l && !l.mine && l.status === 'open' && !hasLiveTrade;

  const sendFirstMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!l || !message.trim()) return;
    setBusy(true);
    try {
      const trade = await startTrade(client, { actionId, listingId: l.id, message });
      setMessage('');
      showToast(`Message sent to ${l.sellerName ?? 'the seller'}`);
      await reloadTrades(client);
      onClose();
      onOpenChat(trade);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet title={l ? l.title : 'Listing'} onClose={onClose}>
      {error && <p className="text-sm text-accent">{error}</p>}
      {!d && !error && <p className="text-sm text-muted">Loading…</p>}
      {l && d && (
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-[18px] font-bold">{priceLabel(l)}</p>
            <p className="text-muted">
              {KIND_LABEL[l.kind]} · {l.communityName} · {l.daysAgo === 0 ? 'today' : `${l.daysAgo} day${l.daysAgo === 1 ? '' : 's'} ago`}
            </p>
            {l.body && <p className="mt-1.5 whitespace-pre-wrap">{l.body}</p>}
          </div>
          <p>
            By <b>{l.sellerName ?? 'a neighbour'}</b>
            <span className="block text-[12.5px] text-muted">{trustLine(l.sellerTrust)}</span>
            {l.sellerReplyBucket && (
              <span className="mt-0.5 inline-block rounded-full bg-chip px-2 py-0.5 text-[11.5px] font-semibold text-ink">
                ⏱ {REPLY_BUCKET_LABEL[l.sellerReplyBucket]}
              </span>
            )}
          </p>
          {l.warnings.map((w) => (
            <p key={w} className="rounded-xl border border-accent px-3 py-2 text-[13px]" role="alert">
              <b>Careful:</b> {WARNING_TEXT[w]}
            </p>
          ))}
          <p className="rounded-xl bg-chip px-3 py-2 text-[12.5px]">
            No public comments here — message the seller privately to agree on details. Check the item before paying and never pay in advance.
          </p>
          {d.trades.length > 0 && (
            <section className="space-y-1.5" aria-label="Trades">
              <h3 className="font-bold">{l.mine ? 'Messages & requests' : 'Your trade chat'}</h3>
              {d.trades.map((t) => (
                <TradeCard
                  key={t.id}
                  trade={t}
                  onOpenChat={(chosen) => {
                    onClose();
                    onOpenChat(chosen);
                  }}
                />
              ))}
            </section>
          )}
          {canStartChat && (
            <form onSubmit={sendFirstMessage} className="space-y-2 rounded-xl border border-line bg-chip/60 p-3" aria-label="Message seller">
              <h3 className="font-bold">Message {l.sellerName ?? 'the seller'}</h3>
              <p className="text-[12px] text-muted">
                Chat privately first. Once confirmed, you can pick a public safe spot or one-time porch pickup.
              </p>
              <textarea
                rows={3}
                maxLength={1000}
                aria-label="Message to seller"
                placeholder="Hi! Is this still available?"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-xl border border-line bg-panel px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
              />
              <button
                type="submit"
                disabled={busy || !message.trim()}
                className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50"
              >
                {busy ? 'Sending…' : `Message ${l.sellerName ?? 'seller'}`}
              </button>
            </form>
          )}
          {!l.mine && me?.signedIn && !me.adult && <p className="text-muted">Confirm you are 18+ on the Market tab to trade.</p>}
          {!l.mine && me?.signedIn && me.adult && !me.verified && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px]">
              <b>Verified residents only:</b> Verify your neighbourhood on the Market tab to message sellers or post listings.
            </p>
          )}
          {!me?.signedIn && (
            <div className="space-y-2 rounded-xl border border-line bg-chip p-3">
              <p className="text-sm text-muted">Sign in and verify your neighbourhood to message sellers or trade safely.</p>
              {onSignIn && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSignIn();
                  }}
                  className="min-h-11 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent"
                >
                  Sign in / Join to trade
                </button>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {l.mine && l.status === 'open' && (
              <button
                type="button"
                onClick={() =>
                  void closeListing(client, l.id)
                    .then(() => {
                      showToast('Listing closed.');
                      void reloadList(client);
                      onClose();
                    })
                    .catch((e) => showToast(errorMessage(e), 'error'))
                }
                className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold"
              >
                Close listing
              </button>
            )}
            {!l.mine && me?.signedIn && (
              <button
                type="button"
                onClick={() =>
                  void reportListing(client, l.id, 'Reported from the listing')
                    .then(() => showToast('Thanks — the listing was reported.'))
                    .catch((e) => showToast(errorMessage(e), 'error'))
                }
                className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold"
              >
                Report
              </button>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
