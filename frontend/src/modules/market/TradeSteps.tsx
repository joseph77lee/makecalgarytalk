import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { showToast } from '../common';
import {
  cancelAppointment,
  completeListing,
  DONE_LABEL,
  didntHappen,
  endLabel,
  keepReserved,
  markPickedUp,
  notMe,
  okAppointment,
  payLine,
  porchLabel,
  proposeAppointment,
  releaseReservation,
  reportNoShow,
  reserveFor,
  reviewTrade,
  sharePickupAddress,
  watchListing,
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
}

const btn = 'min-h-9 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50';
const card = 'space-y-2 rounded-2xl border bg-chip/90 p-3';
const note = 'rounded-2xl border px-3 py-2.5 text-[12.5px]';
const amber = 'border-amber-500/45 bg-amber-500/10';

/**
 * The step area under the chat (requirement v2.17 §13.3): what changed, the app's question to the giver,
 * the optional appointment, the reservation and Done, then reviews. Every rule is checked on the server.
 */
export function TradeSteps({ client, trade, spots, today, busy, run, onAddressShared }: StepsProps) {
  const [formOpen, setFormOpen] = useState(false);
  const other = trade.withName ?? 'your neighbour';

  if (trade.status === 'ended') return <Ended trade={trade} />;
  if (trade.status === 'done') return <Done client={client} trade={trade} busy={busy} run={run} />;

  if (formOpen) {
    return (
      <AppointmentForm
        trade={trade}
        spots={spots}
        today={today}
        busy={busy}
        onCancel={() => setFormOpen(false)}
        onSubmit={(a) =>
          run(
            () => proposeAppointment(client, { tradeId: trade.id, ...a }),
            () => {
              setFormOpen(false);
              showToast(`Sent — ${other} can OK it or suggest another time`);
            },
          )
        }
      />
    );
  }

  const porch = trade.appointment?.pickupKind === 'porch';
  const pay = payLine(trade, porch);
  return (
    <div className="space-y-2">
      <Notices client={client} trade={trade} busy={busy} />
      <Question client={client} trade={trade} busy={busy} run={run} onNewTime={() => setFormOpen(true)} />
      <AppointmentBlock client={client} trade={trade} busy={busy} run={run} onAddressShared={onAddressShared} onEdit={() => setFormOpen(true)} />
      <ReserveRow client={client} trade={trade} busy={busy} run={run} />
      {(pay || trade.canReportNoShow || trade.iReportedNoShow) && (
        <div className="space-y-1 px-1 text-[11.5px] text-muted">
          {pay && <p>💵 {pay}</p>}
          <NoShow client={client} trade={trade} busy={busy} run={run} />
        </div>
      )}
    </div>
  );
}

/** Why the chat ended, in plain words. */
function Ended({ trade }: { trade: Trade }) {
  const other = trade.withName ?? 'Your neighbour';
  const detail: Record<string, string> = {
    ended: trade.endedByThem
      ? `${other} ended this chat${trade.endedLocal ? ` · ${trade.endedLocal}` : ''}.${trade.iGive ? ' Your listing is open for other neighbours.' : ''}`
      : 'You ended this chat.',
    not_available: trade.iGive ? 'You told them it is not available.' : `${other} said it is not available any more.`,
    listing_closed: trade.iGive ? 'You closed the listing.' : `${other} closed the listing.`,
    sold_elsewhere: 'It went to another neighbour.',
    removed: 'The MakeCalgaryTalk team removed this listing.',
    blocked: 'This chat is no longer available.',
    left: 'This neighbour deleted their account.',
    quiet: 'No messages for 30 days, so the chat ended.',
    not_me: trade.iGive ? `${other} said they did not get it. The listing is open again.` : 'You said this was not you. The listing is open again for others.',
  };
  const news = trade.endedByThem || ['sold_elsewhere', 'listing_closed', 'removed', 'not_me', 'left'].includes(trade.endReason ?? '');
  return (
    <div className={`${note} ${news ? amber : 'border-line bg-chip/70'}`} role="status">
      <p className="font-bold">{endLabel(trade)}</p>
      <p>{detail[trade.endReason ?? 'ended']} Any pickup address was removed.</p>
    </div>
  );
}

