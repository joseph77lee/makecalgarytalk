import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast, useServerTime } from '../common';
import {
  acceptDeal,
  cancelTrade,
  confirmPickup,
  fetchListing,
  fetchTradeMessages,
  markDone,
  proposePickup,
  rejectPickup,
  reportNoShow,
  requestDeal,
  reviewTrade,
  sendTradeMessage,
  sharePickupAddress,
  WARNING_TEXT,
  type PickupKind,
  type RevealMode,
  type Spot,
  type Trade,
  type TradeMessage,
} from './market';
import { useMarket } from './store';

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}

function stageLabel(t: Trade): string {
  switch (t.stage) {
    case 'chatting':
      return 'Chatting';
    case 'deal_requested':
      return 'Confirm deal';
    case 'deal_accepted':
      return 'Confirmed';
    case 'pickup_proposed':
      return 'Pickup proposed';
    case 'pickup_confirmed':
      return 'Pickup set';
    case 'completed':
      return 'Completed';
    case 'no_show':
      return 'No-show';
    case 'cancelled':
      return 'Cancelled';
  }
}

/**
 * Single-window messenger-style trade chat (requirement.md v2.11 §13.3):
 * - Header carries title + quiet counterpart/status subtitle + ··· menu (Cancel with confirm, Report no-show)
 * - Middle is ONE chat timeline; the active step card always sits at the bottom right where your eyes are
 * - Bottom composer shows quick-reply/offer chips only while chatting, then stays a single clean input bar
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
  const [editingAddress, setEditingAddress] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pickupKind, setPickupKind] = useState<PickupKind>(trade.pickupKind);
  const [spotId, setSpotId] = useState(trade.spot?.id ?? '');
  const [day, setDay] = useState(() => today);
  const [time, setTime] = useState('14:00');
  const [pickupNote, setPickupNote] = useState(trade.pickupNote ?? '');
  const [revealMode, setRevealMode] = useState<RevealMode>(trade.pickupNote ? trade.pickupRevealMode : '1h_before');
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerDollars, setOfferDollars] = useState('');
  const [reviewNote, setReviewNote] = useState('');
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
      .then((d) => {
        setSpots(d.spots);
        setSpotId((prev) => prev || d.spots[0]?.id || '');
      })
      .catch(() => setSpots([]));
  }, [client, trade.listingId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages?.length, trade.stage, trade.pickupNote, trade.pickupNoteLocked]);

  const runAction = async (work: () => Promise<Trade>, done?: (t: Trade) => void | Promise<void>) => {
    setBusy(true);
    try {
      const updated = await work();
      onChange(updated);
      setShowMore(false);
      setConfirmCancel(false);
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
    const label = trade.role === 'owner' ? `💵 Counter offer: $${clean}` : `💵 Offer: $${clean} — does this work?`;
    setOfferDollars('');
    setOfferOpen(false);
    await sendQuick(label);
  };

  const submitPickupProposal = async (e: FormEvent) => {
    e.preventDefault();
    const chosenDay = day || today;
    if (!chosenDay) {
      showToast('Choose a day for pickup', 'error');
      return;
    }
    const meetLocal = `${chosenDay}T${time || '14:00'}`;
    await runAction(
      () =>
        proposePickup(client, {
          tradeId: trade.id,
          pickupKind,
          spotId: pickupKind === 'safe_spot' ? spotId || null : null,
          meetLocal,
        }),
      () => showToast('Pickup proposal sent'),
    );
  };

  const submitAddress = async (e: FormEvent) => {
    e.preventDefault();
    if (!pickupNote.trim()) return;
    await runAction(
      () => sharePickupAddress(client, trade.id, pickupNote, revealMode),
      async (updated) => {
        setEditingAddress(false);
        showToast(
          revealMode === '1h_before'
            ? 'Address saved — unlocks for buyer 1 hour before pickup'
            : 'One-time pickup address shared (auto-erased 24h after trade ends)',
        );
        // Trigger unread alert for buyer without ever copying the raw address into 30-day messages.
        try {
          const msg = await sendTradeMessage(client, {
            actionId: newActionId(),
            tradeId: updated.id,
            body: revealMode === '1h_before' ? '🔒 Porch pickup address saved (unlocks 1h before pickup).' : '🏠 One-time porch pickup address shared.',
          });
          setMessages((prev) => [...(prev ?? []), msg]);
          onChange({ ...updated, messageCount: updated.messageCount + 1, lastMessage: msg.body, unread: false });
        } catch {
          // Non-fatal: pickup address is already saved.
        }
      },
    );
  };

  const live = trade.status === 'proposed' || trade.status === 'confirmed';
  const other = trade.withName ?? 'neighbour';
  const roleLabel = trade.role === 'owner' ? 'Buyer' : 'Seller';
  const subtitle = `${other}${trade.withTrust.verified ? ' ✓' : ''} (${roleLabel}) · ${stageLabel(trade)}`;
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

  // Quick-reply chips only during open chatting — once deal confirmation begins, the inline action card drives the flow.
  const showChips = trade.stage === 'chatting' && !trade.listingPendingOther;
  const quickReplies =
    trade.role === 'owner'
      ? [
          { label: 'Accept offer', body: 'Sounds good — I accept your offer!' },
          { label: 'Price is firm', body: 'Price is firm, thanks!' },
          { label: 'Sold / unavailable', body: 'Sorry, this is sold or no longer available.' },
        ]
      : [
          { label: 'Sounds good!', body: "Sounds good — let's do it!" },
          { label: 'Can pick up today', body: 'I can pick up today if that works!' },
        ];

  const composer = live ? (
    <div className="space-y-1.5">
      {showChips && (
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Quick replies">
          {trade.role === 'other' && (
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
              {trade.role === 'owner' && idx === 0 && (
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
        {/* ··· secondary options menu (Cancel with confirmation, Report no-show) */}
        {live && showMore && (
          <div className="sticky top-0 z-10 space-y-2 rounded-xl border border-line bg-panel-solid p-2.5 text-[13px] shadow-lg" role="region" aria-label="Trade options">
            {!confirmCancel ? (
              <div className="flex flex-wrap justify-end gap-1.5">
                {trade.stage === 'pickup_confirmed' && !trade.theyDone && trade.meetLocal && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => reportNoShow(client, trade.id), () => showToast('No-show reported'))}
                    className={`${btn} border border-line bg-panel text-ink`}
                  >
                    Report no-show
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmCancel(true)}
                  className={`${btn} border border-accent/45 bg-panel text-accent`}
                >
                  Cancel trade
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[12.5px]">
                  <b>Cancel this trade?</b> The listing will reopen for other neighbours and any shared pickup address will be removed.
                </p>
                <div className="flex justify-end gap-1.5">
                  <button type="button" onClick={() => setConfirmCancel(false)} className={`${btn} border border-line bg-panel text-ink`}>
                    Keep trade
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => cancelTrade(client, trade.id), () => showToast('Trade cancelled — listing reopened'))}
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Yes, cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quiet 1-line privacy & safety reminder at the top of the conversation */}
        <p className="rounded-xl bg-chip/60 px-3 py-1.5 text-center text-[11px] text-muted">
          🔒 Inspect before paying · Never pay in advance · Share addresses only in the one-time pickup box after confirming · Messages clear 30d after close.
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

        {/* ★ Active Step Action Card — always right at the bottom of the chat where your eyes are! */}
        <section aria-label="Next step">
          {trade.listingPendingOther && (trade.stage === 'chatting' || trade.stage === 'deal_requested') && (
            <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 px-3 py-2.5 text-[12.5px]">
              <b>Pending with another neighbour</b> — if their trade falls through, this listing reopens automatically and you can continue here.
            </div>
          )}

          {/* Step 1 (Seller): Ready to confirm deal */}
          {trade.stage === 'chatting' && !trade.listingPendingOther && trade.role === 'owner' && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-chip/80 px-3 py-2.5">
              <p className="text-[13px] text-muted">Ready to sell to <b className="text-ink">{other}</b>?</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(() => requestDeal(client, trade.id), () => showToast(`Deal confirmation sent to ${other}`))}
                className={`${btn} shrink-0 bg-accent text-on-accent`}
              >
                Confirm deal
              </button>
            </div>
          )}

          {/* Step 2: Deal requested -> Buyer accepts */}
          {trade.stage === 'deal_requested' && !trade.listingPendingOther && (
            <div className="rounded-2xl border border-accent/40 bg-chip/90 px-3 py-2.5">
              {trade.role === 'other' ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px]">
                    <b>🤝 {other}</b> wants to confirm this deal.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => acceptDeal(client, trade.id), () => showToast('Deal confirmed!'))}
                    className={`${btn} shrink-0 bg-accent text-on-accent`}
                  >
                    Accept deal
                  </button>
                </div>
              ) : (
                <p className="text-center text-[12.5px] text-muted">🤝 Deal confirmation sent — waiting for {other} to accept.</p>
              )}
            </div>
          )}

          {/* Step 3a: Deal accepted -> Seller proposes meeting place & time right here in chat */}
          {trade.stage === 'deal_accepted' && (
            trade.role === 'owner' ? (
              <form onSubmit={submitPickupProposal} className="space-y-2.5 rounded-2xl border border-line bg-chip/90 p-3">
                <p className="text-[13.5px] font-bold">📍 Deal confirmed ✓ — where &amp; when to meet?</p>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Pickup option">
                  <button
                    type="button"
                    aria-pressed={pickupKind === 'safe_spot'}
                    onClick={() => setPickupKind('safe_spot')}
                    className={`min-h-9 rounded-xl px-2 text-xs font-semibold ${pickupKind === 'safe_spot' ? 'bg-accent text-on-accent' : 'bg-panel text-ink'}`}
                  >
                    Public safe spot
                  </button>
                  <button
                    type="button"
                    aria-pressed={pickupKind === 'porch'}
                    onClick={() => setPickupKind('porch')}
                    className={`min-h-9 rounded-xl px-2 text-xs font-semibold ${pickupKind === 'porch' ? 'bg-accent text-on-accent' : 'bg-panel text-ink'}`}
                  >
                    Front-door / Porch
                  </button>
                </div>
                {pickupKind === 'safe_spot' && spots.length > 0 && (
                  <fieldset className="space-y-1">
                    <legend className="text-[11.5px] text-muted">Public police district lobbies (safest option)</legend>
                    {spots.map((s) => (
                      <label key={s.id} className="flex gap-2 rounded-lg px-1 py-0.5 text-[12.5px]">
                        <input type="radio" name="propose-spot" value={s.id} checked={spotId === s.id} onChange={() => setSpotId(s.id)} />
                        <span>
                          <b>{s.name}</b> <span className="text-muted">· {s.address}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {pickupKind === 'porch' && (
                  <p className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11.5px] text-emerald-900 dark:text-emerald-200">
                    <b>Privacy first:</b> No address is sent yet. Once {other} confirms this pickup time, you can share a one-time address (defaults to unlocking 1h before pickup).
                  </p>
                )}
                <div className="flex gap-2">
                  <label className="min-w-0 flex-1">
                    <span className="text-[11.5px] text-muted">Day (Calgary)</span>
                    <input
                      type="date"
                      min={today}
                      value={day || today}
                      onChange={(e) => setDay(e.target.value)}
                      className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-panel px-2 text-xs text-ink"
                    />
                  </label>
                  <label className="w-28 shrink-0">
                    <span className="text-[11.5px] text-muted">Time</span>
                    <input
                      type="time"
                      step={900}
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-panel px-2 text-xs text-ink"
                    />
                  </label>
                </div>
                <button type="submit" disabled={busy} className="min-h-10 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50">
                  Send pickup proposal
                </button>
              </form>
            ) : (
              <p className="rounded-2xl border border-line bg-chip/70 px-3 py-2.5 text-center text-[12.5px] text-muted">
                ✓ Deal confirmed — waiting for {other} to suggest a pickup place &amp; time.
              </p>
            )
          )}

          {/* Step 3b: Pickup proposed -> Buyer confirms or asks for another time */}
          {trade.stage === 'pickup_proposed' && (
            <div className="space-y-2 rounded-2xl border border-accent/40 bg-chip/90 p-3">
              <div className="text-[13px]">
                <p className="font-bold">
                  📍 {trade.pickupKind === 'porch' ? 'Front-door / Porch pickup' : (trade.spot?.name ?? 'Public safe spot')}
                </p>
                {trade.meetLocal && <p className="text-muted">{trade.meetLocal} (Calgary time)</p>}
                {trade.spot?.address && <p className="text-[12px] text-muted">{trade.spot.address}</p>}
              </div>
              {trade.role === 'other' ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => confirmPickup(client, trade.id), () => showToast('Pickup confirmed!'))}
                    className={`${btn} flex-1 bg-accent text-on-accent`}
                  >
                    Confirm pickup
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => rejectPickup(client, trade.id), () => showToast('Asked for another place or time'))}
                    className={`${btn} border border-line bg-panel text-ink`}
                  >
                    Change time
                  </button>
                </div>
              ) : (
                <p className="text-[12px] text-muted">Waiting for {other} to confirm this pickup…</p>
              )}
            </div>
          )}

          {/* Step 4: Pickup confirmed -> One-time porch address (1h_before default) + Completion */}
          {trade.stage === 'pickup_confirmed' && (
            <div className="space-y-2.5 rounded-2xl border border-emerald-500/35 bg-chip/90 p-3">
              <div className="text-[13px]">
                <p className="font-bold">
                  📍 {trade.pickupKind === 'porch' ? 'Porch pickup confirmed' : (trade.spot?.name ?? 'Pickup confirmed')}
                </p>
                {trade.meetLocal && <p className="text-muted">{trade.meetLocal} (Calgary time)</p>}
                {trade.spot?.address && <p className="text-[12px] text-muted">{trade.spot.address}</p>}
              </div>

              {trade.pickupKind === 'porch' && (
                trade.pickupNoteLocked ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-panel px-3 py-2 text-[12.5px]">
                    <p className="font-semibold text-ink">🔒 Pickup address saved — unlocks 1 hour before pickup</p>
                    {trade.pickupUnlockLocal && <p className="text-[11.5px] text-muted">Available at {trade.pickupUnlockLocal} (Calgary time).</p>}
                    <p className="mt-1 text-[10.5px] text-muted">Never saved to profiles · auto-erased 24h after trade ends.</p>
                  </div>
                ) : trade.pickupNote && !editingAddress ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-panel px-3 py-2 text-[12.5px]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="whitespace-pre-wrap font-medium text-ink">{trade.pickupNote}</p>
                      {trade.role === 'owner' && (
                        <button type="button" onClick={() => setEditingAddress(true)} className="shrink-0 text-xs font-semibold text-accent underline">
                          Edit
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[10.5px] text-muted">
                      {trade.role === 'owner' && trade.pickupRevealMode === '1h_before'
                        ? 'Hidden from buyer until 1 hour before pickup · auto-erased 24h after trade ends.'
                        : 'One-time pickup address · never saved to profiles · auto-erased 24h after trade ends.'}
                    </p>
                  </div>
                ) : trade.role === 'owner' ? (
                  <form onSubmit={submitAddress} className="space-y-2 rounded-xl border border-emerald-500/35 bg-panel p-2.5">
                    <p className="text-[11.5px] text-emerald-900 dark:text-emerald-200">
                      <b>Both confirmed ✓</b> Share your one-time porch address (never saved to your profile, auto-erased 24h after trade ends).
                    </p>
                    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Address reveal timing">
                      <button
                        type="button"
                        aria-pressed={revealMode === '1h_before'}
                        onClick={() => setRevealMode('1h_before')}
                        className={`min-h-8 rounded-lg px-2 text-[11.5px] font-semibold ${revealMode === '1h_before' ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`}
                      >
                        🔒 Reveal 1h before
                      </button>
                      <button
                        type="button"
                        aria-pressed={revealMode === 'now'}
                        onClick={() => setRevealMode('now')}
                        className={`min-h-8 rounded-lg px-2 text-[11.5px] font-semibold ${revealMode === 'now' ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`}
                      >
                        Share now
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={300}
                      aria-label="One-time pickup address"
                      placeholder="e.g. 14 Mahogany Way SE — blue porch bin by front door"
                      value={pickupNote}
                      onChange={(e) => setPickupNote(e.target.value)}
                      className="w-full rounded-lg border border-line bg-chip px-2.5 py-1.5 text-base text-ink placeholder:text-muted"
                    />
                    <div className="flex gap-1.5">
                      <button type="submit" disabled={busy || !pickupNote.trim()} className={`${btn} flex-1 bg-accent text-on-accent`}>
                        {revealMode === '1h_before' ? 'Save (reveals 1h before)' : 'Share address now'}
                      </button>
                      {editingAddress && (
                        <button type="button" onClick={() => setEditingAddress(false)} className={`${btn} border border-line bg-chip text-ink`}>
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                ) : (
                  <p className="rounded-xl bg-panel px-3 py-2 text-[12px] text-muted">
                    Waiting for {other} to share the one-time porch pickup address…
                  </p>
                )
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[12.5px]">
                {trade.iDone ? (
                  <span className="text-emerald-800 dark:text-emerald-200">✓ You marked completed · Waiting for {other}</span>
                ) : (
                  <span className={trade.meetPassed ? 'font-semibold text-ink' : 'text-muted'}>
                    {trade.meetPassed ? 'Did the trade happen?' : 'After you meet:'}
                  </span>
                )}
                {!trade.iDone && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => markDone(client, trade.id), () => showToast('Marked completed!'))}
                    className={`${btn} ${
                      trade.meetPassed
                        ? 'bg-accent text-on-accent'
                        : 'border border-emerald-600/40 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                    }`}
                  >
                    ✓ Trade completed
                  </button>
                )}
              </div>
              {trade.meetPassed && !trade.iDone && (
                <p className="text-[11px] text-muted">Auto-completes 48 hours after the meeting time if no issue is reported.</p>
              )}
            </div>
          )}

          {/* Step 5: Completed -> 1-tap Good trade / Not good + optional note */}
          {trade.status === 'completed' && !trade.iReviewed && (
            <div className="space-y-2 rounded-2xl border border-line bg-chip/90 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-bold">
                  How did it go? <span className="font-normal text-muted">(+10 Materials)</span>
                </p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => reviewTrade(client, trade.id, true, reviewNote),
                        (r) => {
                          if (r.earned) showToast(`+${r.earned} Materials for a completed trade`, 'reward');
                        },
                      )
                    }
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Good trade
                  </button>
                  <button type="button" disabled={busy} onClick={() => void runAction(() => reviewTrade(client, trade.id, false, reviewNote))} className={`${btn} border border-line bg-panel text-ink`}>
                    Not good
                  </button>
                </div>
              </div>
              <input
                value={reviewNote}
                maxLength={200}
                placeholder="Optional note…"
                onChange={(e) => setReviewNote(e.target.value)}
                className="min-h-9 w-full rounded-lg border border-line bg-panel px-2.5 text-sm"
              />
            </div>
          )}

          {trade.status === 'completed' && trade.iReviewed && (
            <p className="rounded-2xl bg-chip/70 px-3 py-2 text-center text-[12.5px] text-muted">
              {trade.theyReviewed ? '✓ Both reviewed. Thanks for trading safely!' : `✓ Reviewed — waiting for ${other} to review.`}
            </p>
          )}

          {(trade.status === 'cancelled' || trade.status === 'no_show') && (
            <p className="rounded-2xl bg-chip/70 px-3 py-2 text-center text-[12.5px] text-muted">
              {trade.status === 'no_show'
                ? 'No-show reported — trade closed.'
                : 'Trade cancelled — the listing is open again and any pickup address was removed.'}
            </p>
          )}
        </section>

        <div ref={bottomRef} />
      </div>
    </BottomSheet>
  );
}
