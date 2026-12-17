import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast, useServerTime } from '../common';
import {
  cancelTrade,
  closeListing,
  confirmTrade,
  fetchListing,
  KIND_LABEL,
  markDone,
  priceLabel,
  propose,
  reportListing,
  reportNoShow,
  reviewTrade,
  trustLine,
  WARNING_TEXT,
  type ListingDetail,
  type Trade,
} from './market';
import { useMarket } from './store';

const STATUS_TEXT: Record<Trade['status'], string> = {
  proposed: 'Waiting for confirmation',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show reported',
};

/** One trade as I see it, with the next thing I can do. */
export function TradeCard({ client, trade, onChange }: { client: SupabaseClient; trade: Trade; onChange: (t: Trade) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const run = async (f: () => Promise<Trade>, done?: (t: Trade) => void) => {
    setBusy(true);
    try {
      const t = await f();
      onChange(t);
      done?.(t);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const t = trade;
  const live = t.status === 'proposed' || t.status === 'confirmed';
  const btn = 'min-h-10 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50';
  return (
    <article className="space-y-1.5 rounded-xl bg-chip px-3 py-2 text-[13px]">
      <p className="flex justify-between gap-2">
        <b>{t.listingTitle ?? 'Trade'}</b>
        <span className="text-muted">{STATUS_TEXT[t.status]}</span>
      </p>
      <p>
        With <b>{t.withName ?? 'a neighbour'}</b> · <span className="text-muted">{trustLine(t.withTrust)}</span>
      </p>
      {t.spot && (
        <p>
          {t.meetLocal} (Calgary time) at <b>{t.spot.name}</b>, {t.spot.address} <span className="text-muted">· {t.spot.hours}</span>
        </p>
      )}
      {live && (
        <div className="flex flex-wrap gap-1.5">
          {t.status === 'proposed' && t.role === 'owner' && (
            <button type="button" disabled={busy} onClick={() => void run(() => confirmTrade(client, t.id))} className={`${btn} bg-accent text-on-accent`}>
              Confirm time and place
            </button>
          )}
          {t.status === 'confirmed' && !t.iDone && (
            <button type="button" disabled={busy} onClick={() => void run(() => markDone(client, t.id))} className={`${btn} bg-accent text-on-accent`}>
              We met — mark done
            </button>
          )}
          {t.status === 'confirmed' && t.iDone && <span className="self-center text-muted">You marked it done; waiting for {t.withName ?? 'them'}.</span>}
          {t.status === 'confirmed' && !t.theyDone && (
            <button type="button" disabled={busy} onClick={() => void run(() => reportNoShow(client, t.id))} className={`${btn} bg-panel`}>
              They didn’t come
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void run(() => cancelTrade(client, t.id))} className={`${btn} bg-panel`}>
            Cancel
          </button>
        </div>
      )}
      {t.status === 'completed' && !t.iReviewed && (
        <div className="space-y-1.5">
          <label className="block">
            <span className="text-muted">How did it go? (optional note)</span>
            <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" />
          </label>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => reviewTrade(client, t.id, true, note), (r) => r.earned && showToast(`+${r.earned} Materials for a completed trade`, 'reward'))}
              className={`${btn} bg-accent text-on-accent`}
            >
              Good trade
            </button>
            <button type="button" disabled={busy} onClick={() => void run(() => reviewTrade(client, t.id, false, note))} className={`${btn} bg-panel`}>
              Not good
            </button>
          </div>
        </div>
      )}
      {t.status === 'completed' && t.iReviewed && <p className="text-muted">{t.theyReviewed ? 'Both reviewed. Thanks for trading safely!' : `Reviewed. Waiting for ${t.withName ?? 'them'} to review.`}</p>}
    </article>
  );
}

/** A listing: what it is, who offers it, scam warnings, the safe spots, and the trade. */
export function ListingSheet({ client, id, onSignIn, onClose }: { client: SupabaseClient; id: string; onSignIn?: () => void; onClose: () => void }) {
  const me = useMarket((s) => s.me);
  const reloadList = useMarket((s) => s.loadListings);
  const reloadTrades = useMarket((s) => s.loadTrades);
  const today = useServerTime((s) => s.value?.calgaryDay ?? '');
  const [d, setD] = useState<ListingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spot, setSpot] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('12:00');
  const [busy, setBusy] = useState(false);
  const [actionId] = useState(newActionId);
  const load = useCallback(() => {
    fetchListing(client, id)
      .then((x) => {
        setD(x);
        setSpot((s) => s || x.spots[0]?.id || '');
      })
      .catch((e) => setError(errorMessage(e)));
  }, [client, id]);
  useEffect(load, [load]);
  const changed = (t: Trade) => {
    setD((x) => (x ? { ...x, trades: x.trades.map((y) => (y.id === t.id ? t : y)) } : x));
    void reloadTrades(client);
    load();
  };
  const l = d?.listing;
  const canTrade = !!me?.signedIn && !!me.adult && !!l && !l.mine && l.status === 'open' && !d?.trades.some((t) => t.status === 'proposed' || t.status === 'confirmed');
  const send = async () => {
    if (!l || !spot || !day || !time) return;
    setBusy(true);
    try {
      // The typed Calgary date and time go to the server as they are; it turns them into an instant.
      await propose(client, { actionId, listingId: l.id, spotId: spot, meetLocal: `${day}T${time}` });
      showToast(`Sent to ${l.sellerName ?? 'the owner'}. They confirm the time and place.`);
      void reloadTrades(client);
      load();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet title={l ? l.title : 'Listing'} onClose={onClose}>
      {error && <p className="text-sm text-accent">{error}</p>}
      {!d && !error && <p className="text-sm text-muted">Loading…</p>}
      {l && d && (
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-[18px] font-bold">{priceLabel(l)}</p>
            <p className="text-muted">
              {KIND_LABEL[l.kind]} · {l.communityName} · {l.daysAgo === 0 ? 'today' : `${l.daysAgo} day${l.daysAgo === 1 ? '' : 's'} ago`}
            </p>
            {l.body && <p className="mt-1.5 whitespace-pre-wrap">{l.body}</p>}
          </div>
          <p>
            By <b>{l.sellerName ?? 'a neighbour'}</b>
            <span className="block text-[12.5px] text-muted">{trustLine(l.sellerTrust)}</span>
          </p>
          {l.warnings.map((w) => (
            <p key={w} className="rounded-xl border border-accent px-3 py-2 text-[13px]" role="alert">
              <b>Careful:</b> {WARNING_TEXT[w]}
            </p>
          ))}
          <p className="rounded-xl bg-chip px-3 py-2 text-[12.5px]">
            Meet in a public place in daylight, check the item before paying, and never pay in advance. MakeCalgaryTalk is not a party to trades.
          </p>
          {d.trades.length > 0 && (
            <section className="space-y-1.5" aria-label="Trades">
              <h3 className="font-bold">{l.mine ? 'Requests' : 'Your trade'}</h3>
              {d.trades.map((t) => (
                <TradeCard key={t.id} client={client} trade={t} onChange={changed} />
              ))}
            </section>
          )}
          {canTrade && (
            <section className="space-y-2" aria-label="Propose a meeting">
              <h3 className="font-bold">Propose a safe place and time</h3>
              <fieldset className="space-y-1">
                <legend className="text-[12.5px] text-muted">Safe exchange spots near {l.communityName}: public police district lobbies.</legend>
                {d.spots.map((s) => (
                  <label key={s.id} className="flex gap-2 rounded-lg px-1 py-1">
                    <input type="radio" name="spot" value={s.id} checked={spot === s.id} onChange={() => setSpot(s.id)} />
                    <span>
                      <b>{s.name}</b>
                      <span className="block text-[12px] text-muted">
                        {s.address} · {s.hours}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="flex gap-2">
                <label className="flex-1">
                  <span className="text-[12.5px] text-muted">Day (Calgary)</span>
                  <input type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" />
                </label>
                <label className="w-32">
                  <span className="text-[12.5px] text-muted">Time</span>
                  <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" />
                </label>
              </div>
              <button type="button" disabled={busy || !spot || !day} onClick={() => void send()} className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50">
                Send request
              </button>
            </section>
          )}
          {!l.mine && me?.signedIn && !me.adult && <p className="text-muted">Confirm you are 18+ on the Market tab to trade.</p>}
          {!me?.signedIn && (
            <div className="space-y-2 rounded-xl border border-line bg-chip p-3">
              <p className="text-sm text-muted">Sign in to propose a safe exchange time and place.</p>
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
          <div className="flex flex-wrap gap-1.5 pt-1">
            {l.mine && l.status === 'open' && (
              <button
                type="button"
                onClick={() =>
                  void closeListing(client, l.id)
                    .then(() => {
                      showToast('Listing closed.');
                      void reloadList(client);
                      onClose();
                    })
                    .catch((e) => showToast(errorMessage(e), 'error'))
                }
                className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold"
              >
                Close listing
              </button>
            )}
            {!l.mine && me?.signedIn && (
              <button
                type="button"
                onClick={() =>
                  void reportListing(client, l.id, 'Reported from the listing')
                    .then(() => showToast('Thanks — the listing was reported.'))
                    .catch((e) => showToast(errorMessage(e), 'error'))
                }
                className="min-h-9 rounded-full bg-chip px-3 text-[13px] font-semibold"
              >
                Report
              </button>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