/** What changed that the other side did (shown above the next step). */
function Notices({ client, trade, busy }: { client: SupabaseClient; trade: Trade; busy: boolean }) {
  const other = trade.withName ?? 'your neighbour';
  const [watching, setWatching] = useState(trade.watching);
  return (
    <>
      {trade.listingUnderReview && (
        <p className={`${note} ${amber}`}>
          <b>Under review</b> — the listing was reported. No new appointments for now; a reservation can still be cancelled or finished.
        </p>
      )}
      {trade.listingState === 'reserved_other' &&
        (trade.iGive ? (
          <p className={`${note} ${amber}`}>
            <b>Reserved for {trade.reservedWithName ?? 'another neighbour'}</b> — open it again in their chat if you want to reserve it for {other}.
          </p>
        ) : (
          <div className={`${note} ${amber} flex flex-wrap items-center justify-between gap-2`}>
            <p>
              <b>Reserved for another neighbour</b> — you can keep chatting.
            </p>
            <button
              type="button"
              disabled={busy}
              aria-pressed={watching}
              onClick={() =>
                void watchListing(client, trade.listingId, !watching)
                  .then((w) => {
                    setWatching(w);
                    showToast(w ? 'We’ll tell you if it’s available again' : 'OK — no notice');
                  })
                  .catch((e) => showToast(e instanceof Error ? e.message : 'Could not save', 'error'))
              }
              className={`${btn} shrink-0 border border-line bg-panel text-ink`}
            >
              {watching ? '🔔 We’ll tell you' : 'Tell me if it’s available again'}
            </button>
          </div>
        ))}
      {trade.releasedByThem && trade.listingState === 'open' && (
        <p className={`${note} ${amber}`}>
          {trade.iGive ? (
            <>
              <b>{other} can’t make it</b> — the listing is open again.
            </>
          ) : (
            <>
              <b>{other} opened the listing again</b> — it is no longer reserved for you.
            </>
          )}
        </p>
      )}
      {trade.apptCancelledByThem && !trade.appointment && (
        <p className={`${note} ${amber}`}>
          <b>{other} cancelled the appointment.</b> You don’t need to go. {trade.canPropose ? 'You can suggest another time.' : ''}
        </p>
      )}
    </>
  );
}

