import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { newActionId, showToast } from '../common';
import {
  cancelAppointment,
  completeListing,
  dealLine,
  didntHappen,
  DONE_LABEL,
  endChat,
  keepReserved,
  markPickedUp,
  notMe,
  placeLabel,
  proposeAppointment,
  releaseReservation,
  reportNoShow,
  reserveFor,
  reviewTrade,
  sendTradeMessage,
  sharePickupAddress,
  watchListing,
  type PickupKind,
  type Trade,
} from './market';

type Run = (work: () => Promise<Trade>, done?: (t: Trade) => void | Promise<void>) => Promise<void>;
export type DealPanel = 'menu' | 'time' | 'sendAddress' | 'address' | 'review' | 'done' | 'release' | 'end' | 'unavailable' | 'noShow' | 'notYet';

interface DealBarProps {
  client: SupabaseClient;
  trade: Trade;
  /** Today's Calgary day from the server (YYYY-MM-DD). */
  today: string;
  busy: boolean;
  run: Run;
  /** The open panel (More, a form, a confirm), owned by the chat so the composer can close it. */
  panel: DealPanel | null;
  setPanel: (p: DealPanel | null) => void;
}

const btn = 'min-h-9 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50';
const primary = `${btn} bg-accent text-on-accent`;
const secondary = `${btn} border border-line bg-panel text-ink`;
const menuItem = 'block w-full rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-ink hover:bg-chip disabled:opacity-50';

const PANEL_TITLE: Record<DealPanel, string> = {
  menu: 'More',
  time: '📅 Reminder time',
  sendAddress: '🏠 Send your address',
  address: '🏠 Pickup address',
  review: 'Review',
  done: 'Mark it done',
  release: 'End the reservation',
  end: 'End chat',
  unavailable: 'Not available',
  noShow: 'Report a no-show',
  notYet: 'Not yet',
};

/**
 * The deal line in the chat's bottom group (requirement v2.21 §13.3), right above the quick-reply chips and
 * the message box: where the trade is, the next step's button and More. Panels open right above it. The
 * chat above shows messages only. Every rule is checked on the server.
 */
