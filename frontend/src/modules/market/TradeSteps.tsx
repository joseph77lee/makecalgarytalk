import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { showToast } from '../common';
import {
  acceptDeal,
  answerTrade,
  cancelTrade,
  didntMeet,
  dollars,
  parsePrice,
  porchLabel,
  proposeDeal,
  reportNoShow,
  sharePickupAddress,
  undoAnswer,
  type PickupKind,
  type RevealMode,
  type Spot,
  type Trade,
} from './market';

type Run = (work: () => Promise<Trade>, done?: (t: Trade) => void | Promise<void>) => Promise<void>;

interface StepsProps {
  client: SupabaseClient;
  trade: Trade;
  spots: Spot[];
  /** Today's Calgary day from the server (YYYY-MM-DD). */
  today: string;
  busy: boolean;
  run: Run;
  /** After the giver saves a porch address: posts the notice bubble (never the address itself). */
  onAddressShared: (t: Trade, mode: RevealMode) => Promise<void>;
  /** The last price offered in the chat (cents): a new card starts from it. */
  lastOffer?: number | null;
  /** The receiver asks the giver for the first card (a chat message). */
  onAskCard?: () => Promise<void>;
  /** I already asked for a card in this chat. */
  askedCard?: boolean;
}

const btn = 'min-h-9 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50';
const card = 'space-y-2 rounded-2xl border bg-chip/90 p-3';

/**
 * The one step card under the chat (requirement v2.13 §13.3): chat → one Deal & meet card → after the
 * meeting time one question. There is no completion button before the meeting time.
 */
