import { useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { newActionId, showToast } from '../common';
import {
  completeListing,
  dealLine,
  DONE_LABEL,
  endChat,
  keepReserved,
  looksPrivate,
  markPickedUp,
  releaseReservation,
  reportNoShow,
  reserveFor,
  reviewTrade,
  sendTradeMessage,
  sharePickupAddress,
  soldPrice,
  watchListing,
  type Trade,
} from './market';
import { SoldPriceField } from './SoldPriceField';

type Run = (work: () => Promise<Trade>, done?: (t: Trade) => void | Promise<void>) => Promise<void>;
export type DealPanel = 'menu' | 'sendAddress' | 'address' | 'review' | 'done' | 'release' | 'end' | 'noShow' | 'notYet' | 'received';

interface DealBarProps {
  client: SupabaseClient;
  trade: Trade;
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
  sendAddress: '🏠 Send your address',
  address: '🏠 Pickup address',
  review: 'Review',
  done: 'Mark it done',
  release: 'Cancel reservation',
  end: 'End chat',
  noShow: 'Report a no-show',
  notYet: 'Not yet',
  received: '✓ I received the item',
};

/**
 * The deal strip in the chat's bottom group (requirement v2.23 §13.3), right above the quick-reply chips and
 * the message box: where the trade is, the next step's button and More. Panels open right above it. Times
 * and places are agreed in the chat. Every rule is checked on the server.
 */
export function DealBar({ client, trade, busy, run, panel, setPanel }: DealBarProps) {
  const [watchChoice, setWatching] = useState<boolean | null>(null);
  const watching = watchChoice ?? trade.watching;
  const [soldFor, setSoldFor] = useState('');
  const [endWhy, setEndWhy] = useState<'gone' | 'stop'>('stop');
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
    act(async () => (await completeListing(client, trade.listingId, trade.id, soldPrice(soldFor).cents)).trade ?? trade, `${done} — ${other} can leave you a review`);
  const gotIt = () => act(() => markPickedUp(client, trade.id), `Thanks — ${other} is asked to mark it done`);
  const canGotIt = !trade.iGive && reserved && !trade.pickedUp;

  // The next step: at most two buttons.
  let buttons: { label: string; onClick: () => void; main?: boolean }[] = [];
  if (trade.status === 'done') {
    if (trade.canReview) buttons = [{ label: 'Review', onClick: () => open('review'), main: true }];
  } else if (live && trade.iGive) {
    if (trade.prompt === 'sold_check' && trade.canComplete) {
      buttons = [
        { label: `✓ ${done}`, onClick: () => open('done'), main: true },
        { label: 'Not yet', onClick: () => open('notYet') },
      ];
    } else if (trade.prompt === 'picked_up' && trade.canComplete) {
      buttons = [{ label: `✓ ${done}`, onClick: () => open('done'), main: true }];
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
    } else if (reserved) {
      // The receiver (v2.27): the address while reserved; "Did you get the item?" only a day after reserving.
      const asked = canGotIt && trade.prompt === 'received_check';
      if (trade.pickupNote) buttons.push({ label: '🏠 See address', onClick: () => open('address'), main: !asked });
      if (asked) buttons.push({ label: '✓ Yes, I received it', onClick: () => open('received'), main: true });
    }
  }

  // More: everything that is not the next step. Labels never carry a name (names can be 24 characters);
  // a short grey hint explains the less obvious ones, and the confirm panels name the person.
  const items: { label: string; hint?: string; onClick: () => void; danger?: boolean }[] = [];
  const noShow = { label: 'Report a no-show', hint: 'Only the MakeCalgaryTalk team sees it', onClick: () => open('noShow') };
  if (live) {
    if (trade.iGive && trade.addressSent && trade.canShareAddress) items.push({ label: '🏠 Change the address', onClick: () => open('sendAddress') });
    if (trade.iGive && trade.canComplete && !buttons.some((b) => b.label.startsWith('✓'))) items.push({ label: `✓ Mark as ${done.toLowerCase()}`, onClick: () => open('done') });
    if (canGotIt && trade.prompt !== 'received_check') items.push({ label: '✓ I received the item', hint: 'Tap once you have it', onClick: () => open('received') });
    if (trade.canRelease) items.push({ label: 'Cancel reservation', hint: 'The listing opens for others; the chat goes on', onClick: () => open('release') });
    if (trade.canReportNoShow) items.push(noShow);
    items.push({ label: 'End chat', onClick: () => open('end'), danger: true });
  } else if (trade.status === 'done') {
    if (trade.canReportNoShow) items.push(noShow);
  }

  // A full-width strip, set apart from the composer below (v2.22): tinted, with a left accent line.
  const pair = buttons.length > 1;
  const more = (items.length > 0 || line.info.length > 0) && (
    <button
      type="button"
      aria-label="More trade options"
      aria-expanded={panel === 'menu'}
      onClick={() => open('menu')}
      className={`${secondary} whitespace-nowrap ${pair ? 'order-2 sm:order-3' : ''}`}
    >
      {panel === 'menu' ? 'Close ▾' : 'More ▴'}
    </button>
  );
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
                  {i.hint && <span className="block text-[11px] font-normal text-muted">{i.hint}</span>}
                </button>
              ))}
            </div>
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
              yesDisabled={!soldPrice(soldFor).ok}
            >
              {trade.listingKind === 'sell' && <SoldPriceField value={soldFor} onChange={setSoldFor} />}
            </Confirm>
          )}
          {panel === 'received' && (
            <Confirm
              text={`Tell ${other} you received the item? ${other} is asked to mark it ${done.toLowerCase()}.${trade.listingKind === 'sell' ? ' Pay only once you have it.' : ''}`}
              yes="Yes, I received it"
              busy={busy}
              onNo={() => setPanel(null)}
              onYes={() => void gotIt()}
            />
          )}
          {panel === 'notYet' && (
            <div className="space-y-1.5">
              <p>
                Keep it reserved for {other} — we ask again in 2 days. Or cancel the reservation to open it for other neighbours
                {trade.addressSent ? ' (your address is removed)' : ''}.
              </p>
              <div className="flex flex-wrap justify-end gap-1.5">
                <button type="button" onClick={() => setPanel('release')} className={secondary}>
                  Cancel reservation
                </button>
                <button type="button" disabled={busy} onClick={() => void act(() => keepReserved(client, trade.id), `Still reserved for ${other}`)} className={primary}>
                  Keep it reserved
                </button>
              </div>
            </div>
          )}
          {panel === 'release' && (
            <Confirm
              text={
                trade.iGive
                  ? `Cancel the reservation for ${other}? ${other} is told${trade.addressSent ? ' and your address is removed' : ''}. The listing opens for other neighbours, and you can keep chatting.`
                  : `Cancel your reservation? ${other} is told and the listing opens for other neighbours. You can keep chatting.`
              }
              yes="Cancel reservation"
              busy={busy}
              onNo={() => setPanel(null)}
              onYes={() => void act(() => releaseReservation(client, trade.id), `Reservation cancelled — ${other} is told`)}
            />
          )}
          {panel === 'end' && (
            <div className="space-y-1.5" role="group" aria-label="Confirm">
              {trade.iGive ? (
                <fieldset className="space-y-1">
                  <legend className="mb-0.5">Why?</legend>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="end-why" checked={endWhy === 'gone'} onChange={() => setEndWhy('gone')} />
                    It’s no longer available
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="end-why" checked={endWhy === 'stop'} onChange={() => setEndWhy('stop')} />
                    Just end this chat
                  </label>
                </fieldset>
              ) : null}
              <p>
                End this chat? {other} is told{trade.iGive && endWhy === 'gone' ? ' it is no longer available' : ''}.
                {reserved ? ' The reservation ends and the listing opens again.' : ''}
              </p>
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setPanel(null)} className={secondary}>
                  Back
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      if (trade.iGive && endWhy === 'gone') {
                        await sendTradeMessage(client, { actionId: newActionId(), tradeId: trade.id, body: 'Sorry, this is no longer available.' });
                        return endChat(client, trade.id, 'not_available');
                      }
                      return endChat(client, trade.id);
                    }, `Chat ended — ${other} is told`)
                  }
                  className={primary}
                >
                  End chat
                </button>
              </div>
            </div>
          )}
          {panel === 'noShow' && <NoShowForm trade={trade} busy={busy} onCancel={() => setPanel(null)} onSend={(text) => act(() => reportNoShow(client, trade.id, text), 'Reported — thank you')} />}
        </div>
      )}
      <div className={`-mx-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-l-[3px] border-b-line ${tone} ${panel ? '' : '-mt-2'} px-3 py-1.5`}>
        {/* The sentence keeps at least ~11rem; on a narrow phone the buttons move to the line below. */}
        <p className={`line-clamp-2 min-w-[11rem] flex-1 text-[12.5px] text-muted [overflow-wrap:anywhere] ${pair ? 'order-1' : ''}`} title={text}>
          {line.attention && <span className="mr-1 inline-block size-2 rounded-full bg-accent align-middle" aria-hidden="true" />}
          <b className="text-ink">{line.title}</b>
          {line.sub && <span> · {line.sub}</span>}
        </p>
        {/* Two next-step buttons do not fit beside the title on a phone: there More stays on the title's line
            and the two buttons get their own line (v2.26); from sm up everything is one line. */}
        {/* With one button, More stays right beside it. */}
        <div className={`flex justify-end gap-1.5 ${pair ? 'order-3 basis-full sm:order-2 sm:basis-auto' : 'ml-auto'}`}>
          {buttons.map((b) => (
            <button key={b.label} type="button" disabled={busy} onClick={b.onClick} className={`${b.main ? primary : secondary} whitespace-nowrap`}>
              {b.label}
            </button>
          ))}
          {!pair && more}
        </div>
        {pair && more}
      </div>
    </div>
  );
}

interface ConfirmProps {
  text: string;
  yes: string;
  busy: boolean;
  onNo: () => void;
  onYes: () => void;
  yesDisabled?: boolean;
  /** An optional field between the question and the buttons. */
  children?: ReactNode;
}

function Confirm({ text, yes, busy, onNo, onYes, yesDisabled = false, children }: ConfirmProps) {
  return (
    <div className="space-y-1.5" role="group" aria-label="Confirm">
      <p>{text}</p>
      {children}
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={onNo} className={secondary}>
          Back
        </button>
        <button type="button" disabled={busy || yesDisabled} onClick={onYes} className={primary}>
          {yes}
        </button>
      </div>
    </div>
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
          {kind === 'good' && looksPrivate(text) ? (
            <p className="text-[11px] font-semibold text-accent" role="status">
              This looks like an address, phone number or email, so the note stays private (not shown on their house).
            </p>
          ) : (
            <p className="text-[11px] text-muted">
              {kind === 'good'
                ? 'Your note is shown on their house, signed only with your community and the month.'
                : 'Only the MakeCalgaryTalk team sees this — never them, not even as a count.'}
            </p>
          )}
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
