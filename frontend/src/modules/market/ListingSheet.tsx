import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, PHOTOS_HIDDEN_SENT, photosHiddenText, ReportButton, reportWarning, showToast } from '../common';
import {
  closeListing,
  completeListing,
  DONE_LABEL,
  fetchListing,
  handoverText,
  paymentLabel,
  KIND_LABEL,
  listingReportReasons,
  myPriceLabel,
  priceLabel,
  soldPrice,
  REPLY_BUCKET_LABEL,
  reportListing,
  stageLabel,
  startTrade,
  trustLine,
  watchListing,
  WARNING_TEXT,
  listingContactText,
  type ListingDetail,
  type Trade,
} from './market';
import { PhotoStrip } from '../photos';
import { SoldPriceField } from './SoldPriceField';
import { useMarket } from './store';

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
        <span className="shrink-0 text-[11.5px] font-semibold text-muted">{stageLabel(t)}</span>
      </div>
      <p className="text-[12px] text-muted">
        <span className="mr-1 rounded bg-panel px-1.5 py-0.5 text-[10.5px] font-semibold text-ink">
          {t.iGive ? (t.listingKind === 'sell' ? 'Selling' : 'Giving') : t.listingKind === 'sell' ? 'Buying' : 'Getting'}
        </span>
        With <b className="text-ink">{t.withName ?? 'a neighbour'}</b>
        {t.status === 'live' && t.listingState === 'reserved_other'
          ? t.reservedWithName
            ? ` · Reserved for ${t.reservedWithName}`
            : ' · Reserved for another'
          : t.status === 'live' && t.appointment && !t.appointment.expired
            ? ` · ${t.appointment.meetLocal}`
            : ''}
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
  onReported,
  onClose,
}: {
  client: SupabaseClient;
  id: string;
  onSignIn?: () => void;
  onOpenChat: (t: Trade) => void;
  /** Its photos may be hidden now: a list that shows it reloads. */
  onReported?: () => void;
  onClose: () => void;
}) {
  const me = useMarket((s) => s.me);
  const reloadList = useMarket((s) => s.loadListings);
  const reloadTrades = useMarket((s) => s.loadTrades);
  const [d, setD] = useState<ListingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerDollars, setOfferDollars] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionId] = useState(newActionId);
  const [confirm, setConfirm] = useState<'close' | 'outside' | null>(null);
  const [soldFor, setSoldFor] = useState('');
  const [watching, setWatching] = useState<boolean | null>(null);
  const load = useCallback(() => {
    fetchListing(client, id)
      .then(setD)
      .catch((e) => setError(errorMessage(e)));
  }, [client, id]);
  useEffect(load, [load]);
  const l = d?.listing;
  const hasLiveTrade = !!d?.trades.some((t) => t.status === 'live');
  const canStartChat = !!me?.signedIn && !!me.adult && me.verified && !!l && !l.mine && l.status === 'open' && !l.reserved && !l.hidden && !hasLiveTrade;
  const isWatching = watching ?? l?.watching ?? false;
  const ownerAct = (work: () => Promise<unknown>, done: string) =>
    void work()
      .then(() => {
        showToast(done);
        setConfirm(null);
        void reloadList(client);
        void reloadTrades(client);
        onClose();
      })
      .catch((e) => showToast(errorMessage(e), 'error'));

  const startWithText = async (textToSend: string) => {
    if (!l || !textToSend.trim() || busy) return;
    setBusy(true);
    try {
      const trade = await startTrade(client, { actionId, listingId: l.id, message: textToSend.trim() });
      setMessage('');
      setOfferDollars('');
      setOfferOpen(false);
      showToast(`Sent to ${l.sellerName ?? 'the seller'}`);
      await reloadTrades(client);
      onClose();
      onOpenChat(trade);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendFirstMessage = async (e: FormEvent) => {
    e.preventDefault();
    await startWithText(message);
  };

  const sendOffer = async (e: FormEvent) => {
    e.preventDefault();
    const clean = offerDollars.replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(clean)) {
      showToast('Enter a valid dollar amount (e.g. 25)', 'error');
      return;
    }
    await startWithText(`💵 Offer: $${clean} — would you accept this?`);
  };

  return (
    <BottomSheet title={l ? l.title : 'Listing'} onClose={onClose}>
      {error && <p className="text-sm text-accent">{error}</p>}
      {!d && !error && <p className="text-sm text-muted">Loading…</p>}
      {l && d && (
        <div className="space-y-3 text-sm">
          {l.hidden && <p className="rounded-xl bg-chip px-3 py-2 text-[12.5px] text-accent">Your listing was reported. Only you see it until we have checked it.</p>}
          <PhotoStrip client={client} photos={l.photos} title={l.title} />
          {l.photosHidden && <p className="rounded-xl bg-chip px-3 py-2 text-[12.5px] text-muted">{photosHiddenText(l.mine)}</p>}
          <div>
            <p className="text-[18px] font-bold">{l.mine ? myPriceLabel(l) : priceLabel(l)}</p>
            <p className="text-muted">
              {KIND_LABEL[l.kind]} · {l.communityName} · {l.daysAgo === 0 ? 'today' : `${l.daysAgo} day${l.daysAgo === 1 ? '' : 's'} ago`}
            </p>
            {l.body && <p className="mt-1.5 whitespace-pre-wrap">{l.body}</p>}
            {l.kind !== 'looking' && (
              <p className="mt-1.5 text-[12.5px]">
                {handoverText(l.handover, l.sellerName, l.mine)}
                {l.kind === 'sell' && paymentLabel(l.payCash, l.payEtransfer) && (
                  <span className="block text-muted">💵 {paymentLabel(l.payCash, l.payEtransfer)}</span>
                )}
              </p>
            )}
            {l.done && <p className="mt-1 text-[12.5px] font-semibold text-muted">{DONE_LABEL[l.kind]}</p>}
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
            {listingContactText(l.kind)}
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
          {!l.mine && l.reserved && !hasLiveTrade && (
            <div className="space-y-2 rounded-xl border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-[13px]">
              <p>
                <b>Reserved</b> for another neighbour. It may open up again.
              </p>
              {me?.signedIn && me.verified && (
                <button
                  type="button"
                  aria-pressed={isWatching}
                  onClick={() =>
                    void watchListing(client, l.id, !isWatching)
                      .then((w) => {
                        setWatching(w);
                        showToast(w ? 'We’ll tell you if it’s available again' : 'OK — no notice');
                      })
                      .catch((e) => showToast(errorMessage(e), 'error'))
                  }
                  className="min-h-9 rounded-full border border-line bg-panel px-3 text-[13px] font-semibold text-ink"
                >
                  {isWatching ? '🔔 We’ll tell you' : 'Tell me if it’s available again'}
                </button>
              )}
            </div>
          )}
          {canStartChat && (
            <section className="space-y-2.5 rounded-xl border border-line bg-chip/60 p-3" aria-label="Quick message seller">
              <h3 className="font-bold">Start a trade with {l.sellerName ?? 'the seller'}</h3>
              <p className="text-[12px] text-muted">Tap a quick button — no typing needed:</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void startWithText("Hi! I'm interested — I can pick up today or tomorrow.")}
                  className="min-h-9 rounded-full bg-accent px-3 text-[13px] font-semibold text-on-accent disabled:opacity-50"
                >
                  Can pick up today/tomorrow
                </button>
                {l.kind === 'sell' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setOfferOpen((v) => !v)}
                    className="min-h-9 rounded-full border border-line bg-panel px-3 text-[13px] font-semibold text-ink disabled:opacity-50"
                  >
                    💵 Make an offer ($)
                  </button>
                )}
              </div>
              {offerOpen && l.kind === 'sell' && (
                <form onSubmit={sendOffer} className="flex items-center gap-2 rounded-xl border border-line bg-panel p-2">
                  <span className="pl-1 font-bold text-muted">$</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Offer amount in dollars"
                    placeholder="e.g. 25"
                    value={offerDollars}
                    onChange={(e) => setOfferDollars(e.target.value)}
                    className="min-h-9 min-w-0 flex-1 rounded-lg border border-line bg-chip px-2.5 text-base text-ink"
                  />
                  <button
                    type="submit"
                    disabled={busy || !offerDollars.trim()}
                    className="min-h-9 shrink-0 rounded-lg bg-accent px-3 text-[13px] font-semibold text-on-accent disabled:opacity-50"
                  >
                    Send offer
                  </button>
                </form>
              )}
              <form onSubmit={sendFirstMessage} className="flex items-center gap-2 pt-0.5">
                <input
                  maxLength={1000}
                  aria-label="Custom message to seller"
                  placeholder="Ask a question or suggest a pickup time…"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="min-h-10 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 py-1.5 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
                />
                <button
                  type="submit"
                  disabled={busy || !message.trim()}
                  className="min-h-10 shrink-0 rounded-xl bg-accent px-3.5 text-[13px] font-semibold text-on-accent disabled:opacity-50"
                >
                  Send
                </button>
              </form>
            </section>
          )}
          {!l.mine && me?.signedIn && !me.adult && <p className="text-muted">Confirm you are 18+ on the Market tab to trade.</p>}
          {!l.mine && me?.signedIn && me.adult && !me.verified && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px]">
              <b>Verified residents only:</b> Verify your neighbourhood on the Market tab to message sellers or post listings.
            </p>
          )}
          {!l.mine && !me?.signedIn && (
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
          {confirm && l.mine && (
            <div className="space-y-2 rounded-xl border border-line bg-chip p-3 text-[13px]" role="group" aria-label="Confirm">
              <p>
                {confirm === 'close' ? (
                  <>
                    <b>Close this listing?</b> {l.reserved ? 'The reservation and every chat end; ' : 'Every chat on it ends; '}
                    neighbours are told.
                  </>
                ) : (
                  <>
                    <b>{DONE_LABEL[l.kind]} to someone outside the app?</b> The listing leaves Browse and every chat on it ends.
                  </>
                )}
              </p>
              {confirm === 'outside' && l.kind === 'sell' && <SoldPriceField value={soldFor} onChange={setSoldFor} />}
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setConfirm(null)} className="min-h-9 rounded-full bg-panel px-3 text-[13px] font-semibold">
                  Back
                </button>
                <button
                  type="button"
                  disabled={confirm === 'outside' && !soldPrice(soldFor).ok}
                  onClick={() =>
                    confirm === 'close'
                      ? ownerAct(() => closeListing(client, l.id), 'Listing closed.')
                      : ownerAct(() => completeListing(client, l.id, null, soldPrice(soldFor).cents), `Marked as ${DONE_LABEL[l.kind].toLowerCase()}.`)
                  }
                  className="min-h-9 rounded-full bg-accent px-3 text-[13px] font-semibold text-on-accent disabled:opacity-50"
                >
                  {confirm === 'close' ? 'Yes, close' : `Yes, ${DONE_LABEL[l.kind].toLowerCase()}`}
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {l.mine && l.status === 'open' && !confirm && (
              <>
                <button type="button" onClick={() => setConfirm('outside')} className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold">
                  {DONE_LABEL[l.kind]} outside the app
                </button>
                <button type="button" onClick={() => setConfirm('close')} className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold">
                  Close listing
                </button>
              </>
            )}
            {!l.mine && me?.signedIn && (
              <ReportButton
                reasons={listingReportReasons(l.photos.length > 0)}
                warning={(r) => reportWarning(r, l.photos.length > 0)}
                reported={l.iReported}
                onReport={async (reason, details) => {
                  await reportListing(client, l.id, reason, details);
                  // One urgent report can hide the photos: show what others see now, and say so.
                  const now = await fetchListing(client, l.id).catch(() => null);
                  if (!now) return;
                  setD(now);
                  void reloadList(client);
                  onReported?.();
                  if (now.listing.photosHidden && !l.photosHidden) return PHOTOS_HIDDEN_SENT;
                }}
              />
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
