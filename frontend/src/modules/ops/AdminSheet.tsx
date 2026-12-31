import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, showToast } from '../common';
import { PhotoStrip } from '../photos';
import { fetchNotices, type Notice } from '../talk';
import {
  fetchCatalogue,
  fetchSanctions,
  fetchServerCost,
  type ServerCost,
  liftSanction,
  QUEUE_LABEL,
  type SanctionInForce,
  fetchMetrics,
  fetchQueue,
  fetchQuestions,
  fetchSwitch,
  importQuestions,
  moderate,
  parseImport,
  percent,
  postNotice,
  postToday,
  removeNotice,
  sanction,
  scheduleQuestion,
  updateCatalogue,
  type BankQuestion,
  type CatalogueItem,
  type MarketMode,
  type MarketSwitch,
  type Metrics,
  type QueueItem,
  type UpcomingDay,
} from './ops';

type Section = 'reports' | 'sanctions' | 'today' | 'questions' | 'market' | 'catalogue' | 'metrics';
const SECTIONS: [Section, string][] = [
  ['reports', 'Reports'],
  ['sanctions', 'Suspensions'],
  ['today', 'Calgary Today'],
  ['questions', 'Questions'],
  ['market', 'Market'],
  ['catalogue', 'Buildings'],
  ['metrics', 'Metrics'],
];

const btn = 'min-h-9 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50';
const input = 'mt-1 min-h-10 w-full rounded-lg border border-line bg-panel px-2';

