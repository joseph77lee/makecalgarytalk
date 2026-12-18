import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast, useServerTime } from '../common';
import {
  cancelTrade,
  confirmTrade,
  fetchListing,
  fetchTradeMessages,
  markDone,
  reportNoShow,
  reviewTrade,
  sendTradeMessage,
  setTradePickup,
  WARNING_TEXT,
  type PickupKind,
  type Spot,
  type Trade,
  type TradeMessage,
} from './market';

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}

function hasPickup(t: Trade): boolean {
  return t.pickupKind === 'porch' ? Boolean(t.pickupNote || t.meetLocal) : Boolean(t.spot);
}

function stepBadge(t: Trade): { label: string; tone: 'neutral' | 'active' | 'done' } {
  if (t.status === 'proposed') return { label: '1/4 · Chatting', tone: 'neutral' };
  if (t.status === 'confirmed') {
    if (!hasPickup(t)) return { label: '2/4 · Set pickup', tone: 'active' };
    return { label: t.iDone ? '3/4 · Waiting' : '3/4 · Pickup set', tone: 'done' };
  }
  if (t.status === 'completed') {
    return t.iReviewed ? { label: 'Completed ✓', tone: 'done' } : { label: '4/4 · Leave review', tone: 'active' };
  }
  return { label: t.status === 'no_show' ? 'No-show' : 'Cancelled', tone: 'neutral' };
}

