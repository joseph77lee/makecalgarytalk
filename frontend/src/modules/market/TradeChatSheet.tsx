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
  trustLine,
  WARNING_TEXT,
  type PickupKind,
  type Spot,
  type Trade,
  type TradeMessage,
} from './market';

const STATUS_TEXT: Record<Trade['status'], string> = {
  proposed: 'Waiting for confirmation',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show reported',
};

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}

/** Compute the 1–4 progress step and plain-language "what's done / what's next" guide. */
function tradeProgress(t: Trade): { step: 1 | 2 | 3 | 4; doneText: string; nextText: string } {
  const other = t.withName ?? 'your neighbour';
  const pickupSet = t.pickupKind === 'porch' ? Boolean(t.pickupNote || t.meetLocal) : Boolean(t.spot);
  if (t.status === 'proposed') {
    return {
      step: 1,
      doneText: 'Chat started.',
      nextText:
        t.role === 'owner'
          ? 'Agree on details below, then tap “Confirm trade” when you are ready to arrange pickup.'
          : `Waiting for ${other} to confirm the trade. You can keep chatting below.`,
    };
  }
  if (t.status === 'confirmed') {
    if (!pickupSet) {
      return {
        step: 2,
        doneText: 'Trade confirmed ✓',
        nextText: 'Next: tap “Set / change” to pick a public safe spot or front-door / porch pickup.',
      };
    }
    if (t.iDone) {
      return {
        step: 3,
        doneText: 'Pickup set & you marked done ✓',
        nextText: `Waiting for ${other} to confirm they met too. Once both mark done, reviews open (+10 Materials).`,
      };
    }
    return {
      step: 3,
      doneText: `Pickup arranged ✓${t.meetLocal ? ` (${t.meetLocal})` : ''}`,
      nextText: 'Next: meet up and check the item in person. Tap “We met — mark done” only after the handoff.',
    };
  }
  if (t.status === 'completed') {
    return {
      step: 4,
      doneText: 'Both sides marked done ✓',
      nextText: t.iReviewed
        ? t.theyReviewed
          ? 'Both reviewed — trade complete!'
          : `Your review is saved. Waiting for ${other} to review.`
        : 'Last step: leave a quick review below to finish and earn +10 Materials.',
    };
  }
  return {
    step: 1,
    doneText: STATUS_TEXT[t.status],
    nextText: 'This trade is closed.',
  };
}