/** The app's question to the giver: reserve, did it happen, picked up, still reserved. */
function Question({ client, trade, busy, run, onNewTime }: { client: SupabaseClient; trade: Trade; busy: boolean; run: Run; onNewTime: () => void }) {
  const [hidden, setHidden] = useState<string | null>(null);
  const other = trade.withName ?? 'your neighbour';
  const done = DONE_LABEL[trade.listingKind];
  const complete = () =>
    run(
      async () => {
        const r = await completeListing(client, trade.listingId, trade.id);
        return r.trade ?? trade;
      },
      () => showToast(`${done} — ${other} can leave you a review`),
    );
  if (!trade.prompt || hidden === trade.prompt) return null;
  const porch = trade.appointment?.pickupKind === 'porch';

  if (trade.prompt === 'reserve') {
    return (
      <div className={`${card} border-accent/40`} role="group" aria-label="Reserve">
        <p className="text-[13.5px] font-bold">Reserve this for {other}?</p>
        <p className="text-[12px] text-muted">Others will see Reserved and can’t start new chats. You can open it again any time.</p>
        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => reserveFor(client, trade.id), () => showToast(`Reserved for ${other}`))}
            className={`${btn} flex-1 bg-accent text-on-accent`}
          >
            Reserve for {other}
          </button>
          <button type="button" onClick={() => setHidden('reserve')} className={`${btn} border border-line bg-panel text-ink`}>
            Not now
          </button>
        </div>
      </div>
    );
  }
  if (trade.prompt === 'after_meet') {
    return (
      <div className={`${card} border-accent/40`} role="group" aria-label="Did it happen">
        <p className="text-[13.5px] font-bold">{porch ? `Did ${other} pick it up?` : `Did the trade with ${other} happen?`}</p>
        {trade.appointment && <p className="text-[11.5px] text-muted">{trade.appointment.meetLocal} (Calgary time)</p>}
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={busy} onClick={() => void complete()} className={`${btn} col-span-2 min-h-10 bg-accent text-on-accent`}>
            {porch ? `✓ Picked up — ${done.toLowerCase()}` : `✓ Yes — ${done.toLowerCase()} to ${other}`}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => didntHappen(client, trade.id), () => showToast('The listing is open again'))}
            className={`${btn} border border-line bg-panel text-ink`}
          >
            {porch ? 'Not picked up' : 'Didn’t happen'}
          </button>
          <button type="button" disabled={busy} onClick={onNewTime} className={`${btn} border border-line bg-panel text-ink`}>
            New time
          </button>
        </div>
        <p className="text-[11px] text-muted">“{porch ? 'Not picked up' : 'Didn’t happen'}” opens the listing again for other neighbours.</p>
      </div>
    );
  }
  if (trade.prompt === 'picked_up') {
    return (
      <div className={`${card} border-accent/40`} role="group" aria-label="Picked up">
        <p className="text-[13.5px] font-bold">{other} says they picked it up</p>
        <div className="flex gap-1.5">
          <button type="button" disabled={busy} onClick={() => void complete()} className={`${btn} flex-1 bg-accent text-on-accent`}>
            Mark as {done.toLowerCase()}
          </button>
          <button type="button" onClick={() => setHidden('picked_up')} className={`${btn} border border-line bg-panel text-ink`}>
            Later
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className={`${card} border-accent/40`} role="group" aria-label="Still reserved">
      <p className="text-[13.5px] font-bold">Still reserved for {other}?</p>
      <p className="text-[12px] text-muted">It has been a week with no time set.</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={() => void run(() => keepReserved(client, trade.id))} className={`${btn} bg-accent text-on-accent`}>
          Keep it
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => releaseReservation(client, trade.id), () => showToast('The listing is open again'))}
          className={`${btn} border border-line bg-panel text-ink`}
        >
          Open again
        </button>
        <button type="button" disabled={busy} onClick={() => void complete()} className={`${btn} border border-line bg-panel text-ink`}>
          {done}
        </button>
      </div>
    </div>
  );
}

/** Place · Calgary time of an appointment. */
function AppointmentSummary({ trade }: { trade: Trade }) {
  const a = trade.appointment;
  if (!a) return null;
  return (
    <div className="rounded-xl bg-panel px-3 py-2 text-[13px]">
      <p>
        📍 {a.pickupKind === 'porch' ? porchLabel(trade) : (a.spot?.name ?? 'Public safe spot')}
        {a.pickupKind === 'safe_spot' && a.spot?.address && <span className="text-muted"> · {a.spot.address}</span>}
      </p>
      <p className="text-muted">🕑 {a.meetLocal} (Calgary time)</p>
    </div>
  );
}