/**
 * Clean chat-first 1:1 trade sheet (requirement.md v2.9 §13.3):
 * - Single compact status bar at top (Role, Step, Pickup summary, & secondary actions)
 * - Wide chat area in the middle + sticky bottom composer
 * - Pickup changes post a privacy-safe summary into the chat (never copying porch addresses into messages)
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
  const [editingPickup, setEditingPickup] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [pickupKind, setPickupKind] = useState<PickupKind>(trade.pickupKind);
  const [spotId, setSpotId] = useState(trade.spot?.id ?? '');
  const [day, setDay] = useState(() => today);
  const [time, setTime] = useState('12:00');
  const [pickupNote, setPickupNote] = useState(trade.pickupNote ?? '');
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

  const runAction = async (work: () => Promise<Trade>, done?: (t: Trade) => void) => {
    setBusy(true);
    try {
      const updated = await work();
      onChange(updated);
      setShowMore(false);
      done?.(updated);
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

  const savePickup = async (e: FormEvent) => {
    e.preventDefault();
    const chosenDay = day || today;
    const meetLocal = chosenDay ? `${chosenDay}T${time || '12:00'}` : null;
    await runAction(
      () =>
        setTradePickup(client, {
          tradeId: trade.id,
          pickupKind,
          spotId: pickupKind === 'safe_spot' ? spotId || null : null,
          meetLocal,
          pickupNote: pickupKind === 'porch' && trade.role === 'owner' ? pickupNote : null,
        }),
      async (updated) => {
        setEditingPickup(false);
        showToast('Pickup details shared with neighbour');
        // Post a privacy-safe summary into the chat timeline so the other side gets notified immediately
        // (never copying the porch address into 30-day messages — that stays only in 24h pickup_note).
        const summary =
          updated.pickupKind === 'porch'
            ? `📍 Porch pickup set${updated.meetLocal ? ` · ${updated.meetLocal}` : ''} (see one-time note above)`
            : `📍 Pickup set: ${updated.spot?.name ?? 'Public safe spot'}${updated.meetLocal ? ` · ${updated.meetLocal}` : ''}`;
        try {
          const notice = await sendTradeMessage(client, { actionId: newActionId(), tradeId: updated.id, body: summary });
          setMessages((prev) => [...(prev ?? []), notice]);
          onChange({ ...updated, messageCount: updated.messageCount + 1, lastMessage: notice.body, unread: false });
        } catch {
          // Non-fatal: pickup details are already saved on the trade.
        }
      },
    );
  };

  const live = trade.status === 'proposed' || trade.status === 'confirmed';
  const pickupSet = hasPickup(trade);
  const badge = stepBadge(trade);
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

  const composer = live ? (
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
  ) : undefined;

  return (
    <BottomSheet title={trade.listingTitle ?? 'Trade chat'} size="tall" headerLeft={backBtn} footer={composer} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {/* Single compact status bar: Role, Step, Pickup summary, & next action */}
        <section className="space-y-2 rounded-xl border border-line bg-chip/70 px-3 py-2" aria-label="Trade status">
          {/* Row 1: Counterpart role + step badge */}
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-[13px]">
              <span className="text-muted">{roleLabel}: </span>
              <b>{other}</b>
              {trade.withTrust.verified && <span className="ml-1 text-emerald-700 dark:text-emerald-300" title="Verified resident">✓</span>}
              <span className="text-muted"> · {trade.withTrust.completed} trade{trade.withTrust.completed === 1 ? '' : 's'}</span>
            </p>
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

          {/* Row 2: Contextual action for current step */}
          {trade.status === 'proposed' && (
            <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2">
              <p className="text-[12.5px] text-muted">
                {trade.role === 'owner' ? `Ready to sell to ${other}?` : `Waiting for ${other} to confirm`}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {trade.role === 'owner' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(() => confirmTrade(client, trade.id), () => showToast('Confirmed — now set a pickup spot'))}
                    className={`${btn} bg-accent text-on-accent`}
                  >
                    Confirm trade
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => cancelTrade(client, trade.id))}
                  className={`${btn} border border-line bg-panel text-muted`}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {trade.status === 'confirmed' && (
            <div className="space-y-2 border-t border-line/70 pt-2">
              {/* Pickup summary line */}
              {!editingPickup && (
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 text-[12.5px]">
                    {pickupSet ? (
                      trade.pickupKind === 'porch' ? (
                        <div className="space-y-1">
                          <p>
                            <b>📍 Porch pickup</b>
                            {trade.meetLocal && <span className="text-muted"> · {trade.meetLocal}</span>}
                          </p>
                          {trade.pickupNote && (
                            <p className="rounded-lg border border-line bg-panel px-2 py-1 text-[12px]">
                              <span className="font-medium text-ink">{trade.pickupNote}</span>
                              <span className="block text-[10.5px] text-muted">One-time note · auto-erased 24h after trade ends</span>
                            </p>
                          )}
                        </div>
                      ) : (
                        <p>
                          <b>📍 {trade.spot?.name}</b>
                          {trade.meetLocal && <span className="text-muted"> · {trade.meetLocal}</span>}
                          {trade.spot?.address && <span className="block text-[11.5px] text-muted">{trade.spot.address}</span>}
                        </p>
                      )
                    ) : (
                      <p className="text-muted">No pickup spot set yet.</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPickup(true)}
                    className={`${btn} shrink-0 ${pickupSet ? 'border border-line bg-panel text-ink' : 'bg-accent text-on-accent'}`}
                  >
                    {pickupSet ? 'Change' : 'Set pickup'}
                  </button>
                </div>
              )}

              {/* Collapsible pickup editor */}
              {editingPickup && (
                <form onSubmit={savePickup} className="space-y-2 rounded-xl border border-line bg-panel p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">Choose pickup</span>
                    <button type="button" onClick={() => setEditingPickup(false)} className="text-xs text-muted underline">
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
                          <input type="radio" name="chat-spot" value={s.id} checked={spotId === s.id} onChange={() => setSpotId(s.id)} />
                          <span>
                            <b>{s.name}</b> <span className="text-muted">· {s.address}</span>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  )}

                  {pickupKind === 'porch' && (
                    <div className="space-y-1.5">
                      <p className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11.5px] text-emerald-900 dark:text-emerald-200">
                        <b>Privacy:</b> Home addresses are never saved to profiles. This note is auto-erased 24h after the trade ends.
                      </p>
                      {trade.role === 'owner' ? (
                        <textarea
                          rows={2}
                          maxLength={300}
                          aria-label="One-time pickup details"
                          placeholder="e.g. Pickup address & porch instructions (visible only to this buyer)"
                          value={pickupNote}
                          onChange={(e) => setPickupNote(e.target.value)}
                          className="w-full rounded-lg border border-line bg-chip px-2.5 py-1.5 text-base text-ink placeholder:text-muted"
                        />
                      ) : (
                        <p className="text-[12px] text-muted">Only the seller can enter one-time porch pickup details.</p>
                      )}
                    </div>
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
                    Save &amp; notify {other}
                  </button>
                </form>
              )}

              {/* Subtle post-handoff row: only calm secondary actions, with No-show & Cancel tucked under ··· */}
              {!editingPickup && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[12px]">
                  {trade.iDone ? (
                    <span className="text-emerald-800 dark:text-emerald-200">✓ You marked done · Waiting for {other}</span>
                  ) : (
                    <span className="text-muted">After you meet in person:</span>
                  )}
                  <div className="flex items-center gap-1.5">
                    {!trade.iDone && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction(() => markDone(client, trade.id), () => showToast('Marked done!'))}
                        className={`${btn} border border-emerald-600/40 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200`}
                      >
                        ✓ Mark done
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
              )}

              {showMore && !editingPickup && (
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

          {trade.status === 'completed' && !trade.iReviewed && (
            <div className="space-y-1.5 border-t border-line/70 pt-2">
              <p className="text-[12.5px] font-semibold">Both met ✓ — leave a review (+10 Materials)</p>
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
                      (r) => r.earned && showToast(`+${r.earned} Materials for a completed trade`, 'reward'),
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