export function TradeSteps({ client, trade, spots, today, busy, run, onAddressShared, lastOffer = null, onAskCard, askedCard = false }: StepsProps) {
  const [formOpen, setFormOpen] = useState(false);
  const other = trade.withName ?? 'your neighbour';

  if (trade.listingPendingOther && (trade.stage === 'chatting' || trade.stage === 'card')) {
    return (
      <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 px-3 py-2.5 text-[12.5px]">
        {trade.role === 'owner' ? (
          <>
            <b>You agreed with {trade.pendingWithName ?? 'another neighbour'}</b> — {other} sees this listing as Pending. If that trade falls
            through, you can continue here.
          </>
        ) : (
          <>
            <b>Pending with another neighbour</b> — if their trade falls through, this listing reopens automatically and you can continue here.
          </>
        )}
      </div>
    );
  }

  if (formOpen) {
    return (
      <DealForm
        trade={trade}
        spots={spots}
        today={today}
        lastOffer={lastOffer}
        busy={busy}
        onCancel={() => setFormOpen(false)}
        onSubmit={(a) =>
          run(
            () => proposeDeal(client, { tradeId: trade.id, ...a }),
            () => {
              setFormOpen(false);
              showToast(`Card sent — waiting for ${other} to accept`);
            },
          )
        }
      />
    );
  }

  switch (trade.stage) {
    case 'chatting':
      // v2.16: the person handing the item over sends the first card; the other side can ask for one.
      if (!trade.iGive) {
        return (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-chip/80 px-3 py-2.5">
            <p className="text-[12.5px] text-muted">
              {askedCard
                ? `Asked — ${other} will send a card with price, place and time.`
                : `Agreed on the details? ${other} sends one card with price, place and time.`}
            </p>
            {!askedCard && onAskCard && (
              <button type="button" disabled={busy} onClick={() => void onAskCard()} className={`${btn} shrink-0 border border-line bg-panel text-ink`}>
                📋 Ask for a card
              </button>
            )}
          </div>
        );
      }
      return (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-chip/80 px-3 py-2.5">
          <p className="text-[12.5px] text-muted">Agreed on the details? Send one card with price, your place and a time.</p>
          <button type="button" disabled={busy} onClick={() => setFormOpen(true)} className={`${btn} shrink-0 bg-accent text-on-accent`}>
            📋 Deal &amp; meet
          </button>
        </div>
      );

    case 'card':
      return (
        <div className={`${card} border-accent/40`}>
          <p className="text-[13px] font-bold">
            📋 {trade.deal?.byMe ? 'Your card' : `${other}’s card`}
            {trade.status === 'confirmed' && <span className="font-normal text-muted"> · a change to your agreed meeting</span>}
          </p>
          <DealSummary trade={trade} />
          {trade.deal?.byMe ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] text-muted">Waiting for {other} to accept…</p>
              <button type="button" disabled={busy} onClick={() => setFormOpen(true)} className={`${btn} border border-line bg-panel text-ink`}>
                Change
              </button>
            </div>
          ) : (
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => acceptDeal(client, trade.id), () => showToast('Agreed! We’ll remind you before you meet.'))}
                className={`${btn} flex-1 bg-accent text-on-accent`}
              >
                Accept
              </button>
              <button type="button" disabled={busy} onClick={() => setFormOpen(true)} className={`${btn} border border-line bg-panel text-ink`}>
                Change…
              </button>
            </div>
          )}
        </div>
      );

    case 'agreed':
      return (
        <div className={`${card} border-emerald-500/35`}>
          <p className="text-[13px] font-bold">✓ Agreed</p>
          <DealSummary trade={trade} />
          {trade.pickupKind === 'porch' && <AddressBlock client={client} trade={trade} busy={busy} run={run} onAddressShared={onAddressShared} />}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
            <p className="text-[11.5px] text-muted">After the meeting time we’ll ask how it went — one tap.</p>
            <button type="button" disabled={busy} onClick={() => setFormOpen(true)} className="text-[12px] font-semibold text-accent underline disabled:opacity-50">
              Change time or place
            </button>
          </div>
        </div>
      );

    case 'check_in':
    case 'closed':
      return <AfterMeeting client={client} trade={trade} busy={busy} run={run} onNewTime={() => setFormOpen(true)} />;

    case 'cancelled':
    case 'no_show': {
      // The other side cancelled: say so plainly, and that nobody needs to go to a meeting still ahead (v2.15).
      if (trade.cancelledByThem && !trade.autoClosed) {
        const meetingAhead = !!trade.deal?.agreed && !trade.meetPassed;
        return (
          <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 px-3 py-2.5 text-[12.5px]" role="status">
            <p className="font-bold">
              {other} cancelled this trade{trade.endedLocal ? ` · ${trade.endedLocal}` : ''}
            </p>
            <p>
              {meetingAhead ? 'You don’t need to go to the meeting. ' : ''}
              {trade.iGive ? 'Your listing is open again for other neighbours.' : 'Any pickup address was removed.'}
            </p>
          </div>
        );
      }
      return (
        <p className="rounded-2xl bg-chip/70 px-3 py-2 text-center text-[12.5px] text-muted">
          {trade.stage === 'no_show'
            ? 'No-show reported — trade closed.'
            : trade.autoClosed
              ? trade.iGive
                ? 'Marked as didn’t happen — the listing is back on Browse.'
                : 'Marked as didn’t happen — the trade is closed.'
              : trade.disputed
                ? 'Trade ended as disputed — no penalty for either side. The listing is open again.'
                : 'Trade cancelled — the listing is open again and any pickup address was removed.'}
        </p>
      );
    }
  }
}

/** Price · place · Calgary time of the card. */
function DealSummary({ trade }: { trade: Trade }) {
  const price = trade.deal?.priceCents != null ? dollars(trade.deal.priceCents) : trade.listingKind === 'sell' ? null : 'No price';
  return (
    <div className="rounded-xl bg-panel px-3 py-2 text-[13px]">
      {price && <p className="font-bold">{price}</p>}
      <p>
        📍 {trade.pickupKind === 'porch' ? porchLabel(trade) : (trade.spot?.name ?? 'Public safe spot')}
        {trade.spot?.address && <span className="text-muted"> · {trade.spot.address}</span>}
      </p>
      {trade.meetLocal && <p className="text-muted">🕑 {trade.meetLocal} (Calgary time)</p>}
    </div>
  );
}

