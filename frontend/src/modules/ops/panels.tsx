import { useCallback, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { showToast } from '../common';
import { fetchNotices } from '../talk';
import { useAction, useLoaded, useUnsaved, type View } from './hooks';
import {
  fetchCatalogue,
  fetchSanctions,
  fetchServerCost,
  liftSanction,
  fetchMetrics,
  fetchQuestions,
  fetchSwitch,
  importQuestions,
  parseImport,
  percent,
  postNotice,
  postToday,
  removeNotice,
  scheduleQuestion,
  updateCatalogue,
  type CatalogueItem,
  type MarketMode,
} from './ops';
import { Ask, btn, input, Waiting } from './ui';

interface Props {
  client: SupabaseClient;
  view: View;
}

export function Suspensions({ client, view }: Props) {
  const { busy, run } = useAction();
  const { data: list, error, set: setList, load } = useLoaded(
    useCallback(() => fetchSanctions(client), [client]),
    view,
  );
  if (!list || error) return <Waiting error={error} onRetry={load} />;
  if (list.length === 0) return <p className="text-muted">No suspensions or bans in force.</p>;
  return (
    <ul className="space-y-1.5">
      {list.map((s) => (
        <li key={s.id} className="flex items-start justify-between gap-2 rounded-xl bg-chip px-3 py-2 text-[13px]">
          <span>
            <b>{s.authorName ?? 'deleted'}</b> · {s.kind === 'ban' ? `banned since ${s.day} (house fades over 30 days)` : `suspended until ${s.untilDay}`}
            <span className="block text-muted">{s.reason}</span>
          </span>
          <button type="button" disabled={busy} onClick={() => void run(() => liftSanction(client, s.id), setList)} className={`${btn} shrink-0 bg-panel`}>
            Lift
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Today({ client, view }: Props) {
  const { busy, run } = useAction();
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const { data: notices, error, load } = useLoaded(
    useCallback(() => fetchNotices(client), [client]),
    view,
  );
  useUnsaved('today', [body, url, notice].some((t) => t.trim() !== ''));
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="space-y-1.5">
        <h3 className="font-bold">Calgary Today</h3>
        <p className="text-[12.5px] text-muted">Posted by the Town Crier in the main stream. Summarise public information in your own words and link the source. Never copy Facebook group posts.</p>
        <textarea value={body} rows={4} maxLength={2000} onChange={(e) => setBody(e.target.value)} aria-label="Calgary Today text" className={`${input} py-1.5`} />
        <label className="block">
          <span className="text-[12.5px] text-muted">Source link (https)</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://newsroom.calgary.ca/…" className={input} />
        </label>
        <button
          type="button"
          disabled={busy || body.trim().length < 20 || !url.startsWith('https://')}
          onClick={() =>
            void run(
              () => postToday(client, body, url),
              () => {
                showToast('Calgary Today posted.');
                setBody('');
                setUrl('');
              },
            )
          }
          className={`${btn} bg-accent text-on-accent`}
        >
          Post as the Town Crier
        </button>
      </section>
      <section className="space-y-1.5">
        <h3 className="font-bold">Notice board</h3>
        <textarea value={notice} rows={3} maxLength={2000} onChange={(e) => setNotice(e.target.value)} aria-label="Notice text" className={`${input} py-1.5`} />
        <button
          type="button"
          disabled={busy || !notice.trim()}
          onClick={() =>
            void run(
              () => postNotice(client, notice),
              () => {
                setNotice('');
                load();
              },
            )
          }
          className={`${btn} bg-accent text-on-accent`}
        >
          Pin notice
        </button>
        {(!notices || error) && <Waiting error={error} onRetry={load} />}
        <ul className="space-y-1">
          {notices?.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-2 rounded-lg bg-chip px-2 py-1.5 text-[13px]">
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{n.body}</span>
              <button type="button" disabled={busy} onClick={() => void run(() => removeNotice(client, n.id), load)} className={`${btn} shrink-0 bg-panel`}>
                Take down
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Questions({ client, view }: Props) {
  const { busy, run } = useAction();
  const { data, error, set: setData, load } = useLoaded(
    useCallback(() => fetchQuestions(client), [client]),
    view,
  );
  const [text, setText] = useState('');
  useUnsaved('questions', text.trim() !== '');
  const parsed = text.trim() ? parseImport(text) : null;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="space-y-1.5">
        <h3 className="font-bold">Next 14 days</h3>
        {(!data || error) && <Waiting error={error} onRetry={load} />}
        {data?.upcoming.map((d) => (
          <label key={d.day} className="block text-[13px]">
            <span className="text-muted">
              {d.day} {d.scheduled ? '· scheduled' : '· rotation'}
            </span>
            <select
              value={d.scheduled ? d.code : ''}
              disabled={busy}
              onChange={(e) => void run(() => scheduleQuestion(client, d.day, e.target.value || null), setData)}
              className={input}
            >
              <option value="">Rotation: {d.scheduled ? '(back to the rotation)' : d.prompt}</option>
              {data.bank.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.prompt}
                </option>
              ))}
            </select>
          </label>
        ))}
      </section>
      <section className="space-y-1.5">
        <h3 className="font-bold">Import reviewed questions</h3>
        <p className="text-[12.5px] text-muted">One per line: question, or day | question, or day | season | question (day as YYYY-MM-DD, Calgary).</p>
        <textarea value={text} rows={6} onChange={(e) => setText(e.target.value)} aria-label="Questions to import" placeholder="2026-12-20 | winter | Where do you go sledding?" className={`${input} py-1.5 font-mono text-[12.5px]`} />
        {parsed && 'error' in parsed && <p className="text-[12.5px] text-accent">{parsed.error}</p>}
        <button
          type="button"
          disabled={busy || !parsed || 'error' in parsed}
          onClick={() =>
            parsed &&
            'rows' in parsed &&
            void run(
              () => importQuestions(client, parsed.rows),
              (r) => {
                showToast(`Added ${r.added}, scheduled ${r.scheduled}.`);
                setText('');
                setData(r);
              },
            )
          }
          className={`${btn} bg-accent text-on-accent`}
        >
          Import {parsed && 'rows' in parsed ? parsed.rows.length : ''}
        </button>
      </section>
    </div>
  );
}

export function MarketSwitchPanel({ client, view }: Props) {
  const { busy, run } = useAction();
  const { data: s, error, set: setS, load } = useLoaded(
    useCallback(() => fetchSwitch(client), [client]),
    view,
  );
  const [next, setNext] = useState<MarketMode | null>(null);
  if (!s || error) return <Waiting error={error} onRetry={load} />;
  const modes: [MarketMode, string, string][] = [
    ['auto', 'Automatic (opens with the Railway Era)', s.railwayReached ? 'The Railway Era has arrived, so the market is open for everyone.' : 'The market is closed until Calgary reaches 50 residents, then it opens by itself.'],
    ['on', 'Open now', 'Every resident sees the Market tab and can trade right away.'],
    ['off', 'Closed', 'The Market tab and verification disappear for everyone. Listings and trades are kept.'],
  ];
  const asked = next === s.mode ? undefined : modes.find(([m]) => m === next);
  return (
    <div className="space-y-2 text-[13.5px]">
      <p>
        The marketplace is <b>{s.open ? 'open' : 'closed'}</b>
        {s.mode === 'auto' && (s.railwayReached ? ' (the Railway Era has arrived).' : ' (it opens at 50 residents).')}
      </p>
      {modes.map(([m, label]) => (
        <label key={m} className="flex min-h-10 items-center gap-2">
          <input type="radio" name="market-mode" checked={(asked?.[0] ?? s.mode) === m} disabled={busy} onChange={() => setNext(m)} />
          {label}
        </label>
      ))}
      {asked && (
        <Ask
          question={`Change the marketplace to “${asked[1]}”?`}
          text={asked[2]}
          yes="Change"
          busy={busy}
          onYes={() => void run(() => fetchSwitch(client, asked[0]), setS).then(() => setNext(null))}
          onNo={() => setNext(null)}
        />
      )}
      <p className="text-[12.5px] text-muted">Closing it hides the Market tab and verification; listings and trades stay in the database.</p>
    </div>
  );
}

export function ServerCostPanel({ client, view }: Props) {
  const { busy, run } = useAction();
  const { data: c, error, set: setC, load } = useLoaded(
    useCallback(() => fetchServerCost(client), [client]),
    view,
  );
  /** null: not touched, the saved cost shows. */
  const [typed, setTyped] = useState<string | null>(null);
  const saved = c ? String(c.monthlyCostCents / 100) : '';
  const dollars = typed ?? saved;
  useUnsaved('server-cost', typed !== null && typed !== saved);
  if (!c || error) return <Waiting error={error} onRetry={load} />;
  return (
    <div className="space-y-1.5 border-t border-line pt-3 text-[13.5px]">
      <p className="font-bold">Server costs bar</p>
      <p>
        This month: ${(c.thisMonthCents / 100).toFixed(2)} of ${(c.monthlyCostCents / 100).toFixed(2)} ({c.percent}% covered, before tax).
      </p>
      <div className="flex items-end gap-1.5">
        <label className="w-32">
          <span className="text-[12px] text-muted">Monthly cost ($)</span>
          <input inputMode="decimal" value={dollars} onChange={(e) => setTyped(e.target.value.replace(/[^\d.]/g, ''))} className={input} />
        </label>
        <button type="button" disabled={busy || !(Number(dollars) > 0)} onClick={() => void run(() => fetchServerCost(client, Math.round(Number(dollars) * 100)), (x) => {
                setC(x);
                setTyped(null);
              })} className={`${btn} bg-panel`}>
          Save
        </button>
      </div>
    </div>
  );
}

function CatalogueRow({ client, b, onList }: { client: SupabaseClient; b: CatalogueItem; onList: (l: CatalogueItem[]) => void }) {
  const { busy, run } = useAction();
  const [name, setName] = useState(b.name);
  const [goal, setGoal] = useState(String(b.goal));
  const changed = name !== b.name || Number(goal) !== b.goal;
  useUnsaved(`building-${b.key}`, changed);
  return (
    <li className="space-y-1 rounded-lg bg-chip px-2 py-1.5 text-[13px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted">
          {b.kind} · built {b.built}×
        </span>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={b.active} disabled={busy} onChange={(e) => void run(() => updateCatalogue(client, { key: b.key, name: b.name, goal: b.goal, active: e.target.checked }), onList)} />
          In votes
        </label>
      </div>
      <div className="flex gap-1.5">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label={`Name of ${b.key}`} className={`${input} mt-0 flex-1`} />
        <input inputMode="numeric" value={goal} onChange={(e) => setGoal(e.target.value.replace(/\D/g, ''))} aria-label={`Goal of ${b.key}`} className={`${input} mt-0 max-w-20`} />
        <button type="button" disabled={busy || !changed} onClick={() => void run(() => updateCatalogue(client, { key: b.key, name, goal: Number(goal), active: b.active }), onList)} className={`${btn} bg-panel`}>
          Save
        </button>
      </div>
    </li>
  );
}

export function Buildings({ client, view }: Props) {
  const { data: list, error, set: setList, load } = useLoaded(
    useCallback(() => fetchCatalogue(client), [client]),
    view,
  );
  if (!list || error) return <Waiting error={error} onRetry={load} />;
  return (
    <div className="space-y-1.5">
      <p className="text-[12.5px] text-muted">Rename a building, change its Materials goal, or take it out of future votes. Open votes and built buildings are not changed. New buildings need a 3D model first.</p>
      <ul className="grid gap-1.5 lg:grid-cols-2">
        {list.map((b) => (
          <CatalogueRow key={`${b.key}-${b.name}-${b.goal}-${b.active}`} client={client} b={b} onList={setList} />
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-xl bg-chip px-3 py-2">
      <p className="text-[12px] text-muted">{label}</p>
      <p className="text-[20px] font-bold">{value}</p>
      {note && <p className="text-[11.5px] text-muted">{note}</p>}
    </div>
  );
}

export function MetricsPanel({ client, view }: Props) {
  const { data: m, error, load } = useLoaded(
    useCallback(() => fetchMetrics(client), [client]),
    view,
  );
  if (!m || error) return <Waiting error={error} onRetry={load} />;
  const week = m.days.slice(0, 7);
  const sum = (k: keyof (typeof m.days)[number]) => week.reduce((a, d) => a + (d[k] as number), 0);
  const today = m.days[0];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5 md:grid-cols-4">
        <Stat label="Residents" value={m.residents} />
        <Stat label="First-Talk conversion" value={percent(m.firstTalk.answered, m.firstTalk.signups)} note={`target 60% · ${m.firstTalk.answered}/${m.firstTalk.signups} (30 days)`} />
        <Stat label="7-day return" value={percent(m.return7.returned, m.return7.cohort)} note={`target 25% · ${m.return7.returned}/${m.return7.cohort}`} />
        <Stat label="Daily Talk volume (today)" value={percent(today ? today.writers : 0, m.residents)} note="target 30% of residents" />
        <Stat label="Question participation (today)" value={percent(today ? today.answers : 0, today ? today.visits : 0)} note="answers ÷ visits · target 50%" />
        <Stat
          label="Completed trades (7 days)"
          value={sum('trades')}
          note={`marked done with a neighbour · ${sum('tradesReviewed')} reviewed`}
        />
        <Stat label="Independent villages" value={m.independentVillages} note="target 3 within 3 months" />
        <Stat label="Paying conversion" value="—" note="after Stripe (M14)" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-right text-[12.5px]">
          <thead className="text-muted">
            <tr>
              <th className="text-left font-semibold">Day</th>
              <th>Visits</th>
              <th>Sign-ups</th>
              <th>Back</th>
              <th>Posts</th>
              <th>Answers</th>
              <th>Comments</th>
              <th>Market</th>
              <th>Trades</th>
            </tr>
          </thead>
          <tbody>
            {m.days.map((d) => (
              <tr key={d.day} className="border-t border-line">
                <td className="text-left">{d.day.slice(5)}</td>
                <td>{d.visits}</td>
                <td>{d.signups}</td>
                <td>{d.seen}</td>
                <td>{d.posts}</td>
                <td>{d.answers}</td>
                <td>{d.comments}</td>
                <td>{d.marketPosts}</td>
                <td>{d.trades}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {m.marketFlags.length > 0 && (
        <div className="space-y-1 rounded-xl border border-accent/40 p-2.5">
          <p className="text-[12.5px] font-bold">Market residents to look at (30 days)</p>
          <ul className="space-y-0.5 text-[12.5px]">
            {m.marketFlags.map((f) => (
              <li key={`${f.key}-${f.reason}`}>
                <b>{f.name ?? 'A resident'}</b> —{' '}
                {f.reason === 'not_me'
                  ? `${f.count} “Not me” from the person they marked it done with`
                  : f.reason === 'no_shows'
                    ? `${f.count} no-show reports`
                    : `${f.count} 👍 from only 1–2 neighbours`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[12px] text-muted">Day-level counts only (Calgary days). Visits are counted once per browser a day.</p>
    </div>
  );
}