function AppointmentBlock({
  client,
  trade,
  busy,
  run,
  onAddressShared,
  onEdit,
}: {
  client: SupabaseClient;
  trade: Trade;
  busy: boolean;
  run: Run;
  onAddressShared: (t: Trade, mode: RevealMode) => Promise<void>;
  onEdit: () => void;
}) {
  const other = trade.withName ?? 'your neighbour';
  const a = trade.appointment;
  const cancel = (
    <button
      type="button"
      disabled={busy}
      onClick={() => void run(() => cancelAppointment(client, trade.id), () => showToast(`Appointment cancelled — ${other} is told`))}
      className="text-[12px] font-semibold text-muted underline disabled:opacity-50"
    >
      Cancel appointment
    </button>
  );
  if (!a) {
    if (!trade.canPropose) return null;
    return (
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-chip/80 px-3 py-2.5">
        <p className="text-[12.5px] text-muted">Agreed on a time? Set it here for reminders — optional.</p>
        <button type="button" disabled={busy} onClick={onEdit} className={`${btn} shrink-0 border border-line bg-panel text-ink`}>
          📅 Set time &amp; place
        </button>
      </div>
    );
  }
  if (a.expired) {
    return (
      <div className={`${card} border-line`}>
        <p className="text-[13px] font-bold">That time passed before it was OK’d</p>
        <AppointmentSummary trade={trade} />
        {trade.canPropose && (
          <button type="button" disabled={busy} onClick={onEdit} className={`${btn} border border-line bg-panel text-ink`}>
            Suggest another time
          </button>
        )}
      </div>
    );
  }
  if (!a.ok) {
    return (
      <div className={`${card} ${a.byMe ? 'border-line' : 'border-accent/40'}`}>
        <p className="text-[13px] font-bold">📅 {a.byMe ? `Waiting for ${other} to OK` : `${other} suggests a time`}</p>
        <AppointmentSummary trade={trade} />
        {a.byMe ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" disabled={busy} onClick={onEdit} className={`${btn} border border-line bg-panel text-ink`}>
              Change
            </button>
            {cancel}
          </div>
        ) : (
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => okAppointment(client, trade.id), () => showToast('OK — we’ll remind you both before'))}
              className={`${btn} flex-1 bg-accent text-on-accent`}
            >
              OK
            </button>
            <button type="button" disabled={busy} onClick={onEdit} className={`${btn} border border-line bg-panel text-ink`}>
              Other time…
            </button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={`${card} border-emerald-500/35`}>
      <p className="text-[13px] font-bold">✓ Appointment set</p>
      <AppointmentSummary trade={trade} />
      {a.pickupKind === 'porch' && <AddressBlock client={client} trade={trade} busy={busy} run={run} onAddressShared={onAddressShared} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
        <p className="text-[11.5px] text-muted">Reminders go to you both the day before and 1 hour before.</p>
        <span className="flex items-center gap-3">
          {trade.canPropose && (
            <button type="button" disabled={busy} onClick={onEdit} className="text-[12px] font-semibold text-accent underline disabled:opacity-50">
              Change
            </button>
          )}
          {cancel}
        </span>
      </div>
    </div>
  );
}

/** Reserve / open again / mark done (giver); reserved for you, can't make it, picked up (receiver). */
function ReserveRow({ client, trade, busy, run }: { client: SupabaseClient; trade: Trade; busy: boolean; run: Run }) {
  const [confirmDone, setConfirmDone] = useState(false);
  const other = trade.withName ?? 'your neighbour';
  const done = DONE_LABEL[trade.listingKind];
  const asked = trade.prompt === 'after_meet' || trade.prompt === 'picked_up' || trade.prompt === 'still_reserved';
  if (trade.iGive) {
    if (!trade.canComplete && !trade.canRelease) return null;
    return (
      <div className="space-y-1.5 rounded-2xl border border-line bg-chip/60 px-3 py-2.5 text-[12.5px]">
        {trade.listingState === 'reserved_me' && (
          <p>
            🔖 <b>Reserved for {other}</b>
          </p>
        )}
        {!confirmDone ? (
          <div className="flex flex-wrap gap-1.5">
            {trade.canReserve && trade.prompt !== 'reserve' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => reserveFor(client, trade.id), () => showToast(`Reserved for ${other}`))}
                className={`${btn} border border-line bg-panel text-ink`}
              >
                Reserve for {other}
              </button>
            )}
            {trade.canRelease && !asked && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => releaseReservation(client, trade.id), () => showToast(`Open again — ${other} is told`))}
                className={`${btn} border border-line bg-panel text-ink`}
              >
                Open again
              </button>
            )}
            {trade.canComplete && !asked && (
              <button type="button" disabled={busy} onClick={() => setConfirmDone(true)} className={`${btn} border border-line bg-panel text-ink`}>
                ✓ {done} to {other}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <p>
              <b>
                Mark as {done.toLowerCase()} to {other}?
              </b>{' '}
              The listing leaves Browse and other chats end. {other} can leave you a review.
            </p>
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={() => setConfirmDone(false)} className={`${btn} border border-line bg-panel text-ink`}>
                Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => (await completeListing(client, trade.listingId, trade.id)).trade ?? trade,
                    () => {
                      setConfirmDone(false);
                      showToast(`${done} — ${other} can leave you a review`);
                    },
                  )
                }
                className={`${btn} bg-accent text-on-accent`}
              >
                Yes, {done.toLowerCase()}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
  if (trade.listingState !== 'reserved_me') return null;
  const porchOk = trade.appointment?.ok && trade.appointment.pickupKind === 'porch';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-chip/60 px-3 py-2.5 text-[12.5px]">
      <p>
        🔖 <b>Reserved for you</b>
        {trade.pickedUp && <span className="text-muted"> · you said you picked it up</span>}
      </p>
      <span className="flex flex-wrap gap-1.5">
        {porchOk && !trade.pickedUp && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => markPickedUp(client, trade.id), () => showToast(`Thanks — ${other} will mark it done`))}
            className={`${btn} bg-accent text-on-accent`}
          >
            I picked it up
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => releaseReservation(client, trade.id), () => showToast(`${other} is told you can’t make it`))}
          className={`${btn} border border-line bg-panel text-ink`}
        >
          I can’t make it
        </button>
      </span>
    </div>
  );
}