function DealForm({
  trade,
  spots,
  today,
  lastOffer,
  busy,
  onSubmit,
  onCancel,
}: {
  trade: Trade;
  spots: Spot[];
  today: string;
  lastOffer: number | null;
  busy: boolean;
  onSubmit: (a: { priceCents: number | null; pickupKind: PickupKind; spotId: string | null; meetLocal: string }) => Promise<void>;
  onCancel: () => void;
}) {
  // A changed card keeps its price; a first card starts from the last offer in the chat, then the listed price.
  const startCents = trade.deal?.priceCents ?? lastOffer ?? trade.listingPriceCents;
  const [price, setPrice] = useState(startCents != null ? String(startCents / 100) : '');
  const [pickupKind, setPickupKind] = useState<PickupKind>(trade.deal ? trade.pickupKind : 'safe_spot');
  const [spotId, setSpotId] = useState(trade.spot?.id ?? spots[0]?.id ?? '');
  // The card's spot stays choosable even when it is not one of the three nearest.
  const choices = trade.spot && !spots.some((s) => s.id === trade.spot?.id) ? [trade.spot, ...spots] : spots;
  // The server suggests the next sensible time (never one already past); the client does no Calgary date math.
  const [day, setDay] = useState(trade.suggestDay ?? today);
  const [time, setTime] = useState(trade.suggestTime ?? '14:00');
  const needsPrice = trade.listingKind === 'sell';
  const other = trade.withName ?? 'your neighbour';
  // Front-door pickup is the giver's own door: only the giver chooses it; the other side may keep it on a changed card.
  const canPorch = trade.iGive || (trade.deal != null && trade.pickupKind === 'porch');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = price.trim() ? parsePrice(price) : null;
    if (needsPrice && cents === null) {
      showToast('Enter the agreed price (e.g. 25)', 'error');
      return;
    }
    if (!needsPrice && price.trim() && cents === null) {
      showToast('Enter a valid amount, or leave it empty', 'error');
      return;
    }
    const chosenSpot = spotId || choices[0]?.id || '';
    if (pickupKind === 'safe_spot' && !chosenSpot) {
      showToast('Choose a safe spot', 'error');
      return;
    }
    await onSubmit({ priceCents: cents, pickupKind, spotId: pickupKind === 'safe_spot' ? chosenSpot : null, meetLocal: `${day || today}T${time || '14:00'}` });
  };

  return (
    <form ref={formRef} onSubmit={submit} className={`${card} scroll-mt-2 border-line`} aria-label="Deal and meet card">
      <p className="text-[13.5px] font-bold">📋 Deal &amp; meet</p>
      {(needsPrice || trade.listingKind !== 'free') && (
        <label className="block">
          <span className="text-[11.5px] text-muted">{needsPrice ? 'Agreed price' : 'Price (optional)'}</span>
          <span className="mt-0.5 flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2">
            <span className="text-sm font-bold text-muted">$</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Agreed price in dollars"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="min-h-10 min-w-0 flex-1 bg-transparent text-base text-ink outline-none"
            />
          </span>
        </label>
      )}
      <div className={`grid gap-1.5 ${canPorch ? 'grid-cols-2' : 'grid-cols-1'}`} role="group" aria-label="Pickup option">
        <button
          type="button"
          aria-pressed={pickupKind === 'safe_spot'}
          onClick={() => setPickupKind('safe_spot')}
          className={`min-h-9 rounded-xl px-2 text-xs font-semibold ${pickupKind === 'safe_spot' ? 'bg-accent text-on-accent' : 'bg-panel text-ink'}`}
        >
          Public safe spot
        </button>
        {canPorch && (
          <button
            type="button"
            aria-pressed={pickupKind === 'porch'}
            onClick={() => setPickupKind('porch')}
            className={`min-h-9 rounded-xl px-2 text-xs font-semibold ${pickupKind === 'porch' ? 'bg-accent text-on-accent' : 'bg-panel text-ink'}`}
          >
            {porchLabel(trade)}
          </button>
        )}
      </div>
      {!canPorch && <p className="text-[11px] text-muted">Front-door pickup is {other}’s choice, so meet at a public safe spot.</p>}
      {pickupKind === 'safe_spot' && choices.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-[11.5px] text-muted">Public police district lobbies (safest option)</legend>
          {choices.map((s) => (
            <label key={s.id} className="flex gap-2 rounded-lg px-1 py-0.5 text-[12.5px]">
              <input type="radio" name="deal-spot" value={s.id} checked={(spotId || choices[0]?.id) === s.id} onChange={() => setSpotId(s.id)} />
              <span>
                <b>{s.name}</b> <span className="text-muted">· {s.address}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {pickupKind === 'porch' && (
        <p className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11.5px] text-emerald-900 dark:text-emerald-200">
          <b>Privacy first:</b> no address is sent with the card. {trade.iGive ? `Once the card is agreed, you can share a one-time address with ${other}.` : `Once the card is agreed, ${other} shares a one-time address.`}
        </p>
      )}
      <div className="flex flex-col gap-2 min-[360px]:flex-row">
        <label className="min-w-0 flex-1">
          <span className="text-[11.5px] text-muted">Day (Calgary)</span>
          <input
            type="date"
            min={today}
            value={day || today}
            onChange={(e) => setDay(e.target.value)}
            className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-panel px-2 text-base text-ink"
          />
        </label>
        <label className="min-[360px]:w-32 min-[360px]:shrink-0">
          <span className="text-[11.5px] text-muted">Time</span>
          <input
            type="time"
            step={900}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-panel px-2 text-base text-ink"
          />
        </label>
      </div>
      <div className="flex gap-1.5">
        <button type="submit" disabled={busy} className={`${btn} min-h-10 flex-1 bg-accent text-on-accent`}>
          Send card
        </button>
        <button type="button" onClick={onCancel} className={`${btn} min-h-10 border border-line bg-panel text-ink`}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The one-time porch address: the giver writes it, the receiver sees it (or when it unlocks). */
function AddressBlock({
  client,
  trade,
  busy,
  run,
  onAddressShared,
}: {
  client: SupabaseClient;
  trade: Trade;
  busy: boolean;
  run: Run;
  onAddressShared: (t: Trade, mode: RevealMode) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(trade.pickupNote ?? '');
  const [mode, setMode] = useState<RevealMode>(trade.pickupNote ? trade.pickupRevealMode : '1h_before');
  const other = trade.withName ?? 'your neighbour';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    await run(
      () => sharePickupAddress(client, trade.id, note, mode),
      async (updated) => {
        setEditing(false);
        showToast(mode === '1h_before' ? `Address saved — unlocks for ${other} 1 hour before pickup` : 'One-time pickup address shared (erased 24h after the trade ends)');
        await onAddressShared(updated, mode);
      },
    );
  };

  if (trade.pickupNoteLocked) {
    return (
      <div className="rounded-xl border border-emerald-500/35 bg-panel px-3 py-2 text-[12.5px]">
        <p className="font-semibold text-ink">🔒 Pickup address saved — unlocks 1 hour before pickup</p>
        {trade.pickupUnlockLocal && <p className="text-[11.5px] text-muted">Available at {trade.pickupUnlockLocal} (Calgary time).</p>}
        <p className="mt-1 text-[10.5px] text-muted">Never saved to profiles · erased 24h after the trade ends.</p>
      </div>
    );
  }
  if (trade.pickupNote && !editing) {
    return (
      <div className="rounded-xl border border-emerald-500/35 bg-panel px-3 py-2 text-[12.5px]">
        <div className="flex items-start justify-between gap-2">
          <p className="whitespace-pre-wrap font-medium text-ink">{trade.pickupNote}</p>
          {trade.iGive && (
            <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-xs font-semibold text-accent underline">
              Edit
            </button>
          )}
        </div>
        <p className="mt-1 text-[10.5px] text-muted">
          {trade.iGive && trade.pickupRevealMode === '1h_before'
            ? `Hidden from ${other} until 1 hour before pickup · erased 24h after the trade ends.`
            : 'One-time pickup address · never saved to profiles · erased 24h after the trade ends.'}
        </p>
      </div>
    );
  }
  if (!trade.iGive) {
    return <p className="rounded-xl bg-panel px-3 py-2 text-[12px] text-muted">Waiting for {other} to share the one-time porch pickup address…</p>;
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-emerald-500/35 bg-panel p-2.5">
      <p className="text-[11.5px] text-emerald-900 dark:text-emerald-200">
        Share your one-time porch address (never saved to your profile, erased 24h after the trade ends).
      </p>
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Address reveal timing">
        <button
          type="button"
          aria-pressed={mode === '1h_before'}
          onClick={() => setMode('1h_before')}
          className={`min-h-8 rounded-lg px-2 text-[11.5px] font-semibold ${mode === '1h_before' ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`}
        >
          🔒 Reveal 1h before
        </button>
        <button
          type="button"
          aria-pressed={mode === 'now'}
          onClick={() => setMode('now')}
          className={`min-h-8 rounded-lg px-2 text-[11.5px] font-semibold ${mode === 'now' ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`}
        >
          Share now
        </button>
      </div>
      <textarea
        rows={2}
        maxLength={300}
        aria-label="One-time pickup address"
        placeholder="e.g. 14 Mahogany Way SE — blue porch bin by front door"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="w-full rounded-lg border border-line bg-chip px-2.5 py-1.5 text-base text-ink placeholder:text-muted"
      />
      <div className="flex gap-1.5">
        <button type="submit" disabled={busy || !note.trim()} className={`${btn} flex-1 bg-accent text-on-accent`}>
          {mode === '1h_before' ? 'Save (reveals 1h before)' : 'Share address now'}
        </button>
        {editing && (
          <button type="button" onClick={() => setEditing(false)} className={`${btn} border border-line bg-chip text-ink`}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

const ANSWER_TEXT = { good: '👍 Went well', problem: '😕 Had a problem' } as const;

/** After the meeting time: the one question, then what each side answered. */
function AfterMeeting({ client, trade, busy, run, onNewTime }: { client: SupabaseClient; trade: Trade; busy: boolean; run: Run; onNewTime: () => void }) {
  const [problemOpen, setProblemOpen] = useState(false);
  // After my objection the trade is agreed again and the other side said it happened: show the choices at once.
  const objected = trade.status === 'confirmed' && trade.disputed && trade.theyAnswered && !trade.myAnswer;
  const [didntToggle, setDidntOpen] = useState(false);
  const didntOpen = objected || didntToggle;
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const [note, setNote] = useState('');
  const other = trade.withName ?? 'your neighbour';
  const rewardLine = trade.pairLimited
    ? `You already have a confirmed trade with ${other} this month, so this one earns no extra Materials.`
    : 'When you both confirm: +10 Materials each and a confirmed trade for your trust.';

  const answer = (a: 'good' | 'problem') =>
    run(
      () => answerTrade(client, trade.id, a, a === 'problem' ? note : ''),
      (r) => {
        setProblemOpen(false);
        if (r.earned) showToast(`+${r.earned} Materials — you both confirmed the trade`, 'reward');
        else showToast(r.theyAnswered ? 'Thanks — both sides answered' : `Thanks — ${other} can confirm too`);
      },
    );

  // Already answered: what happens next.
  if (trade.myAnswer) {
    return (
      <div className={`${card} border-line text-[12.5px]`}>
        <p>
          ✓ You answered <b>{ANSWER_TEXT[trade.myAnswer]}</b>
        </p>
        {!trade.theyAnswered ? (
          <p className="text-muted">
            Waiting for {other}
            {trade.answerUntilLocal ? ` — they can confirm until ${trade.answerUntilLocal}` : ''}.{' '}
            {!trade.pairLimited && 'When they do, you both get +10 Materials.'}
          </p>
        ) : (
          <p className="text-emerald-800 dark:text-emerald-200">
            {trade.credited ? '✓ Both confirmed · +10 Materials each · counts for your trust.' : '✓ Both confirmed. (You already earned credit with them this month.)'}
          </p>
        )}
        {trade.ratingsRevealed && trade.theirAnswer && (
          <p className="rounded-lg bg-panel px-2.5 py-1.5">
            {other}: <b>{ANSWER_TEXT[trade.theirAnswer]}</b>
            {trade.theirNote && <span className="text-muted"> — “{trade.theirNote}”</span>}
          </p>
        )}
        {trade.canUndo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => undoAnswer(client, trade.id), () => showToast('Answer taken back'))}
            className="text-[12px] font-semibold text-accent underline disabled:opacity-50"
          >
            Undo my answer
          </button>
        )}
      </div>
    );
  }

  if (!trade.canAnswer) {
    return (
      <p className="rounded-2xl bg-chip/70 px-3 py-2 text-center text-[12.5px] text-muted">
        Trade closed.
        {trade.ratingsRevealed && trade.theirAnswer ? ` ${other} answered ${ANSWER_TEXT[trade.theirAnswer]}.` : ''}
      </p>
    );
  }

  const agreedOpen = trade.status === 'confirmed';
  const title = objected
    ? `You said you didn’t meet — ${other} said it went well`
    : trade.closedByThem
      ? `${other} confirmed the trade`
    : trade.autoClosed
      ? 'Closed after 48 hours — did the trade happen?'
      : `How did the trade with ${other} go?`;
  const sub = objected
    ? 'What happened? Pick one below so you both know where things stand.'
    : trade.closedByThem
      ? `Confirm too${trade.answerUntilLocal ? ` (until ${trade.answerUntilLocal})` : ''}.`
      : null;
  const showDidnt = (agreedOpen && !objected) || trade.canObject || trade.canRelist;
  const didntLabel = trade.canRelist ? (trade.iGive ? '✗ No — relist' : '✗ Didn’t happen') : '✗ Didn’t meet';

  const pressDidnt = () => {
    if (agreedOpen) {
      setDidntOpen((v) => !v);
      setProblemOpen(false);
      return;
    }
    void run(
      () => didntMeet(client, trade.id),
      (r) => showToast(r.status === 'cancelled' ? 'Trade ended — the listing is open again' : 'Reopened — tell us what happened below'),
    );
  };

  return (
    <div className={`${card} border-accent/40`} role="group" aria-label="How did it go">
      <p className="text-[13.5px] font-bold">{title}</p>
      {sub && <p className="text-[12px] text-muted">{sub}</p>}
      {trade.meetLocal && (
        <p className="text-[11.5px] text-muted">
          {trade.meetLocal} · {trade.pickupKind === 'porch' ? porchLabel(trade) : (trade.spot?.name ?? 'Safe spot')}
        </p>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" disabled={busy} onClick={() => void answer('good')} className={`${btn} col-span-2 min-h-10 whitespace-nowrap bg-accent text-on-accent`}>
          {objected ? '👍 Actually it went well' : '👍 Went well'}
        </button>
        <button
          type="button"
          disabled={busy}
          aria-expanded={problemOpen}
          onClick={() => {
            setProblemOpen((v) => !v);
            setDidntOpen(false);
          }}
          className={`${btn} ${showDidnt ? '' : 'col-span-2'} whitespace-nowrap border border-line bg-panel px-1.5 text-ink`}
        >
          😕 Had a problem
        </button>
        {showDidnt && (
          <button type="button" disabled={busy} aria-expanded={agreedOpen ? didntOpen : undefined} onClick={pressDidnt} className={`${btn} whitespace-nowrap border border-line bg-panel px-1.5 text-ink`}>
            {didntLabel}
          </button>
        )}
      </div>
      {problemOpen && (
        <div className="flex gap-1.5">
          <input
            value={note}
            maxLength={200}
            aria-label="What went wrong (optional)"
            placeholder="What went wrong? (optional)"
            onChange={(e) => setNote(e.target.value)}
            className="min-h-9 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-base"
          />
          <button type="button" disabled={busy} onClick={() => void answer('problem')} className={`${btn} shrink-0 bg-accent text-on-accent`}>
            Send
          </button>
        </div>
      )}
      {problemOpen && <p className="text-[11px] text-muted">Only the MakeCalgaryTalk team sees this note — not {other}.</p>}
      {didntOpen && agreedOpen && (
        <div className="space-y-1.5 rounded-xl bg-panel p-2">
          {!confirmNoShow ? (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={busy} onClick={() => setConfirmNoShow(true)} className={`${btn} border border-line bg-chip text-ink`}>
                {other} didn’t come
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => cancelTrade(client, trade.id), () => showToast('Trade cancelled — the listing is open again'))}
                className={`${btn} border border-line bg-chip text-ink`}
              >
                We called it off
              </button>
              <button type="button" disabled={busy} onClick={onNewTime} className={`${btn} border border-line bg-chip text-ink`}>
                Pick a new time
              </button>
            </div>
          ) : (
            <div className="space-y-1.5 text-[12.5px]">
              <p>
                <b>Report that {other} didn’t come?</b>{' '}
                {trade.theyAnswered ? 'They said it happened, so this is recorded as a dispute without a penalty.' : 'This lowers their trust score.'}
              </p>
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setConfirmNoShow(false)} className={`${btn} border border-line bg-chip text-ink`}>
                  Back
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => reportNoShow(client, trade.id), () => showToast('Reported'))}
                  className={`${btn} bg-accent text-on-accent`}
                >
                  Report
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      <p className="text-[11px] text-muted">{rewardLine}</p>
    </div>
  );
}
