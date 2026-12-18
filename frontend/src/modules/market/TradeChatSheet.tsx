import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
  REPLY_BUCKET_LABEL,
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

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}

function stageBadge(t: Trade): { label: string; tone: 'neutral' | 'active' | 'done' } {
  switch (t.stage) {
    case 'chatting':
      return { label: '1/5 · Chatting', tone: 'neutral' };
    case 'deal_requested':
      return { label: '2/5 · Confirm deal', tone: 'active' };
    case 'deal_accepted':
      return { label: '3/5 · Pick meeting', tone: 'active' };
    case 'pickup_proposed':
      return { label: '3/5 · Confirm meeting', tone: 'active' };
    case 'pickup_confirmed':
      if (t.pickupKind === 'porch' && !t.pickupNote) return { label: '4/5 · Share address', tone: 'active' };
      return { label: t.meetPassed ? '4/5 · Confirm done' : '4/5 · Meeting set', tone: 'done' };
    case 'completed':
      return t.iReviewed ? { label: 'Completed ✓', tone: 'done' } : { label: '5/5 · Leave review', tone: 'active' };
    case 'no_show':
      return { label: 'No-show', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' };
  }
}

/**
 * Two-sided marketplace trade chat (requirement.md v2.10 §13.3):
 * 1. Chat freely
 * 2. Seller sends deal confirmation -> Buyer accepts
 * 3. Seller proposes meeting place (safe spot OR porch, no address yet) + time -> Buyer confirms or requests another
 * 4. Only after BOTH confirm the meeting may the seller share a one-time porch address (never saved to profile, 24h auto-erase)
 * 5. After meeting time -> completion banner (or 48h auto-complete) -> mutual review (+10 Materials)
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
  const [proposingPickup, setProposingPickup] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [pickupKind, setPickupKind] = useState<PickupKind>(trade.pickupKind);
  const [spotId, setSpotId] = useState(trade.spot?.id ?? '');
  const [day, setDay] = useState(() => today);
  const [time, setTime] = useState('14:00');
  const [pickupNote, setPickupNote] = useState(trade.pickupNote ?? '');
  const [revealMode, setRevealMode] = useState<RevealMode>(trade.pickupRevealMode);
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerDollars, setOfferDollars] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const actionId = useRef(newActionId());
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(() => {
    fetchTradeMessages(client, trade.id)
      .then((m) => {
        setMessages(m);
        if (trade.unread) onChange({ ...trade, unread: false });
      })
      .catch((e) => {
        setMessages([]);
        showToast(errorMessage(e), 'error');
      });
  }, [client, trade, onChange]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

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
  }, [messages?.length]);

  const postNotice = async (updated: Trade, body: string) => {
    try {
      const notice = await sendTradeMessage(client, { actionId: newActionId(), tradeId: updated.id, body });
      setMessages((prev) => [...(prev ?? []), notice]);
      onChange({ ...updated, messageCount: updated.messageCount + 1, lastMessage: notice.body, unread: false });
    } catch {
      // Non-fatal: trade state is already updated on the server.
    }
  };

  const runAction = async (work: () => Promise<Trade>, done?: (t: Trade) => void | Promise<void>) => {
    setBusy(true);
    try {
      const updated = await work();
      onChange(updated);
      setShowMore(false);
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
      async (updated) => {
        setProposingPickup(false);
        showToast('Meeting proposal sent');
        const where = updated.pickupKind === 'porch' ? 'Front-door / Porch pickup (address shared after you confirm)' : (updated.spot?.name ?? 'Public safe spot');
        await postNotice(updated, `📍 Proposed meeting: ${where}${updated.meetLocal ? ` · ${updated.meetLocal}` : ''}`);
      },
    );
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
        // Privacy: never copy the raw address into 30-day messages; only post a notice pointing to the 24h pickup box.
        await postNotice(
          updated,
          revealMode === '1h_before'
            ? '🔒 Porch pickup address set — auto-unlocks 1 hour before pickup (never saved to profiles · auto-erased 24h after trade ends)'
            : '🏠 One-time pickup address shared above (never saved to profiles · auto-erased 24h after trade ends)',
        );
      },
    );
  };

  const live = trade.status === 'proposed' || trade.status === 'confirmed';
  const badge = stageBadge(trade);
  const other = trade.withName ?? 'neighbour';
  const roleLabel = trade.role === 'owner' ? 'Buyer' : 'Seller';
  const btn = 'min-h-8 rounded-lg px-2.5 text-[12.5px] font-semibold disabled:opacity-50';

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

  const quickReplies =
    trade.stage === 'chatting' || trade.stage === 'deal_requested'
      ? trade.role === 'owner'
        ? [
            { label: 'Yes, available!', body: 'Yes, still available!' },
            { label: 'Firm on price', body: 'Price is firm, thanks!' },
            { label: 'No longer available', body: 'Sorry, this is no longer available.' },
          ]
        : [
            { label: "Sounds good, let's deal!", body: "Sounds good — I'd like to buy it!" },
            { label: 'Can pick up today', body: 'I can pick up today if that works!' },
          ]
      : [];

  const composer = live ? (
    <div className="space-y-1.5">
      {quickReplies.length > 0 && !trade.listingPendingOther && (
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Quick replies">
          {quickReplies.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={sending}
              onClick={() => void sendQuick(q.body)}
              className="min-h-8 shrink-0 rounded-full border border-line bg-chip px-2.5 text-[12px] font-semibold text-ink hover:border-accent/40 disabled:opacity-50"
            >
              {q.label}
            </button>
          ))}
          <button
            type="button"
            disabled={sending}
            onClick={() => setOfferOpen((v) => !v)}
            className="min-h-8 shrink-0 rounded-full border border-line bg-chip px-2.5 text-[12px] font-semibold text-ink hover:border-accent/40 disabled:opacity-50"
          >
            💵 {trade.role === 'owner' ? 'Counter ($)' : 'Offer ($)'}
          </button>
        </div>
      )}
      {offerOpen && (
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
      {trade.stage !== 'pickup_confirmed' && (
        <p className="text-[11px] text-muted">
          Share any home address only in the one-time box after both sides confirm.
        </p>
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
    <BottomSheet title={trade.listingTitle ?? 'Trade chat'} size="tall" headerLeft={backBtn} footer={composer} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {/* Single compact status bar matching the exact 5-step two-sided workflow */}
        <section className="space-y-2 rounded-xl border border-line bg-chip/70 px-3 py-2" aria-label="Trade status">
          {/* Row 1: Role + trust + step badge */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[13px]">
                <span className="text-muted">{roleLabel}: </span>
                <b>{other}</b>
                {trade.withTrust.verified && <span className="ml-1 text-emerald-700 dark:text-emerald-300" title="Verified resident">✓</span>}
                <span className="text-muted"> · {trade.withTrust.completed} trade{trade.withTrust.completed === 1 ? '' : 's'}</span>
              </p>
              {trade.role === 'other' && trade.withReplyBucket && (
                <p className="text-[11px] text-muted">⏱ {REPLY_BUCKET_LABEL[trade.withReplyBucket]}</p>
              )}
            </div>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                badge.tone === 'done'
                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                  : badge.tone === 'active'
                    ? 'bg-accent/15 text-accent'
                    : 'bg-panel text-muted'
              }`}
            >
              {badge.label}
            </span>
          </div>

          {/* Multi-buyer Pending notice: another buyer currently holds a confirmed trade on this listing */}
          {trade.listingPendingOther && (trade.stage === 'chatting' || trade.stage === 'deal_requested') && (
            <p className="rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-[12px]">
              <b>Pending with another neighbour:</b> If their trade falls through, this listing reopens automatically and you can continue here.
            </p>
          )}

          {/* Step 1: Chatting */}
          {trade.stage === 'chatting' && !trade.listingPendingOther && (
            <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2">
              <p className="text-[12.5px] text-muted">
                {trade.role === 'owner' ? `Ready to confirm the deal with ${other}?` : `Chat with ${other} to agree on the item.`}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {trade.role === 'owner' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => requestDeal(client, trade.id),
                        (u) => postNotice(u, `🤝 Deal confirmation sent — waiting for ${other} to accept`),
                      )
                    }
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Send deal confirm
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-line bg-panel text-muted`}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Seller requested deal confirmation -> Buyer accepts */}
          {trade.stage === 'deal_requested' && !trade.listingPendingOther && (
            <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2">
              <p className="text-[12.5px]">
                {trade.role === 'other'
                  ? `${other} asked to confirm this deal. Ready to buy?`
                  : `Deal confirmation sent — waiting for ${other} to accept.`}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {trade.role === 'other' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => acceptDeal(client, trade.id),
                        (u) => postNotice(u, '✓ Deal accepted! Waiting for seller to propose a meeting place & time.'),
                      )
                    }
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Accept deal
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-line bg-panel text-muted`}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Step 3a: Both agreed to deal -> Seller proposes meeting place & time (no address yet!) */}
          {trade.stage === 'deal_accepted' && (
            <div className="space-y-2 border-t border-line/70 pt-2">
              {!proposingPickup ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12.5px]">
                    {trade.role === 'owner'
                      ? 'Both confirmed the deal ✓ — propose where & when to meet.'
                      : `Deal confirmed ✓ — waiting for ${other} to propose a meeting place & time.`}
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {trade.role === 'owner' && (
                      <button type="button" onClick={() => setProposingPickup(true)} className={`${btn} bg-accent text-on-accent`}>
                        Propose meeting
                      </button>
                    )}
                    <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-line bg-panel text-muted`}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={submitPickupProposal} className="space-y-2 rounded-xl border border-line bg-panel p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">Propose meeting place &amp; time</span>
                    <button type="button" onClick={() => setProposingPickup(false)} className="text-xs text-muted underline">
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Pickup option">
                    <button
                      type="button"
                      aria-pressed={pickupKind === 'safe_spot'}
                      onClick={() => setPickupKind('safe_spot')}
                      className={`min-h-9 rounded-lg px-2 text-xs font-semibold ${pickupKind === 'safe_spot' ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`}
                    >
                      Public safe spot
                    </button>
                    <button
                      type="button"
                      aria-pressed={pickupKind === 'porch'}
                      onClick={() => setPickupKind('porch')}
                      className={`min-h-9 rounded-lg px-2 text-xs font-semibold ${pickupKind === 'porch' ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`}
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
                      <b>Privacy first:</b> No address is sent yet. Once {other} confirms this pickup time, you can share a one-time address (auto-erased 24h after trade ends).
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
                        className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-chip px-2 text-xs text-ink"
                      />
                    </label>
                    <label className="w-28 shrink-0">
                      <span className="text-[11.5px] text-muted">Time</span>
                      <input
                        type="time"
                        step={900}
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                        className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-chip px-2 text-xs text-ink"
                      />
                    </label>
                  </div>
                  <button type="submit" disabled={busy} className="min-h-9 w-full rounded-lg bg-accent font-semibold text-on-accent disabled:opacity-50">
                    Send meeting proposal
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Step 3b: Seller proposed meeting -> Buyer confirms or requests another place/time */}
          {trade.stage === 'pickup_proposed' && (
            <div className="space-y-2 border-t border-line/70 pt-2">
              <div className="text-[12.5px]">
                <p>
                  <b>📍 Proposed: </b>
                  {trade.pickupKind === 'porch' ? 'Front-door / Porch pickup' : (trade.spot?.name ?? 'Public safe spot')}
                  {trade.meetLocal && <span className="text-muted"> · {trade.meetLocal}</span>}
                </p>
                {trade.spot?.address && <p className="text-[11.5px] text-muted">{trade.spot.address}</p>}
              </div>
              {trade.role === 'other' ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => confirmPickup(client, trade.id),
                        (u) => postNotice(u, '✓ Meeting confirmed!'),
                      )
                    }
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Confirm meeting
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => rejectPickup(client, trade.id),
                        (u) => postNotice(u, '↩ Requested a different meeting place or time'),
                      )
                    }
                    className={`${btn} border border-line bg-panel text-ink`}
                  >
                    Ask for another place/time
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
                  <span>Waiting for {other} to confirm this meeting…</span>
                  <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-line bg-panel text-muted`}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 4: Both confirmed meeting -> optional one-time porch address + post-meeting completion banner */}
          {trade.stage === 'pickup_confirmed' && (
            <div className="space-y-2 border-t border-line/70 pt-2">
              <div className="text-[12.5px]">
                <p>
                  <b>📍 {trade.pickupKind === 'porch' ? 'Porch pickup confirmed' : (trade.spot?.name ?? 'Meeting confirmed')}</b>
                  {trade.meetLocal && <span className="text-muted"> · {trade.meetLocal}</span>}
                </p>
                {trade.spot?.address && <p className="text-[11.5px] text-muted">{trade.spot.address}</p>}
              </div>

              {/* One-time porch pickup address (ONLY unlocked after mutual meeting confirm!) */}
              {trade.pickupKind === 'porch' && (
                trade.pickupNoteLocked ? (
                  <div className="rounded-lg border border-emerald-500/35 bg-panel px-2.5 py-2 text-[12.5px]">
                    <p className="font-semibold text-ink">🔒 Pickup address saved — unlocks 1 hour before pickup</p>
                    {trade.pickupUnlockLocal && (
                      <p className="text-[11.5px] text-muted">Available at {trade.pickupUnlockLocal} (Calgary time).</p>
                    )}
                    <p className="mt-1 text-[10.5px] text-muted">
                      Never saved to profiles · auto-erased 24h after trade ends.
                    </p>
                  </div>
                ) : trade.pickupNote && !editingAddress ? (
                  <div className="rounded-lg border border-emerald-500/35 bg-panel px-2.5 py-2 text-[12.5px]">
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
                  <p className="rounded-lg bg-panel px-2.5 py-1.5 text-[12px] text-muted">
                    Meeting confirmed ✓ — waiting for {other} to share the one-time porch pickup address.
                  </p>
                )
              )}

              {/* Completion banner (prominent after meeting time, calm secondary before) */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[12px]">
                {trade.iDone ? (
                  <span className="text-emerald-800 dark:text-emerald-200">✓ You marked done · Waiting for {other}</span>
                ) : (
                  <span className={trade.meetPassed ? 'font-semibold text-ink' : 'text-muted'}>
                    {trade.meetPassed ? 'Did the trade happen?' : 'After you meet:'}
                  </span>
                )}
                <div className="flex items-center gap-1.5">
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
                  <button
                    type="button"
                    aria-expanded={showMore}
                    aria-label="More trade options"
                    onClick={() => setShowMore((v) => !v)}
                    className={`${btn} border border-line bg-panel text-muted`}
                  >
                    ···
                  </button>
                </div>
              </div>
              {trade.meetPassed && !trade.iDone && (
                <p className="text-[11px] text-muted">
                  Auto-completes 48 hours after the meeting time if no issue is reported.
                </p>
              )}

              {showMore && (
                <div className="flex flex-wrap justify-end gap-1.5 pt-0.5">
                  {!trade.theyDone && trade.meetLocal && (
                    <button type="button" disabled={busy} onClick={() => void runAction(() => reportNoShow(client, trade.id))} className={`${btn} border border-line bg-panel text-ink`}>
                      Report no-show
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-accent/40 bg-panel text-accent`}>
                    Cancel trade
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 5: Completed -> Mutual review (+10 Materials) */}
          {trade.status === 'completed' && !trade.iReviewed && (
            <div className="space-y-1.5 border-t border-line/70 pt-2">
              <p className="text-[12.5px] font-semibold">Trade completed ✓ — leave a review (+10 Materials when both review)</p>
              <input
                value={reviewNote}
                maxLength={200}
                placeholder="Optional note (e.g. Friendly and on time)"
                onChange={(e) => setReviewNote(e.target.value)}
                className="min-h-9 w-full rounded-lg border border-line bg-panel px-2.5 text-sm"
              />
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
                <button type="button" disabled={busy} onClick={() => void runAction(() => reviewTrade(client, trade.id, false, reviewNote))} className={`${btn} border border-line bg-panel`}>
                  Not good
                </button>
              </div>
            </div>
          )}

          {trade.status === 'completed' && trade.iReviewed && (
            <p className="border-t border-line/70 pt-2 text-[12px] text-muted">
              {trade.theyReviewed ? 'Both reviewed. Thanks for trading safely!' : `Reviewed ✓ · Waiting for ${other} to review.`}
            </p>
          )}
        </section>

        {/* Wide messages thread */}
        <section aria-label="Trade messages" className="space-y-2">
          {messages === null && <p className="text-xs text-muted">Loading messages…</p>}
          {messages?.length === 0 && <p className="text-xs text-muted">No messages yet. Say hello to agree on details.</p>}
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
          <div ref={bottomRef} />
        </section>

        <p className="text-center text-[11px] text-muted">
          Check the item before paying and never pay in advance. Messages auto-delete 30 days after a trade ends (unless disputed).
        </p>
      </div>
    </BottomSheet>
  );
}