/** Runs an operator action with a toast on failure. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async <T,>(f: () => Promise<T>, ok?: (v: T) => void) => {
    setBusy(true);
    try {
      const v = await f();
      ok?.(v);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function ReportItem({ client, item, onQueue }: { client: SupabaseClient; item: QueueItem; onQueue: (q: QueueItem[]) => void }) {
  const { busy, run } = useAction();
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('3');
  const give = (s: 'warn' | 'suspend' | 'ban') =>
    run(
      () => sanction(client, { kind: item.kind, id: item.id, sanction: s, reason: reason.trim(), days: s === 'suspend' ? Number(days) : null }),
      (name) => showToast(`${s === 'warn' ? 'Warned' : s === 'suspend' ? 'Suspended' : 'Banned'} ${name ?? 'the author'}.`),
    );
  return (
    <article className="space-y-1.5 rounded-xl bg-chip px-3 py-2 text-[13px]">
      <p className="flex justify-between gap-2 text-muted">
        <span>
          {QUEUE_LABEL[item.kind]} · <b className="text-ink">{item.authorName ?? 'deleted'}</b> · {item.communityName ?? 'Calgary'} · {item.day}
        </span>
        <span className={item.hidden || item.photosHidden ? 'font-semibold text-accent' : ''}>{item.hidden ? 'Hidden' : item.photosHidden ? 'Photos hidden' : 'Visible'} · {item.reports} report{item.reports === 1 ? '' : 's'}{item.otherReports > 0 && ` + ${item.otherReports} from new residents`}</span>
      </p>
      <p className="whitespace-pre-wrap break-words">{item.body}</p>
      {item.reportedText && (
        <p className="rounded-lg border border-line px-2 py-1 whitespace-pre-wrap break-words">
          <b>Edited since. When reported:</b> {item.reportedText}
        </p>
      )}
      <PhotoStrip client={client} photos={item.photos} title={`Reported ${QUEUE_LABEL[item.kind].toLowerCase()}`} />
      {item.reasons.length > 0 && <p className="text-muted">Reasons: {item.reasons.join(', ')}</p>}
      {item.details.length > 0 && (
        <ul className="space-y-1" aria-label="What reporters added">
          {item.details.map((d, i) => (
            <li key={i} className="rounded-lg border border-line px-2 py-1 whitespace-pre-wrap break-words">
              “{d.text}” <span className="text-muted">({d.reason})</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={() => void run(() => moderate(client, item.kind, item.id, 'restore'), onQueue)} className={`${btn} bg-panel`}>
          Restore
        </button>
        {(item.kind === 'post' || item.kind === 'listing') && item.photos.length > 0 && (
          <button type="button" disabled={busy} onClick={() => void run(() => moderate(client, item.kind, item.id, 'remove_photos', reason.trim()), onQueue)} className={`${btn} bg-panel text-accent`}>
            Remove photos
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => void run(() => moderate(client, item.kind, item.id, 'remove', reason.trim()), onQueue)} className={`${btn} bg-accent text-on-accent`}>
          {item.kind === 'post' ? 'Remove post' : 'Remove'}
        </button>
      </div>
      <p className="text-[12px] text-muted">Removing tells the author: with your reason below, or else the reported one.</p>
      <div className="flex flex-wrap items-end gap-1.5">
        <label className="min-w-40 flex-1">
          <span className="text-[12px] text-muted">Reason for the author</span>
          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={input} />
        </label>
        <button type="button" disabled={busy || !reason.trim()} onClick={() => void give('warn')} className={`${btn} bg-panel`}>
          Warn
        </button>
        <label className="w-16">
          <span className="text-[12px] text-muted">Days</span>
          <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} className={input} />
        </label>
        <button type="button" disabled={busy || !reason.trim() || !days} onClick={() => void give('suspend')} className={`${btn} bg-panel`}>
          Suspend
        </button>
        <button type="button" disabled={busy || !reason.trim()} onClick={() => void give('ban')} className={`${btn} bg-panel text-accent`}>
          Ban
        </button>
      </div>
    </article>
  );
}

function Reports({ client }: { client: SupabaseClient }) {
  const [q, setQ] = useState<QueueItem[] | null>(null);
  useEffect(() => {
    fetchQueue(client)
      .then(setQ)
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  if (!q) return <p className="text-muted">Loading…</p>;
  if (q.length === 0) return <p className="text-muted">Nothing to review. Hidden and reported posts, comments, guestbook entries, listings and market 👍 notes appear here.</p>;
  return (
    <div className="space-y-2">
      {q.map((item) => (
        <ReportItem key={`${item.kind}-${item.id}`} client={client} item={item} onQueue={setQ} />
      ))}
    </div>
  );
}

function Sanctions({ client }: { client: SupabaseClient }) {
  const { busy, run } = useAction();
  const [list, setList] = useState<SanctionInForce[] | null>(null);
  useEffect(() => {
    fetchSanctions(client)
      .then(setList)
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  if (!list) return <p className="text-muted">Loading…</p>;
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

function Today({ client }: { client: SupabaseClient }) {
  const { busy, run } = useAction();
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [notices, setNotices] = useState<Notice[]>([]);
  const load = useCallback(() => {
    fetchNotices(client)
      .then(setNotices)
      .catch(() => {});
  }, [client]);
  useEffect(load, [load]);
  return (
    <div className="space-y-4">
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
        <ul className="space-y-1">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-2 rounded-lg bg-chip px-2 py-1.5 text-[13px]">
              <span className="whitespace-pre-wrap">{n.body}</span>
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

function Questions({ client }: { client: SupabaseClient }) {
  const { busy, run } = useAction();
  const [data, setData] = useState<{ upcoming: UpcomingDay[]; bank: BankQuestion[] } | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    fetchQuestions(client)
      .then(setData)
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  const parsed = text.trim() ? parseImport(text) : null;
  return (
    <div className="space-y-4">
      <section className="space-y-1.5">
        <h3 className="font-bold">Next 14 days</h3>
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

function MarketSwitchPanel({ client }: { client: SupabaseClient }) {
  const { busy, run } = useAction();
  const [s, setS] = useState<MarketSwitch | null>(null);
  useEffect(() => {
    fetchSwitch(client)
      .then(setS)
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  if (!s) return <p className="text-muted">Loading…</p>;
  const modes: [MarketMode, string][] = [
    ['auto', 'Automatic (opens with the Railway Era)'],
    ['on', 'Open now'],
    ['off', 'Closed'],
  ];
  return (
    <div className="space-y-2 text-[13.5px]">
      <p>
        The marketplace is <b>{s.open ? 'open' : 'closed'}</b>
        {s.mode === 'auto' && (s.railwayReached ? ' (the Railway Era has arrived).' : ' (it opens at 50 residents).')}
      </p>
      {modes.map(([m, label]) => (
        <label key={m} className="flex min-h-10 items-center gap-2">
          <input type="radio" name="market-mode" checked={s.mode === m} disabled={busy} onChange={() => void run(() => fetchSwitch(client, m), setS)} />
          {label}
        </label>
      ))}
      <p className="text-[12.5px] text-muted">Closing it hides the Market tab and verification; listings and trades stay in the database.</p>
    </div>
  );
}

function ServerCostPanel({ client }: { client: SupabaseClient }) {
  const { busy, run } = useAction();
  const [c, setC] = useState<ServerCost | null>(null);
  const [dollars, setDollars] = useState('');
  useEffect(() => {
    fetchServerCost(client)
      .then((x) => {
        setC(x);
        setDollars(String(x.monthlyCostCents / 100));
      })
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  if (!c) return null;
  return (
    <div className="space-y-1.5 border-t border-line pt-3 text-[13.5px]">
      <p className="font-bold">Server costs bar</p>
      <p>
        This month: ${(c.thisMonthCents / 100).toFixed(2)} of ${(c.monthlyCostCents / 100).toFixed(2)} ({c.percent}% covered, before tax).
      </p>
      <div className="flex items-end gap-1.5">
        <label className="w-32">
          <span className="text-[12px] text-muted">Monthly cost ($)</span>
          <input inputMode="decimal" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^\d.]/g, ''))} className={input} />
        </label>
        <button type="button" disabled={busy || !(Number(dollars) > 0)} onClick={() => void run(() => fetchServerCost(client, Math.round(Number(dollars) * 100)), setC)} className={`${btn} bg-panel`}>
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
        <input inputMode="numeric" value={goal} onChange={(e) => setGoal(e.target.value.replace(/\D/g, ''))} aria-label={`Goal of ${b.key}`} className={`${input} mt-0 w-20`} />
        <button type="button" disabled={busy || !changed} onClick={() => void run(() => updateCatalogue(client, { key: b.key, name, goal: Number(goal), active: b.active }), onList)} className={`${btn} bg-panel`}>
          Save
        </button>
      </div>
    </li>
  );
}

function Catalogue({ client }: { client: SupabaseClient }) {
  const [list, setList] = useState<CatalogueItem[] | null>(null);
  useEffect(() => {
    fetchCatalogue(client)
      .then(setList)
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  if (!list) return <p className="text-muted">Loading…</p>;
  return (
    <div className="space-y-1.5">
      <p className="text-[12.5px] text-muted">Rename a building, change its Materials goal, or take it out of future votes. Open votes and built buildings are not changed. New buildings need a 3D model first.</p>
      <ul className="space-y-1.5">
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

function MetricsPanel({ client }: { client: SupabaseClient }) {
  const [m, setM] = useState<Metrics | null>(null);
  useEffect(() => {
    fetchMetrics(client)
      .then(setM)
      .catch((e) => showToast(errorMessage(e), 'error'));
  }, [client]);
  if (!m) return <p className="text-muted">Loading…</p>;
  const week = m.days.slice(0, 7);
  const sum = (k: keyof (typeof m.days)[number]) => week.reduce((a, d) => a + (d[k] as number), 0);
  const today = m.days[0];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5">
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

/** The operator's admin screen (requirement.md v2.6 §20.1), sized for a phone. */
export function AdminSheet({ client, onClose }: { client: SupabaseClient; onClose: () => void }) {
  const [section, setSection] = useState<Section>('reports');
  return (
    <BottomSheet title="Operator" onClose={onClose}>
      <div className="mb-3 flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Operator sections">
        {SECTIONS.map(([s, label]) => (
          <button key={s} type="button" role="tab" aria-selected={section === s} onClick={() => setSection(s)} className={`${btn} shrink-0 ${section === s ? 'bg-accent text-on-accent' : 'bg-chip'}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="text-sm">
        {section === 'reports' && <Reports client={client} />}
        {section === 'sanctions' && <Sanctions client={client} />}
        {section === 'today' && <Today client={client} />}
        {section === 'questions' && <Questions client={client} />}
        {section === 'market' && (
          <>
            <MarketSwitchPanel client={client} />
            <ServerCostPanel client={client} />
          </>
        )}
        {section === 'catalogue' && <Catalogue client={client} />}
        {section === 'metrics' && <MetricsPanel client={client} />}
      </div>
    </BottomSheet>
  );
}
