import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, showToast } from '../common';
import { fetchMonument, PRODUCT_PERKS, priceText, setMonument, startCheckout, type Product } from './payments';
import { usePayments } from './store';

const btn = 'min-h-10 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-50';

/** "Server costs N% covered this month" (requirement §17), public. */
export function CoveredBar({ percent, month }: { percent: number; month: string }) {
  return (
    <div>
      <p className="mb-1 text-[12.5px]">
        Server costs <b>{percent}%</b> covered{month ? ` in ${month}` : ' this month'}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-chip" role="progressbar" aria-label="Server costs covered" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <i className="block h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function MonumentSheet({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const [names, setNames] = useState<{ name: string; since: string }[] | null>(null);
  useEffect(() => {
    fetchMonument(client)
      .then(setNames)
      .catch(() => setNames([]));
  }, [client]);
  return (
    <BottomSheet title="Supporters’ Monument" onClose={onClose}>
      <p className="mb-2 text-[13px] text-muted">Residents who keep the town running and chose to be named here.</p>
      {names === null && <p className="text-muted">Loading…</p>}
      {names?.length === 0 && <p className="text-muted">No names yet — be the first.</p>}
      <ul className="columns-2 gap-3 text-[14px]">
        {names?.map((n) => (
          <li key={`${n.name}-${n.since}`} className="mb-1 break-inside-avoid">
            <b>{n.name}</b> <span className="text-[12px] text-muted">since {n.since.slice(0, 7)}</span>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}

/**
 * On Home, once the offer opens (two weeks and a level 3 house, §6.2): support the site.
 * Nothing here changes the game; it pays for the servers.
 */
export function SupportCard({ client, onDeclareAdult }: { client: SupabaseClient; onDeclareAdult: () => Promise<void> }) {
  const me = usePayments((s) => s.me);
  const reload = usePayments((s) => s.load);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState('5');
  const [adultTick, setAdultTick] = useState(false);
  const [monument, setMonumentOpen] = useState(false);
  if (!me || !me.signedIn || !me.offer) return null;
  const buy = async (p: Product) => {
    setBusy(true);
    try {
      const cents = p.amountCents === null ? Math.round(Number(amount) * 100) : undefined;
      window.location.assign(await startCheckout(client, p.key, cents));
    } catch (e) {
      showToast(errorMessage(e), 'error');
      setBusy(false);
    }
  };
  const once = me.products.find((p) => p.kind === 'one_time');
  const monthly = me.products.filter((p) => p.kind === 'monthly');
  const packs = me.products.filter((p) => p.kind === 'pack');
  return (
    <section className="panel space-y-2.5 px-3 py-2.5" aria-label="Support the site">
      <h2 className="text-[15px] font-bold">{me.supporter ? 'Thank you for supporting the town' : 'Support MakeCalgaryTalk'}</h2>
      <CoveredBar percent={me.covered.percent} month={me.covered.month} />
      <p className="text-[12.5px] text-muted">No ads, no data selling. Support pays for the servers; it never buys Materials, votes or any advantage.</p>
      {!me.adult ? (
        <div className="space-y-1.5">
          <label className="flex gap-2 text-[13px]">
            <input type="checkbox" checked={adultTick} onChange={(e) => setAdultTick(e.target.checked)} className="mt-0.5" />
            <span>I am 18 or older.</span>
          </label>
          <button
            type="button"
            disabled={!adultTick || busy}
            onClick={() => {
              setBusy(true);
              onDeclareAdult()
                .then(() => reload(client))
                .catch((e) => showToast(errorMessage(e), 'error'))
                .finally(() => setBusy(false));
            }}
            className={`${btn} bg-chip`}
          >
            Continue
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {once && (
            <div className="flex items-end gap-1.5">
              <label className="w-24">
                <span className="text-[12px] text-muted">One time ($)</span>
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2" />
              </label>
              <button type="button" disabled={busy || !(Number(amount) >= 3)} onClick={() => void buy(once)} className={`${btn} bg-accent text-on-accent`}>
                Support once
              </button>
            </div>
          )}
          {!me.monthlyActive && (
            <div className="flex flex-wrap gap-1.5">
              {monthly.map((p) => (
                <button key={p.key} type="button" disabled={busy} onClick={() => void buy(p)} className={`${btn} bg-chip`}>
                  {priceText(p)}
                </button>
              ))}
            </div>
          )}
          {me.monthlyActive && <p className="text-[12.5px]">You support monthly. Manage or cancel it from the link in your Stripe receipt email.</p>}
          <ul className="space-y-1.5">
            {packs.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-[13px]">
                <span>
                  <b>{p.name}</b>
                  <span className="block text-[12px] text-muted">{PRODUCT_PERKS[p.key]}</span>
                </span>
                <button type="button" disabled={busy} onClick={() => void buy(p)} className={`${btn} shrink-0 bg-panel`}>
                  {priceText(p)}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-[11.5px] text-muted">Prices in CAD; GST is added at checkout. Payments by Stripe. See the Terms for refunds.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        {me.supporter && (
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={me.monument}
              onChange={(e) =>
                void setMonument(client, e.target.checked)
                  .then(() => reload(client))
                  .catch((err) => showToast(errorMessage(err), 'error'))
              }
            />
            Show my name on the Monument
          </label>
        )}
        <button type="button" onClick={() => setMonumentOpen(true)} className="font-semibold text-accent underline-offset-2 hover:underline">
          Supporters’ Monument
        </button>
      </div>
      {monument && <MonumentSheet client={client} onClose={() => setMonumentOpen(false)} />}
    </section>
  );
}
