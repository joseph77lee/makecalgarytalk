import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast, useNow, useServerTime } from '../common';
import { castVote, fetchState, percent, timeLeft, type BuildState, type Vote } from './construction';

interface Props {
  client: SupabaseClient;
  /** 'settlement', 'c:<code>' or 'u:<union id>'. */
  polity: string;
  /** Signed in with a name and a community. */
  canVote: boolean;
}

/** The live tally refreshes from the server every 30 seconds while a vote is open (no WebSockets). */
const REFRESH_MS = 30_000;

function VoteCard({ vote, mine, canVote, onVote }: { vote: Vote; mine: boolean; canVote: boolean; onVote: (key: string) => void }) {
  const offsetMs = useServerTime((s) => s.offsetMs);
  const now = useNow(60_000);
  const voted = vote.myVote !== null;
  const showTally = voted || !mine || !canVote;
  return (
    <section aria-label="Building vote" className="space-y-2 rounded-xl bg-chip p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">{vote.kind === 'persona' ? 'Choose our persona building' : 'What do we build next?'}</h3>
        <span className="flex-none text-xs text-muted">{timeLeft(vote.closesAt, new Date(now.getTime() + offsetMs))}</span>
      </div>
      <p className="text-xs text-muted">Closes Sunday at midnight (Calgary). Building starts Monday. One vote each.</p>
      <ul className="space-y-1.5">
        {vote.options.map((o) => {
          const pct = vote.total > 0 ? Math.round((o.votes / vote.total) * 100) : 0;
          const picked = vote.myVote === o.key;
          return (
            <li key={o.key}>
              <button
                type="button"
                disabled={!mine || !canVote || voted}
                onClick={() => onVote(o.key)}
                aria-pressed={picked}
                className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-sm disabled:cursor-default ${picked ? 'border-accent' : 'border-line'} bg-panel`}
              >
                {showTally && <i className="absolute inset-y-0 left-0 bg-gold/25" style={{ width: `${pct}%` }} aria-hidden="true" />}
                <span className="relative flex justify-between gap-2">
                  <span className="font-semibold">
                    {o.name}
                    {picked && <span className="text-accent"> · your vote</span>}
                  </span>
                  {showTally && <span className="text-muted">{o.votes}</span>}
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

/** A polity's building vote, construction progress and finished buildings, at the top of its board. */
export function BuildSection({ client, polity, canVote }: Props) {
  const [state, setState] = useState<BuildState | null>(null);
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
    if (!state.vote) return;
    try {
      await castVote(client, state.vote.id, key);
      showToast('Vote counted');
      await load();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };
  const p = state.project;
  return (
    <div className="space-y-2">
      {state.vote && <VoteCard vote={state.vote} mine={state.mine} canVote={canVote} onVote={(k) => void vote(k)} />}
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