export function DealBar({ client, trade, today, busy, run, panel, setPanel }: DealBarProps) {
  const [watchChoice, setWatching] = useState<boolean | null>(null);
  const watching = watchChoice ?? trade.watching;
  const other = trade.withName ?? 'your neighbour';
  const done = DONE_LABEL[trade.listingKind];
  const line = dealLine(trade);
  const live = trade.status === 'live';
  const reserved = trade.listingState === 'reserved_me';

  const open = (p: DealPanel) => setPanel(panel === p ? null : p);
  const act = (work: () => Promise<Trade>, toast: string) =>
    run(work, () => {
      setPanel(null);
      showToast(toast);
    });
  const complete = () =>
    act(async () => (await completeListing(client, trade.listingId, trade.id)).trade ?? trade, `${done} — ${other} can leave you a review`);
  const canPickUp = !trade.iGive && reserved && trade.homeAllowed && !trade.pickedUp && (trade.pickupNote !== null || trade.appointment?.pickupKind === 'home');

  // The next step: at most two buttons.
  let buttons: { label: string; onClick: () => void; main?: boolean }[] = [];
  if (trade.status === 'done') {
    if (trade.canReview) buttons = [{ label: 'Review', onClick: () => open('review'), main: true }];
  } else if (live && trade.iGive) {
    if (trade.prompt === 'after_meet' && trade.canComplete) {
      buttons = [
        { label: `✓ ${done}`, onClick: () => void complete(), main: true },
        { label: 'Not yet', onClick: () => open('notYet') },
      ];
    } else if (trade.prompt === 'picked_up' && trade.canComplete) {
      buttons = [{ label: `✓ ${done}`, onClick: () => void complete(), main: true }];
    } else if (trade.prompt === 'still_reserved') {
      buttons = [
        { label: 'Keep', onClick: () => void act(() => keepReserved(client, trade.id), `Still reserved for ${other}`), main: true },
        { label: 'Open again', onClick: () => open('release') },
      ];
    } else if (reserved && trade.canShareAddress && !trade.addressSent) {
      buttons = [{ label: '🏠 Send address', onClick: () => open('sendAddress'), main: true }];
    } else if (reserved && trade.canComplete) {
      buttons = [{ label: `✓ ${done}`, onClick: () => open('done'), main: true }];
    } else if (trade.canReserve) {
      buttons = [{ label: 'Reserve', onClick: () => void act(() => reserveFor(client, trade.id), `Reserved for ${other}`), main: true }];
    }
  } else if (live) {
    if (trade.listingState === 'reserved_other') {
      buttons = [
        {
          label: watching ? '🔔 On' : '🔔 Tell me',
          onClick: () =>
            void watchListing(client, trade.listingId, !watching)
              .then((w) => {
                setWatching(w);
                showToast(w ? 'We’ll tell you if it’s available again' : 'OK — no notice');
              })
              .catch((e) => showToast(e instanceof Error ? e.message : 'Could not save', 'error')),
        },
      ];
    } else if (reserved && trade.pickupNote) {
      buttons = [{ label: '🏠 Address', onClick: () => open('address'), main: true }];
    }
  }

  // More: everything that is not the next step.
  const items: { label: string; onClick: () => void; danger?: boolean }[] = [];
  if (live) {
    if (trade.canPropose) items.push({ label: trade.appointment ? '📅 Change reminder time' : '📅 Set a reminder time', onClick: () => open('time') });
    if (trade.canPropose && trade.appointment) {
      items.push({ label: 'Remove reminder time', onClick: () => void act(() => cancelAppointment(client, trade.id), `Reminder time removed — ${other} is told`) });
    }
    if (trade.iGive && trade.addressSent && trade.canShareAddress) items.push({ label: '🏠 Change the address', onClick: () => open('sendAddress') });
    if (trade.iGive && trade.canComplete && !buttons.some((b) => b.label.startsWith('✓'))) {
      items.push({ label: `✓ ${done} to ${other}`, onClick: () => open('done') });
    }
    if (canPickUp) items.push({ label: 'I picked it up', onClick: () => void act(() => markPickedUp(client, trade.id), `Thanks — ${other} will mark it done`) });
    if (trade.canRelease) items.push({ label: trade.iGive ? 'Open it again (end the reservation)' : 'I can’t make it (end the reservation)', onClick: () => open('release') });
    if (trade.canReportNoShow) items.push({ label: `${other} didn’t come? Report a no-show`, onClick: () => open('noShow') });
    if (trade.iGive && !trade.withLeft) items.push({ label: 'Not available — end this chat', onClick: () => open('unavailable'), danger: true });
    items.push({ label: 'End chat', onClick: () => open('end'), danger: true });
  } else if (trade.status === 'done') {
    if (trade.canNotMe) items.push({ label: 'Not me — I didn’t get it', onClick: () => void act(() => notMe(client, trade.id), 'Thanks — the listing is open again') });
    if (trade.canReportNoShow) items.push({ label: `${other} didn’t come? Report a no-show`, onClick: () => open('noShow') });
  }

  // A full-width strip, set apart from the composer below (v2.22): tinted, with a left accent line.
  const tone = line.attention ? 'border-l-accent bg-accent/10' : 'border-l-accent/40 bg-chip';
  const text = line.sub ? `${line.title} · ${line.sub}` : line.title;
  return (
    <div className="space-y-1.5" role="region" aria-label="Deal">
      {panel && (
        <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-line bg-panel-solid p-2.5 text-[12.5px] shadow-md [overflow-wrap:anywhere]">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[12.5px] font-bold text-ink">{PANEL_TITLE[panel]}</p>
            <button type="button" aria-label="Close" onClick={() => setPanel(null)} className="grid size-7 place-items-center rounded-full text-muted hover:bg-chip">
              ✕
            </button>
          </div>
          {panel === 'menu' && line.info.length > 0 && (
            <div className={`space-y-0.5 text-[12px] text-muted ${items.length > 0 ? 'mb-1.5 border-b border-line/70 pb-1.5' : ''}`}>
              {line.info.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </div>
          )}
          {panel === 'menu' && items.length > 0 && (
            <div role="menu" aria-label="Trade options">
              {items.map((i) => (
                <button key={i.label} type="button" role="menuitem" disabled={busy} onClick={i.onClick} className={`${menuItem} ${i.danger ? 'text-accent' : ''}`}>
                  {i.label}
                </button>
              ))}
            </div>
          )}
          {panel === 'time' && (
            <TimeForm
              trade={trade}
              today={today}
              busy={busy}
              onCancel={() => setPanel(null)}
              onSubmit={(a) => act(() => proposeAppointment(client, { tradeId: trade.id, ...a }), `Reminder set — ${other} sees it too`)}
            />
          )}
          {panel === 'sendAddress' && (
            <AddressForm
              trade={trade}
              busy={busy}
              onCancel={() => setPanel(null)}
              onSubmit={(note) => act(() => sharePickupAddress(client, trade.id, note), `Address sent to ${other}`)}
            />
          )}
          {panel === 'address' && trade.pickupNote && (
            <div className="space-y-1.5">
              <p className="whitespace-pre-wrap rounded-lg bg-chip px-2.5 py-2 text-[13px] font-medium text-ink">{trade.pickupNote}</p>
              <p className="text-[11px] text-muted">
                {trade.addressUntilLocal
                  ? `Removed ${trade.addressUntilLocal} (Calgary time), or as soon as the reservation ends.`
                  : 'Removed 24 hours after the trade.'}
              </p>
              {canPickUp && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act(() => markPickedUp(client, trade.id), `Thanks — ${other} will mark it done`)}
                  className={primary}
                >
                  I picked it up
                </button>
              )}
            </div>
          )}
          {panel === 'review' && <ReviewForm trade={trade} busy={busy} onSend={(good, text) => act(() => reviewTrade(client, trade.id, good, text), 'Thanks for the review')} />}
          {panel === 'done' && (
            <Confirm
              text={`Mark it as ${done.toLowerCase()} to ${other}? The listing leaves Browse and other chats end. ${other} can leave you a review.`}
              yes={`Yes, ${done.toLowerCase()}`}
              busy={busy}
              onNo={() => setPanel(null)}
              onYes={() => void complete()}
            />
          )}
          {panel === 'notYet' && (
            <div className="space-y-1.5">
              <p>
                Keep it reserved for {other} and set a new time, or open it again for other neighbours
                {trade.addressSent ? ' (your address is removed)' : ''}.
              </p>
              <div className="flex flex-wrap justify-end gap-1.5">
                <button type="button" onClick={() => setPanel('time')} className={secondary}>
                  New time
                </button>
                <button type="button" disabled={busy} onClick={() => void act(() => didntHappen(client, trade.id), 'The listing is open again')} className={primary}>
                  Open it again
                </button>
              </div>
            </div>
          )}
          {panel === 'release' && (
            <Confirm
              text={
                trade.iGive
                  ? `Open it again? The reservation for ${other} ends${trade.appointment ? ', the reminder time goes' : ''}${trade.addressSent ? ' and your address is removed' : ''}. ${other} is told.`
                  : `Can’t make it? Your reservation ends and ${other}’s listing opens for other neighbours. ${other} is told.`
              }
              yes={trade.iGive ? 'Open it again' : 'End my reservation'}
              busy={busy}
              onNo={() => setPanel(null)}
              onYes={() => void act(() => releaseReservation(client, trade.id), trade.iGive ? `Open again — ${other} is told` : `${other} is told you can’t make it`)}
            />
          )}
          {panel === 'end' && (
            <Confirm
              text={`End this chat? ${other} is told.${reserved ? ' The reservation ends and the listing opens again.' : ''}`}
              yes="Yes, end it"
              busy={busy}
              onNo={() => setPanel(null)}
              onYes={() => void act(() => endChat(client, trade.id), `Chat ended — ${other} is told`)}
            />
          )}
          {panel === 'unavailable' && (
            <Confirm
              text={`End this chat? ${other} is told it is no longer available.`}
              yes="Yes, end it"
              busy={busy}
              onNo={() => setPanel(null)}
              onYes={() =>
                void act(async () => {
                  await sendTradeMessage(client, { actionId: newActionId(), tradeId: trade.id, body: 'Sorry, this is no longer available.' });
                  return endChat(client, trade.id, 'not_available');
                }, 'Chat ended')
              }
            />
          )}
          {panel === 'noShow' && <NoShowForm trade={trade} busy={busy} onCancel={() => setPanel(null)} onSend={(text) => act(() => reportNoShow(client, trade.id, text), 'Reported — thank you')} />}
        </div>
      )}
      <div className={`-mx-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-l-[3px] border-b-line ${tone} ${panel ? '' : '-mt-2'} px-3 py-1.5`}>
        {/* The sentence keeps at least ~11rem; on a narrow phone the buttons move to the line below. */}
        <p className="line-clamp-2 min-w-[11rem] flex-1 text-[12.5px] text-muted [overflow-wrap:anywhere]" title={text}>
          {line.attention && <span className="mr-1 inline-block size-2 rounded-full bg-accent align-middle" aria-hidden="true" />}
          <b className="text-ink">{line.title}</b>
          {line.sub && <span> · {line.sub}</span>}
        </p>
        <div className="ml-auto flex shrink-0 gap-1.5">
          {buttons.map((b) => (
            <button key={b.label} type="button" disabled={busy} onClick={b.onClick} className={`${b.main ? primary : secondary} whitespace-nowrap`}>
              {b.label}
            </button>
          ))}
          {(items.length > 0 || line.info.length > 0) && (
            <button
              type="button"
              aria-label="More trade options"
              aria-expanded={panel === 'menu'}
              onClick={() => open('menu')}
              className={`${secondary} whitespace-nowrap`}
            >
              {panel === 'menu' ? 'Close ▾' : 'More ▴'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Confirm({ text, yes, busy, onNo, onYes }: { text: string; yes: string; busy: boolean; onNo: () => void; onYes: () => void }) {
  return (
    <div className="space-y-1.5" role="group" aria-label="Confirm">
      <p>{text}</p>
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={onNo} className={secondary}>
          Back
        </button>
        <button type="button" disabled={busy} onClick={onYes} className={primary}>
          {yes}
        </button>
      </div>
    </div>
  );
}

function TimeForm({
  trade,
  today,
  busy,
  onSubmit,
  onCancel,
}: {
  trade: Trade;
  today: string;
  busy: boolean;
  onSubmit: (a: { pickupKind: PickupKind; place: string | null; meetLocal: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const canHome = trade.homeAllowed;
  const canMeet = trade.meetAllowed || !canHome;
  const first = trade.appointment?.pickupKind ?? (canHome ? 'home' : 'meet');
  const [pickupKind, setPickupKind] = useState<PickupKind>(first === 'home' && !canHome ? 'meet' : first);
  const [place, setPlace] = useState(trade.appointment?.place ?? '');
  // The server suggests the next sensible time (never one already past); the client does no Calgary date math.
  const [day, setDay] = useState(trade.suggestDay ?? today);
  const [time, setTime] = useState(trade.suggestTime ?? '14:00');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => formRef.current?.querySelector('input')?.focus({ preventScroll: true }), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const typed = place.trim().replace(/\s+/g, ' ');
    if (pickupKind === 'meet' && typed.length < 2) {
      showToast('Type where you will meet', 'error');
      return;
    }
    await onSubmit({ pickupKind, place: pickupKind === 'meet' ? typed : null, meetLocal: `${day || today}T${time || '14:00'}` });
  };
  const chip = (on: boolean) => `min-h-9 rounded-xl px-2 text-xs font-semibold ${on ? 'bg-accent text-on-accent' : 'bg-chip text-ink'}`;
  return (
    <form ref={formRef} onSubmit={submit} className="space-y-2" aria-label="Reminder time">
      <p className="text-[11.5px] text-muted">For reminders only — you both get one the day before and 1 hour before. Either of you can change it.</p>
      {canHome && canMeet && (
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Place">
          <button type="button" aria-pressed={pickupKind === 'home'} onClick={() => setPickupKind('home')} className={chip(pickupKind === 'home')}>
            🏠 {placeLabel(trade)}
          </button>
          <button type="button" aria-pressed={pickupKind === 'meet'} onClick={() => setPickupKind('meet')} className={chip(pickupKind === 'meet')}>
            📍 Somewhere else
          </button>
        </div>
      )}
      {canHome && !canMeet && <p>🏠 {placeLabel(trade)}</p>}
      {pickupKind === 'meet' && (
        <label className="block">
          <span className="text-[11.5px] text-muted">Where</span>
          <input
            value={place}
            maxLength={80}
            onChange={(e) => setPlace(e.target.value)}
            placeholder="e.g. Sobeys parking lot, Auburn Bay"
            className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-chip px-2 text-base text-ink placeholder:text-muted"
          />
          <span className="mt-0.5 block text-[11px] text-muted">
            A public place — not a home address. For bigger amounts, a Calgary Police district office lobby is a good public place.
          </span>
        </label>
      )}
      <div className="flex flex-col gap-2 min-[360px]:flex-row">
        <label className="min-w-0 flex-1">
          <span className="text-[11.5px] text-muted">Day (Calgary)</span>
          <input
            type="date"
            min={today}
            value={day || today}
            onChange={(e) => setDay(e.target.value)}
            className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-chip px-2 text-base text-ink"
          />
        </label>
        <label className="min-[360px]:w-32 min-[360px]:shrink-0">
          <span className="text-[11.5px] text-muted">Time</span>
          <input
            type="time"
            step={900}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="mt-0.5 block min-h-10 w-full rounded-lg border border-line bg-chip px-2 text-base text-ink"
          />
        </label>
      </div>
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={onCancel} className={secondary}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={primary}>
          Save time
        </button>
      </div>
    </form>
  );
}

function AddressForm({ trade, busy, onSubmit, onCancel }: { trade: Trade; busy: boolean; onSubmit: (note: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(trade.pickupNote ?? '');
  const other = trade.withName ?? 'your neighbour';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) void onSubmit(text);
      }}
      className="space-y-2"
      aria-label="Send address"
    >
      <p className="text-[11.5px] text-emerald-900 dark:text-emerald-200">
        Only {other} sees it, at once. It is removed 48 hours after you send it, or as soon as the reservation ends — but once {other} has seen it, it
        can’t be taken back.
      </p>
      <textarea
        rows={2}
        maxLength={300}
        aria-label="Pickup address"
        placeholder="e.g. 14 Mahogany Way SE — blue bin by the garage"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-lg border border-line bg-chip px-2.5 py-1.5 text-base text-ink placeholder:text-muted"
      />
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={onCancel} className={secondary}>
          Cancel
        </button>
        <button type="submit" disabled={busy || !text.trim()} className={primary}>
          Send
        </button>
      </div>
    </form>
  );
}

function ReviewForm({ trade, busy, onSend }: { trade: Trade; busy: boolean; onSend: (good: boolean, text: string) => Promise<void> }) {
  const [kind, setKind] = useState<'good' | 'problem' | null>(null);
  const [text, setText] = useState('');
  const other = trade.withName ?? 'your neighbour';
  return (
    <div className="space-y-1.5" role="group" aria-label="Review">
      <p>How was trading with {other}? (optional{trade.reviewUntilLocal ? `, until ${trade.reviewUntilLocal}` : ''})</p>
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" disabled={busy} aria-pressed={kind === 'good'} onClick={() => setKind('good')} className={kind === 'good' ? primary : secondary}>
          👍 Good
        </button>
        <button type="button" disabled={busy} aria-pressed={kind === 'problem'} onClick={() => setKind('problem')} className={kind === 'problem' ? primary : secondary}>
          😕 Had a problem
        </button>
      </div>
      {kind && (
        <div className="space-y-1">
          <div className="flex gap-1.5">
            <input
              value={text}
              maxLength={200}
              aria-label={kind === 'good' ? 'A short note (optional)' : 'What went wrong (optional)'}
              placeholder={kind === 'good' ? 'A short note (optional)' : 'What went wrong? (optional)'}
              onChange={(e) => setText(e.target.value)}
              className="min-h-9 min-w-0 flex-1 rounded-lg border border-line bg-chip px-2.5 text-base"
            />
            <button type="button" disabled={busy} onClick={() => void onSend(kind === 'good', text)} className={`${primary} shrink-0`}>
              Send
            </button>
          </div>
          <p className="text-[11px] text-muted">
            {kind === 'good'
              ? `Your note is shown on ${other}’s house, signed only with your community and the month.`
              : `Only the MakeCalgaryTalk team sees this — never ${other}, not even as a count.`}
          </p>
        </div>
      )}
      {!trade.reviewsRevealed && trade.theyReviewed && <p className="text-[11px] text-muted">{other} left a review. You’ll see it when you write yours, or in 7 days.</p>}
    </div>
  );
}

function NoShowForm({ trade, busy, onSend, onCancel }: { trade: Trade; busy: boolean; onSend: (text: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState('');
  const other = trade.withName ?? 'your neighbour';
  return (
    <div className="space-y-1.5" role="group" aria-label="Report a no-show">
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
        <button type="button" onClick={onCancel} className={secondary}>
          Back
        </button>
        <button type="button" disabled={busy} onClick={() => void onSend(text)} className={primary}>
          Report
        </button>
      </div>
    </div>
  );
}