function NoShow({ client, trade, busy, run }: { client: SupabaseClient; trade: Trade; busy: boolean; run: Run }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const other = trade.withName ?? 'your neighbour';
  if (trade.iReportedNoShow) return <p>No-show reported to the MakeCalgaryTalk team.</p>;
  if (!trade.canReportNoShow) return null;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="font-semibold underline">
        {other} didn’t come? Report a no-show
      </button>
    );
  }
  return (
    <div className="space-y-1.5 rounded-xl bg-panel p-2 text-[12.5px] text-ink">
      <p>
        <b>Report that {other} didn’t come?</b> Only the MakeCalgaryTalk team sees this.
      </p>
      <input
        value={text}
        maxLength={200}
        aria-label="What happened (optional)"
        placeholder="What happened? (optional)"
        onChange={(e) => setText(e.target.value)}
        className="min-h-9 w-full rounded-lg border border-line bg-chip px-2.5 text-base"
      />
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={() => setOpen(false)} className={`${btn} border border-line bg-chip text-ink`}>
          Back
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => reportNoShow(client, trade.id, text), () => showToast('Reported — thank you'))}
          className={`${btn} bg-accent text-on-accent`}
        >
          Report
        </button>
      </div>
    </div>
  );
}

/** After Done: who it went to, "Not me", and the optional review. */
function Done({ client, trade, busy, run }: { client: SupabaseClient; trade: Trade; busy: boolean; run: Run }) {
  const other = trade.withName ?? 'your neighbour';
  const done = DONE_LABEL[trade.listingKind].toLowerCase();
  const [noteOpen, setNoteOpen] = useState<'good' | 'problem' | null>(null);
  const [text, setText] = useState('');
  const send = (good: boolean) =>
    run(
      () => reviewTrade(client, trade.id, good, text),
      () => {
        setNoteOpen(null);
        showToast('Thanks for the review');
      },
    );
  return (
    <div className={`${card} border-emerald-500/35`} role="group" aria-label="Done">
      <p className="text-[13.5px] font-bold">✓ {trade.iGive ? `${DONE_LABEL[trade.listingKind]} to ${other}` : `${other} marked this as ${done} to you`}</p>
      {trade.canNotMe && (
        <p className="text-[12px] text-muted">
          Not you?{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => notMe(client, trade.id), () => showToast('Thanks — the listing is open again'))}
            className="font-semibold text-accent underline disabled:opacity-50"
          >
            Not me
          </button>
        </p>
      )}
      {trade.myReview ? (
        <p className="text-[12.5px]">
          You left {trade.myReview === 'good' ? '👍' : '😕'}
          {trade.myNote && trade.myReview === 'good' ? <span className="text-muted"> — “{trade.myNote}”</span> : null}
        </p>
      ) : trade.canReview ? (
        <div className="space-y-1.5">
          <p className="text-[12.5px]">How was trading with {other}? (optional{trade.reviewUntilLocal ? `, until ${trade.reviewUntilLocal}` : ''})</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" disabled={busy} aria-pressed={noteOpen === 'good'} onClick={() => setNoteOpen('good')} className={`${btn} bg-accent text-on-accent`}>
              👍 Good
            </button>
            <button type="button" disabled={busy} aria-pressed={noteOpen === 'problem'} onClick={() => setNoteOpen('problem')} className={`${btn} border border-line bg-panel text-ink`}>
              😕 Had a problem
            </button>
          </div>
          {noteOpen && (
            <div className="space-y-1">
              <div className="flex gap-1.5">
                <input
                  value={text}
                  maxLength={200}
                  aria-label={noteOpen === 'good' ? 'A short note (optional)' : 'What went wrong (optional)'}
                  placeholder={noteOpen === 'good' ? 'A short note (optional)' : 'What went wrong? (optional)'}
                  onChange={(e) => setText(e.target.value)}
                  className="min-h-9 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-base"
                />
                <button type="button" disabled={busy} onClick={() => void send(noteOpen === 'good')} className={`${btn} shrink-0 bg-accent text-on-accent`}>
                  Send
                </button>
              </div>
              <p className="text-[11px] text-muted">
                {noteOpen === 'good'
                  ? `Your note is shown on ${other}’s house, signed only with your community and the month.`
                  : `Only the MakeCalgaryTalk team sees this — never ${other}, not even as a count.`}
              </p>
            </div>
          )}
        </div>
      ) : null}
      {trade.reviewsRevealed && trade.theirReview && (
        <p className="rounded-lg bg-panel px-2.5 py-1.5 text-[12.5px]">
          {other}: <b>{trade.theirReview === 'good' ? '👍 Good' : '😕 Had a problem'}</b>
          {trade.theirNote && <span className="text-muted"> — “{trade.theirNote}”</span>}
        </p>
      )}
      {!trade.reviewsRevealed && trade.theyReviewed && trade.myReview && <p className="text-[11.5px] text-muted">{other} reviewed too — shown soon.</p>}
      {!trade.reviewsRevealed && trade.theyReviewed && !trade.myReview && (
        <p className="text-[11.5px] text-muted">{other} left a review. You’ll see it when you write yours, or in 7 days.</p>
      )}
    </div>
  );
}

