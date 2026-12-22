import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast, useServerTime } from '../common';
import {
  endChat,
  fetchListing,
  fetchTradeMessages,
  sendTradeMessage,
  stageLabel,
  WARNING_TEXT,
  type ListingKind,
  type RevealMode,
  type Spot,
  type Trade,
  type TradeMessage,
} from './market';
import { useMarket } from './store';
import { TradeSteps } from './TradeSteps';

/** What the other resident does in this chat ("Seller", "Buyer", "Offering", …). */
const THEY_GIVE: Record<ListingKind, string> = { sell: 'Seller', free: 'Giving', swap: 'Swapping', looking: 'Offering' };
const THEY_GET: Record<ListingKind, string> = { sell: 'Buyer', free: 'Taking', swap: 'Swapping', looking: 'Looking' };

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}


/**
 * Single-window messenger-style trade chat (requirement.md v2.17 §13.3):
 * - Header carries title + quiet counterpart/status subtitle + ··· menu (End chat with confirm)
 * - Middle is ONE chat timeline; the step area (TradeSteps) sits right under the last message
 * - Bottom composer with quick-reply/offer chips while the chat is live
 */
export function TradeChatSheet({
  client,
  trade,
  onChange,
  onClose,
}: {
  client: SupabaseClient;
  trade: Trade;
  onChange: (t: Trade) => void;
  onClose: () => void;
}) {
  const today = useServerTime((s) => s.value?.calgaryDay ?? '');
  const [messages, setMessages] = useState<TradeMessage[] | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmUnavailable, setConfirmUnavailable] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerDollars, setOfferDollars] = useState('');
  const actionId = useRef(newActionId());
  const bottomRef = useRef<HTMLDivElement>(null);

  // Latest trade and callback for async work, so a re-render never re-fetches by itself.
  const tradeRef = useRef(trade);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    tradeRef.current = trade;
    onChangeRef.current = onChange;
  });

  // Messages are re-read when the chat opens and whenever the message count changes; live signals
  // (requirement v2.12) refresh the trade, so the other side's messages arrive while the chat is open.
  // A live signal for this chat (or a catch-up) re-reads the messages right away, without waiting
  // for the trade list reload.
  const liveTick = useMarket((st) => (st.liveTick.tradeId === trade.id || st.liveTick.tradeId === null ? st.liveTick.n : -1));
  useEffect(() => {
    let cancelled = false;
    fetchTradeMessages(client, trade.id)
      .then((m) => {
        if (cancelled) return;
        setMessages(m);
        const t = tradeRef.current;
        if (t.unread) onChangeRef.current({ ...t, unread: false });
      })
      .catch((e) => {
        if (cancelled) return;
        setMessages((prev) => prev ?? []);
        showToast(errorMessage(e), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [client, trade.id, trade.messageCount, liveTick]);

  useEffect(() => {
    fetchListing(client, trade.listingId)
      .then((d) => setSpots(d.spots))
      .catch(() => setSpots([]));
  }, [client, trade.listingId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages?.length, trade.status, trade.listingState, trade.appointment?.ok, trade.pickupNote, trade.pickupNoteLocked]);

  const runAction = async (work: () => Promise<Trade>, done?: (t: Trade) => void | Promise<void>) => {
    setBusy(true);
    try {
      const updated = await work();
      onChange(updated);
      setShowMore(false);
      setConfirmCancel(false);
      setConfirmUnavailable(false);
      await done?.(updated);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const msg = await sendTradeMessage(client, { actionId: actionId.current, tradeId: trade.id, body: text });
      actionId.current = newActionId();
      setText('');
      setMessages((prev) => [...(prev ?? []), msg]);
      onChange({ ...trade, messageCount: trade.messageCount + 1, lastMessage: msg.body, unread: false });
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  const sendQuick = async (body: string) => {
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      const msg = await sendTradeMessage(client, { actionId: newActionId(), tradeId: trade.id, body: body.trim() });
      setMessages((prev) => [...(prev ?? []), msg]);
      onChange({ ...trade, messageCount: trade.messageCount + 1, lastMessage: msg.body, unread: false });
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  const sendCounterOffer = async (e: FormEvent) => {
    e.preventDefault();
    const clean = offerDollars.replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(clean)) {
      showToast('Enter a valid dollar amount (e.g. 25)', 'error');
      return;
    }
    const label = trade.iGive ? `💵 Counter offer: $${clean}` : `💵 Offer: $${clean} — does this work?`;
    setOfferDollars('');
    setOfferOpen(false);
    await sendQuick(label);
  };

  // The porch address itself never goes into the 30-day messages; a short notice bubble drives the unread badge.
  const onAddressShared = async (updated: Trade, mode: RevealMode) => {
    try {
      const msg = await sendTradeMessage(client, {
        actionId: newActionId(),
        tradeId: updated.id,
        body: mode === '1h_before' ? '🔒 Porch pickup address saved (unlocks 1h before pickup).' : '🏠 One-time porch pickup address shared.',
      });
      setMessages((prev) => [...(prev ?? []), msg]);
      onChange({ ...updated, messageCount: updated.messageCount + 1, lastMessage: msg.body, unread: false });
    } catch {
      // Non-fatal: the pickup address is already saved.
    }
  };

  const live = trade.status === 'live';
  // The chat the item went to stays open for messages (sorting out the handover afterwards).
  const canWrite = trade.status !== 'ended' && !trade.withLeft;
  const other = trade.withName ?? 'neighbour';
  const roleLabel = trade.iGive ? THEY_GET[trade.listingKind] : THEY_GIVE[trade.listingKind];
  const subtitle = `${other}${trade.withTrust.verified ? ' ✓' : ''}${trade.withTrust.trusted ? ' 🤝' : ''} (${roleLabel}) · ${stageLabel(trade)}`;
  const btn = 'min-h-9 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50';

  const backBtn = (
    <button
      type="button"
      onClick={onClose}
      aria-label="Back to market"
      className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-line bg-chip px-2.5 text-xs font-semibold text-ink hover:border-accent/40"
    >
      ← Back
    </button>
  );

  const moreBtn = live ? (
    <button
      type="button"
      aria-expanded={showMore}
      aria-label="More trade options"
      onClick={() => {
        setShowMore((v) => !v);
        setConfirmCancel(false);
      }}
      className="grid size-9 place-items-center rounded-full border border-line bg-chip text-sm font-bold text-muted hover:border-accent/40 hover:text-ink"
    >
      ···
    </button>
  ) : undefined;

  // Quick replies while the chat is live (offers only on sale listings; direction follows giver/receiver).
  const showChips = live && trade.listingState !== 'reserved_other';
  const sell = trade.listingKind === 'sell';
  const quickReplies = trade.iGive
    ? [
        ...(sell ? [{ label: 'Accept offer', body: 'Sounds good — I accept your offer!' }] : [{ label: 'Sounds good!', body: "Sounds good — let's do it!" }]),
        ...(sell ? [{ label: 'Price is firm', body: 'Price is firm, thanks!' }] : []),
      ]
    : [
        { label: 'Sounds good!', body: "Sounds good — let's do it!" },
        { label: 'Can pick up today', body: 'I can pick up today if that works!' },
      ];

  const composer = canWrite ? (
    <div className="space-y-1.5">
      {showChips && (
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Quick replies">
          {sell && !trade.iGive && (
            <button
              type="button"
              disabled={sending}
              onClick={() => setOfferOpen((v) => !v)}
              className="min-h-8 shrink-0 rounded-full border border-line bg-chip px-2.5 text-[12px] font-semibold text-ink hover:border-accent/40 disabled:opacity-50"
            >
              💵 Offer ($)
            </button>
          )}
          {quickReplies.map((q, idx) => (
            <div key={q.label} className="flex shrink-0 gap-1.5">
              <button
                type="button"
                disabled={sending}
                onClick={() => void sendQuick(q.body)}
                className="min-h-8 shrink-0 rounded-full border border-line bg-chip px-2.5 text-[12px] font-semibold text-ink hover:border-accent/40 disabled:opacity-50"
              >
                {q.label}
              </button>
              {sell && trade.iGive && idx === 0 && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setOfferOpen((v) => !v)}
                  className="min-h-8 shrink-0 rounded-full border border-line bg-chip px-2.5 text-[12px] font-semibold text-ink hover:border-accent/40 disabled:opacity-50"
                >
                  💵 Counter ($)
                </button>
              )}
            </div>
          ))}
          {trade.iGive && (
            <button
              type="button"
              disabled={sending}
              onClick={() => setConfirmUnavailable(true)}
              className="min-h-8 shrink-0 rounded-full border border-line bg-chip px-2.5 text-[12px] font-semibold text-ink hover:border-accent/40 disabled:opacity-50"
            >
              Sold / unavailable
            </button>
          )}
        </div>
      )}
      {confirmUnavailable && (
        <div className="space-y-1.5 rounded-xl border border-line bg-chip p-2 text-[12.5px]" role="group" aria-label="Not available">
          <p>
            <b>End this chat?</b> {other} is told it is no longer available.
          </p>
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => setConfirmUnavailable(false)} className={`${btn} border border-line bg-panel text-ink`}>
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  async () => {
                    await sendTradeMessage(client, { actionId: newActionId(), tradeId: trade.id, body: 'Sorry, this is no longer available.' });
                    return endChat(client, trade.id, 'not_available');
                  },
                  () => showToast('Chat ended'),
                )
              }
              className={`${btn} bg-accent text-on-accent`}
            >
              Yes, end it
            </button>
          </div>
        </div>
      )}
      {showChips && offerOpen && (
        <form onSubmit={sendCounterOffer} className="flex items-center gap-1.5 rounded-xl border border-line bg-chip p-1.5">
          <span className="pl-1.5 text-sm font-bold text-muted">$</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Offer amount in dollars"
            placeholder="Amount"
            value={offerDollars}
            onChange={(e) => setOfferDollars(e.target.value)}
            className="min-h-8 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2 text-base text-ink"
          />
          <button type="submit" disabled={sending || !offerDollars.trim()} className="min-h-8 shrink-0 rounded-lg bg-accent px-2.5 text-xs font-semibold text-on-accent disabled:opacity-50">
            Send
          </button>
          <button type="button" onClick={() => setOfferOpen(false)} className="min-h-8 shrink-0 rounded-lg px-2 text-xs text-muted">
            ×
          </button>
        </form>
      )}
      <form onSubmit={sendMessage} className="flex items-center gap-2">
        <input
          className="min-h-10 flex-1 rounded-xl border border-line bg-chip px-3 py-1.5 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
          aria-label="Trade message"
          placeholder={`Message ${other}…`}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="min-h-10 shrink-0 rounded-xl bg-accent px-4 text-[14px] font-semibold text-on-accent disabled:opacity-50"
        >
          {sending ? '…' : 'Send'}
        </button>
      </form>
    </div>
  ) : undefined;

  return (
    <BottomSheet title={trade.listingTitle ?? 'Trade chat'} subtitle={subtitle} size="tall" headerLeft={backBtn} headerRight={moreBtn} footer={composer} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {/* ··· secondary options menu (Cancel with confirmation; no-show is in the after-meeting question) */}
        {live && showMore && (
          <div className="sticky top-0 z-10 space-y-2 rounded-xl border border-line bg-panel-solid p-2.5 text-[13px] shadow-lg" role="region" aria-label="Trade options">
            {!confirmCancel ? (
              <div className="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmCancel(true)}
                  className={`${btn} border border-accent/45 bg-panel text-accent`}
                >
                  End chat
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[12.5px]">
                  <b>End this chat?</b> {other} is told.
                  {trade.listingState === 'reserved_me' ? ' The reservation ends and the listing opens again.' : ''}
                  {trade.appointment?.ok ? ' The appointment is cancelled and any pickup address removed.' : ''}
                </p>
                <div className="flex justify-end gap-1.5">
                  <button type="button" onClick={() => setConfirmCancel(false)} className={`${btn} border border-line bg-panel text-ink`}>
                    Keep chatting
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => endChat(client, trade.id), () => showToast(`Chat ended — ${other} is told`))}
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Yes, end it
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quiet 1-line privacy & safety reminder at the top of the conversation */}
        <p className="rounded-xl bg-chip/60 px-3 py-1.5 text-center text-[11px] text-muted">
          🔒 Pay only once you have the item · Share an address only in the one-time pickup box · Messages clear 30 days after the chat ends.
        </p>

        {/* Chat messages timeline */}
        <section aria-label="Trade messages" className="space-y-2">
          {messages === null && <p className="text-center text-xs text-muted">Loading messages…</p>}
          {messages?.length === 0 && <p className="text-center text-xs text-muted">Say hello to start your trade.</p>}
          {messages?.map((m) => (
            <div key={m.id} className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-[14px] ${
                  m.mine ? 'bg-accent text-on-accent' : 'border border-line bg-chip text-ink'
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <p className={`mt-0.5 text-[10.5px] ${m.mine ? 'text-on-accent/80' : 'text-muted'}`}>
                  {m.mine ? 'You' : (m.senderName ?? 'Neighbour')} · {dayText(m.daysAgo, m.day)}
                </p>
              </div>
              {m.warnings.map((w) => (
                <p key={w} className="mt-1 max-w-[90%] rounded-lg border border-accent bg-panel px-2.5 py-1.5 text-[12px]" role="alert">
                  <b>Careful:</b> {WARNING_TEXT[w]}
                </p>
              ))}
            </div>
          ))}
        </section>

        {/* The step area — right under the last message, where the eyes are. */}
        <section aria-label="Next step">
          <TradeSteps
            client={client}
            trade={trade}
            spots={spots}
            today={today}
            busy={busy}
            run={runAction}
            onAddressShared={onAddressShared}
          />
        </section>

        <div ref={bottomRef} />
      </div>
    </BottomSheet>
  );
}
