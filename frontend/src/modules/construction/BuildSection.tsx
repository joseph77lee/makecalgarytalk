import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast, useNow, useServerTime } from '../common';
import { castVote, fetchState, percent, timeLeft, type BuildState, type Vote } from './construction';
import { isVoteHidden, setVoteHidden } from './votePrefs';

interface Props {
  client: SupabaseClient;
  /** 'settlement' or 'c:<code>'. */
  polity: string;
  /** Signed in with a name and a community. */
  canVote: boolean;
  /** Per-user key for isolating hidden votes on shared browsers. */
  userKey?: string;
}

/** The live tally refreshes from the server every 30 seconds while a vote is open (no WebSockets). */
const REFRESH_MS = 30_000;

function VoteCard({
  vote,
  mine,
  canVote,
  busy,
  hidden,
  onVote,
  onToggleHidden,
}: {
  vote: Vote;
  mine: boolean;
  canVote: boolean;
  busy: boolean;
  hidden: boolean;
  onVote: (key: string) => void;
  onToggleHidden: (hide: boolean) => void;
}) {
  const offsetMs = useServerTime((s) => s.offsetMs);
  const now = useNow(60_000);
  const voted = vote.myVote !== null;
  const showTally = voted || !mine || !canVote;
  const title = vote.kind === 'persona' ? 'Choose our persona building' : 'What do we build next?';
  const pickedOption = vote.options.find((o) => o.key === vote.myVote);

  if (hidden) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-chip/70 px-3 py-2 text-xs">
        <span className="truncate text-muted">
          <b className="text-ink">{title}</b>
          {pickedOption ? ` · your vote: ${pickedOption.name}` : ` · ${vote.total} vote${vote.total === 1 ? '' : 's'}`}
        </span>
        <button type="button" onClick={() => onToggleHidden(false)} className="shrink-0 font-semibold text-accent underline">
          Show
        </button>
      </div>
    );
  }

  return (
    <section aria-label="Building vote" className="space-y-2 rounded-xl bg-chip p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold">{title}</h3>
          <span className="text-xs text-muted">{timeLeft(vote.closesAt, new Date(now.getTime() + offsetMs))}</span>
        </div>
        <button
          type="button"
          onClick={() => onToggleHidden(true)}
          aria-label="Hide building vote"
          title="Hide vote"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-panel hover:text-ink"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <p className="text-xs text-muted">
        Closes Sunday at midnight (Calgary). Building starts Monday.{' '}
        {voted ? 'Tap another option to change your vote before it closes.' : 'One vote each — you can change it until it closes.'}
      </p>
      <ul className="space-y-1.5">
        {vote.options.map((o) => {
          const pct = vote.total > 0 ? Math.round((o.votes / vote.total) * 100) : 0;
          const picked = vote.myVote === o.key;
          return (
            <li key={o.key}>
              <button
                type="button"
                disabled={!mine || !canVote || busy || picked}
                onClick={() => onVote(o.key)}
                aria-pressed={picked}
                className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-sm disabled:cursor-default ${picked ? 'border-accent' : 'border-line hover:border-accent/50'} bg-panel`}
              >
                {showTally && <i className="absolute inset-y-0 left-0 bg-gold/25 transition-[width] duration-200" style={{ width: `${pct}%` }} aria-hidden="true" />}
                <span className="relative flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {o.name}
                    {picked && <span className="text-accent"> · your vote</span>}
                  </span>
                  {showTally && (
                    <span className="shrink-0 tabular-nums text-xs text-muted">
                      {o.votes} · {pct}%
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">
        {vote.total} vote{vote.total === 1 ? '' : 's'} so far
        {!mine && ' · residents who build here vote'}
        {mine && !canVote && ' · choose your name and community on Home to vote'}
      </p>
    </section>
  );
}

/** A polity's building vote, construction progress and finished buildings, inside the board's Votes tab. */
export function BuildSection({ client, polity, canVote, userKey = 'visitor' }: Props) {
  const [state, setState] = useState<BuildState | null>(null);
  const [busy, setBusy] = useState(false);
  const [hiddenOverrides, setHiddenOverrides] = useState<Record<string, boolean>>({});
  const load = useCallback(() => fetchState(client, polity).then(setState), [client, polity]);
  useEffect(() => {
    let alive = true;
    const run = () =>
      fetchState(client, polity)
        .then((s) => alive && setState(s))
        .catch(() => undefined);
    void run();
    const timer = setInterval(run, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [client, polity]);

  if (!state) return null;
  const vote = async (key: string) => {
    if (!state.vote || busy) return;
    const changing = state.vote.myVote !== null;
    setBusy(true);
    try {
      await castVote(client, state.vote.id, key);
      showToast(changing ? 'Vote updated' : 'Vote counted');
      await load();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const v = state.vote;
  const voteKey = v ? `${userKey}:${v.id}` : null;
  const voteHidden = v && voteKey ? (hiddenOverrides[voteKey] ?? isVoteHidden(userKey, v.id)) : false;
  const toggleHidden = (hide: boolean) => {
    if (!v || !voteKey) return;
    setVoteHidden(userKey, v.id, hide);
    setHiddenOverrides((prev) => ({ ...prev, [voteKey]: hide }));
  };
  const p = state.project;
  return (
    <div className="space-y-2">
      {v && (
        <VoteCard
          vote={v}
          mine={state.mine}
          canVote={canVote}
          busy={busy}
          hidden={voteHidden}
          onVote={(k) => void vote(k)}
          onToggleHidden={toggleHidden}
        />
      )}
      {p && (
        <section aria-label="Under construction" className="space-y-1.5 rounded-xl bg-chip p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold">Building: {p.name}</h3>
            <span className="text-xs text-muted">{percent(p)}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-panel" role="progressbar" aria-label={`${p.name} progress`} aria-valuenow={percent(p)} aria-valuemin={0} aria-valuemax={100}>
            <i className="block h-full rounded-full bg-gradient-to-r from-gold to-accent" style={{ width: `${percent(p)}%` }} />
          </div>
          <p className="text-xs text-muted">
            ◆ {p.earned} of {p.goal} Materials · every Talk by active residents here adds to it
          </p>
        </section>
      )}
      {state.built.length > 0 && (
        <details className="rounded-xl bg-chip px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold">
            Built here ({state.built.length})
          </summary>
          <ul className="mt-1 space-y-0.5">
            {state.built.map((b) => (
              <li key={b.id}>
                {b.name} <span className="text-muted">· {b.completedDay}{b.topContributor && ` · top builder ${b.topContributor}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