/**
 * Single tall 1:1 trade chat sheet (requirement.md v2.9 §13.3):
 * - Chat first on a listing, then confirm, then arrange pickup (safe spot OR 24h auto-erased porch pickup).
 * - Sticky bottom composer, scam warnings on flagged messages, and clear retention notices.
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
      () => {
        setEditingPickup(false);
        showToast('Pickup details updated');
      },
    );
  };

  const live = trade.status === 'proposed' || trade.status === 'confirmed';
  const progress = tradeProgress(trade);
  const steps = ['Chat', 'Confirm', 'Pickup', 'Review'] as const;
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

  const composer = live ? (
    <form onSubmit={sendMessage} className="flex items-center gap-2">
      <input
        className="min-h-10 flex-1 rounded-xl border border-line bg-chip px-3 py-1.5 text-[15px] text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
        aria-label="Trade message"
        placeholder={`Message ${trade.withName ?? 'neighbour'}…`}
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
        {/* Counterpart + 4-step progress tracker + explicit "what's done / what's next" guide */}
        <div className="space-y-2 rounded-xl border border-line bg-chip/70 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <b className="truncate">{trade.withName ?? 'A neighbour'}</b>
            <span className="shrink-0 rounded-full bg-panel px-2.5 py-0.5 text-[11.5px] font-semibold text-muted">
              {STATUS_TEXT[trade.status]}
            </span>
          </div>
          <p className="text-[12px] text-muted">{trustLine(trade.withTrust)}</p>
          {(live || trade.status === 'completed') && (
            <>
              <ol className="grid grid-cols-4 gap-1 pt-0.5 text-center text-[11px] font-semibold" aria-label="Trade steps">
                {steps.map((label, idx) => {
                  const n = idx + 1;
                  const done = n < progress.step || (trade.status === 'completed' && trade.iReviewed);
                  const current = n === progress.step && !(trade.status === 'completed' && trade.iReviewed);
                  return (
                    <li
                      key={label}
                      className={`rounded-lg px-1 py-1 ${
                        done
                          ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                          : current
                            ? 'bg-accent text-on-accent'
                            : 'bg-panel text-muted'
                      }`}
                    >
                      {done ? `✓ ${label}` : `${n}. ${label}`}
                    </li>
                  );
                })}
              </ol>
              <div className="rounded-lg bg-panel px-2.5 py-1.5 text-[12.5px]">
                <p className="font-semibold text-ink">{progress.doneText}</p>
                <p className="text-muted">{progress.nextText}</p>
              </div>
            </>
          )}
        </div>

        {/* Trade step & meeting arrangement card */}
        {trade.status === 'proposed' && (
          <div className="space-y-2 rounded-xl border border-line bg-chip px-3 py-2.5">
            <p className="text-[13px]">
              {trade.role === 'owner'
                ? 'Chat to agree on details. Confirm when you are ready to arrange pickup.'
                : `Waiting for ${trade.withName ?? 'the seller'} to confirm this trade.`}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {trade.role === 'owner' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => confirmTrade(client, trade.id), () => showToast('Trade confirmed — choose pickup below'))}
                  className={`${btn} bg-accent text-on-accent`}
                >
                  Confirm trade
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-line bg-panel`}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {trade.status === 'confirmed' && (
          <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-emerald-500/5 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-bold">Pickup arrangement</h3>
              <button
                type="button"
                onClick={() => setEditingPickup((v) => !v)}
                className="text-xs font-semibold text-accent underline"
              >
                {editingPickup ? 'Close' : 'Set / change'}
              </button>
            </div>

            {!editingPickup && (
              <div className="space-y-1 text-[13px]">
                {trade.pickupKind === 'porch' ? (
                  <>
                    <p>
                      <b>Front-door / Porch pickup</b>
                      {trade.meetLocal && <> · {trade.meetLocal} (Calgary time)</>}
                    </p>
                    {trade.pickupNote ? (
                      <div className="rounded-lg border border-line bg-panel px-2.5 py-2">
                        <p className="whitespace-pre-wrap font-medium">{trade.pickupNote}</p>
                        <p className="mt-1 text-[11px] text-muted">
                          One-time pickup note — never saved to profiles, auto-erased 24 hours after this trade ends.
                        </p>
                      </div>
                    ) : (
                      <p className="text-[12.5px] text-muted">
                        {trade.role === 'owner'
                          ? 'Tap “Set / change” to share a one-time porch pickup note (never saved to your profile).'
                          : `Waiting for ${trade.withName ?? 'the seller'} to share one-time pickup details.`}
                      </p>
                    )}
                  </>
                ) : trade.spot ? (
                  <p>
                    <b>{trade.spot.name}</b>, {trade.spot.address}
                    {trade.meetLocal && <> · {trade.meetLocal} (Calgary time)</>}
                  </p>
                ) : (
                  <p className="text-[12.5px] text-muted">
                    Not set yet — choose a <b>Public safe spot</b> or <b>Front-door / Porch pickup</b>.
                  </p>
                )}
              </div>
            )}

            {editingPickup && (
              <form onSubmit={savePickup} className="space-y-2 rounded-xl border border-line bg-panel p-2.5">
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
                    <legend className="text-[12px] text-muted">Public police district lobbies (safest option)</legend>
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
                      <b>Privacy:</b> Home addresses are never stored on your profile. Any pickup note shared here is automatically erased 24 hours after this trade ends.
                    </p>
                    {trade.role === 'owner' ? (
                      <textarea
                        rows={2}
                        maxLength={300}
                        aria-label="One-time pickup details"
                        placeholder="e.g. Pickup address & porch instructions (visible only to this buyer)"
                        value={pickupNote}
                        onChange={(e) => setPickupNote(e.target.value)}
                        className="w-full rounded-lg border border-line bg-chip px-2.5 py-1.5 text-sm text-ink placeholder:text-muted"
                      />
                    ) : (
                      <p className="text-[12px] text-muted">Only the seller can enter one-time porch pickup details.</p>
                    )}
                  </div>
                )}

                <div className="flex gap-2">
                  <label className="min-w-0 flex-1">
                    <span className="text-[11.5px] text-muted">Day (Calgary, optional)</span>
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
                  Save pickup details
                </button>
              </form>
            )}

            <div className="flex flex-wrap gap-1.5 pt-1">
              {!trade.iDone ? (
                <button type="button" disabled={busy} onClick={() => void runAction(() => markDone(client, trade.id))} className={`${btn} bg-accent text-on-accent`}>
                  We met — mark done
                </button>
              ) : (
                <span className="self-center text-xs text-muted">You marked it done; waiting for {trade.withName ?? 'them'}.</span>
              )}
              {!trade.theyDone && trade.meetLocal && (
                <button type="button" disabled={busy} onClick={() => void runAction(() => reportNoShow(client, trade.id))} className={`${btn} border border-line bg-panel`}>
                  They didn’t come
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => void runAction(() => cancelTrade(client, trade.id))} className={`${btn} border border-line bg-panel`}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {trade.status === 'completed' && !trade.iReviewed && (
          <div className="space-y-2 rounded-xl border border-line bg-chip px-3 py-2.5">
            <label className="block">
              <span className="text-xs font-semibold text-muted">How did the trade go? (optional note)</span>
              <input value={reviewNote} maxLength={200} onChange={(e) => setReviewNote(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2.5" />
            </label>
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
          <p className="rounded-xl bg-chip px-3 py-2 text-xs text-muted">
            {trade.theyReviewed ? 'Both reviewed. Thanks for trading safely!' : `Reviewed. Waiting for ${trade.withName ?? 'them'} to review.`}
          </p>
        )}

        {/* Messages thread */}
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
          Check the item before paying and never pay in advance. Trade messages auto-delete 30 days after a trade ends (unless a dispute is open).
        </p>
      </div>
    </BottomSheet>
  );
}