function AppointmentForm({
  trade,
  spots,
  today,
  busy,
  onSubmit,
  onCancel,
}: {
  trade: Trade;
  spots: Spot[];
  today: string;
  busy: boolean;
  onSubmit: (a: { pickupKind: PickupKind; spotId: string | null; meetLocal: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const other = trade.withName ?? 'your neighbour';
  // The giver's own front door: only the giver chooses it; the other side may keep it while changing the time.
  const canPorch = trade.porchAllowed && (trade.iGive || trade.appointment?.pickupKind === 'porch');
  const canMeet = trade.meetAllowed || !canPorch;
  const first = trade.appointment?.pickupKind ?? (canMeet ? 'safe_spot' : 'porch');
  const [pickupKind, setPickupKind] = useState<PickupKind>(first === 'porch' && !canPorch ? 'safe_spot' : first);
  // Start from the current appointment's spot, then the listing's preferred spot, then the nearest.
  const startSpot = trade.appointment?.spot ?? trade.preferredSpot ?? null;
  const choices = startSpot && !spots.some((s) => s.id === startSpot.id) ? [startSpot, ...spots] : spots;
  const [spotId, setSpotId] = useState(startSpot?.id ?? spots[0]?.id ?? '');
  // The server suggests the next sensible time (never one already past); the client does no Calgary date math.
  const [day, setDay] = useState(trade.suggestDay ?? today);
  const [time, setTime] = useState(trade.suggestTime ?? '14:00');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const chosenSpot = spotId || choices[0]?.id || '';
    if (pickupKind === 'safe_spot' && !chosenSpot) {
      showToast('Choose a safe spot', 'error');
      return;
    }
    await onSubmit({ pickupKind, spotId: pickupKind === 'safe_spot' ? chosenSpot : null, meetLocal: `${day || today}T${time || '14:00'}` });
  };

  return (
    <form ref={formRef} onSubmit={submit} className={`${card} scroll-mt-2 border-line`} aria-label="Appointment">
      <p className="text-[13.5px] font-bold">📅 Time &amp; place</p>
      {(canPorch || canMeet) && (
        <div className={`grid gap-1.5 ${canPorch && canMeet ? 'grid-cols-2' : 'grid-cols-1'}`} role="group" aria-label="Place">
          {canMeet && (
            <button
              type="button"
              aria-pressed={pickupKind === 'safe_spot'}
              onClick={() => setPickupKind('safe_spot')}
              className={`min-h-9 rounded-xl px-2 text-xs font-semibold ${pickupKind === 'safe_spot' ? 'bg-accent text-on-accent' : 'bg-panel text-ink'}`}
            >
              Public safe spot
            </button>
          )}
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
      )}
      {trade.porchAllowed && !canPorch && <p className="text-[11px] text-muted">Front-door pickup is {other}’s choice, so suggest a public safe spot.</p>}
      {pickupKind === 'safe_spot' && choices.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-[11.5px] text-muted">Public police district lobbies (safest option)</legend>
          {choices.map((s) => (
            <label key={s.id} className="flex gap-2 rounded-lg px-1 py-0.5 text-[12.5px]">
              <input type="radio" name="appt-spot" value={s.id} checked={(spotId || choices[0]?.id) === s.id} onChange={() => setSpotId(s.id)} />
              <span>
                <b>{s.name}</b> <span className="text-muted">· {s.address}</span>
                {trade.preferredSpot?.id === s.id && <span className="ml-1 rounded bg-panel px-1 text-[10.5px] font-semibold">listing’s spot</span>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {pickupKind === 'porch' && (
        <p className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11.5px] text-emerald-900 dark:text-emerald-200">
          <b>Privacy first:</b> no address is sent now.{' '}
          {trade.iGive
            ? `Once ${other} OKs and you reserve it for them, you can share a one-time address.`
            : `Once you OK and it is reserved for you, ${other} shares a one-time address.`}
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
          Send to {other}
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
  const [text, setText] = useState(trade.pickupNote ?? '');
  const [mode, setMode] = useState<RevealMode>(trade.pickupNote ? trade.pickupRevealMode : '1h_before');
  const other = trade.withName ?? 'your neighbour';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await run(
      () => sharePickupAddress(client, trade.id, text, mode),
      async (updated) => {
        setEditing(false);
        showToast(mode === '1h_before' ? `Address saved — unlocks for ${other} 1 hour before pickup` : 'One-time pickup address shared (erased 24h after the trade ends)');
        await onAddressShared(updated, mode);
      },
    );
  };

  if (trade.listingState !== 'reserved_me') {
    return (
      <p className="rounded-xl bg-panel px-3 py-2 text-[12px] text-muted">
        {trade.iGive ? `Reserve it for ${other} to share your one-time address.` : `${other} shares a one-time address once it is reserved for you.`}
      </p>
    );
  }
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
  if (!trade.canShareAddress) {
    return <p className="rounded-xl bg-panel px-3 py-2 text-[12px] text-muted">Waiting for {other} to share the one-time pickup address…</p>;
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-emerald-500/35 bg-panel p-2.5">
      <p className="text-[11.5px] text-emerald-900 dark:text-emerald-200">
        Share your one-time pickup address with {other} (never saved to your profile, erased 24h after the trade ends).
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
        placeholder="e.g. 14 Mahogany Way SE — blue bin by the front door; cash under the mat"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-lg border border-line bg-chip px-2.5 py-1.5 text-base text-ink placeholder:text-muted"
      />
      <div className="flex gap-1.5">
        <button type="submit" disabled={busy || !text.trim()} className={`${btn} flex-1 bg-accent text-on-accent`}>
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
