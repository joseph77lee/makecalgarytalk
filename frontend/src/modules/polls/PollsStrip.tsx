import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, newActionId, showToast } from '../common';
import { createPoll, draftProblem, fetchPolls, OPTION_MAX, QUESTION_MAX, removePoll, votePoll, type Poll } from './polls';
import { isPollHidden, setPollHidden } from './pollPrefs';

function PollCard({
  poll,
  canVote,
  busy,
  onVote,
  onRemove,
  onHide,
}: {
  poll: Poll;
  canVote: boolean;
  busy: boolean;
  onVote: (i: number) => void;
  onRemove: () => void;
  onHide: () => void;
}) {
  const shown = poll.options.some((o) => o.votes !== null);
  return (
    <article className="space-y-1.5 rounded-xl bg-chip p-3" aria-label={`Poll: ${poll.question}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12.5px] text-muted">
          Quick poll · {poll.authorName ?? 'A neighbour'}
          {poll.communityName && ` · ${poll.communityName}`}
          {poll.closed && ' · closed'}
        </p>
        <button
          type="button"
          onClick={onHide}
          aria-label={`Hide poll: ${poll.question}`}
          title="Hide poll"
          className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-panel hover:text-ink"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <p className="font-semibold">{poll.question}</p>
      <ul className="space-y-1">
        {poll.options.map((o, i) => {
          const pct = shown && poll.total > 0 ? Math.round(((o.votes ?? 0) / poll.total) * 100) : 0;
          const picked = poll.myVote === i;
          return (
            <li key={o.label}>
              <button
                type="button"
                disabled={!canVote || poll.closed || busy || picked}
                onClick={() => onVote(i)}
                aria-pressed={picked}
                className={`relative w-full overflow-hidden rounded-lg border bg-panel px-3 py-1.5 text-left text-sm disabled:cursor-default ${picked ? 'border-accent' : 'border-line hover:border-accent/50'}`}
              >
                {shown && <i className="absolute inset-y-0 left-0 bg-gold/25 transition-[width] duration-200" style={{ width: `${pct}%` }} aria-hidden="true" />}
                <span className="relative flex items-center justify-between gap-2">
                  <span>
                    {o.label}
                    {picked && <span className="text-accent"> · your vote</span>}
                  </span>
                  {shown && (
                    <span className="shrink-0 tabular-nums text-xs text-muted">
                      {o.votes ?? 0} · {pct}%
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {poll.total} vote{poll.total === 1 ? '' : 's'}
          {!shown && ' · results show after you vote'}
          {shown && !poll.closed && poll.myVote !== null && ' · tap another option to change'}
        </span>
        {poll.mine && (
          <button type="button" className="underline" onClick={onRemove}>
            Remove
          </button>
        )}
      </p>
    </article>
  );
}

function NewPoll({ client, onDone, onCancel }: { client: SupabaseClient; onDone: () => void; onCancel: () => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [sending, setSending] = useState(false);
  const actionId = useRef(newActionId());
  const problem = draftProblem(question, options);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem) return;
    setSending(true);
    try {
      await createPoll(client, actionId.current, question, options);
      actionId.current = newActionId();
      showToast('Poll posted');
      onDone();
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };
  const field = 'w-full rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent';
  return (
    <form onSubmit={submit} className="space-y-1.5 rounded-xl border border-line p-3" aria-label="New poll">
      <input className={field} aria-label="Poll question" placeholder="Ask a quick question" maxLength={QUESTION_MAX} value={question} onChange={(e) => setQuestion(e.target.value)} />
      {options.map((o, i) => (
        <input
          key={i}
          className={field}
          aria-label={`Answer ${i + 1}`}
          placeholder={`Answer ${i + 1}`}
          maxLength={OPTION_MAX}
          value={o}
          onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
        />
      ))}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          {options.length < 4 && (
            <button type="button" className="text-sm font-semibold underline" onClick={() => setOptions([...options, ''])}>
              Add an answer
            </button>
          )}
          <button type="button" className="text-sm text-muted underline" onClick={onCancel}>
            Cancel
          </button>
        </div>
        <button type="submit" disabled={!!problem || sending} className="min-h-10 rounded-xl bg-accent px-3 font-semibold text-on-accent disabled:opacity-60">
          Post poll
        </button>
      </div>
      <p className="text-xs text-muted">{problem ?? 'Polls earn no Materials. One poll a day; open for 7 days.'}</p>
    </form>
  );
}

/** Quick polls inside the Fort Calgary board's Votes & Polls tab. */
export function PollsStrip({ client, canVote, userKey = 'visitor' }: { client: SupabaseClient; canVote: boolean; userKey?: string }) {
  const [polls, setPolls] = useState<Poll[]>([]);
  const [asking, setAsking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hiddenOverrides, setHiddenOverrides] = useState<Record<string, boolean>>({});
  const load = useCallback(() => fetchPolls(client).then(setPolls), [client]);
  useEffect(() => {
    let alive = true;
    fetchPolls(client)
      .then((p) => alive && setPolls(p))
      .catch(() => alive && setPolls([]));
    return () => {
      alive = false;
    };
  }, [client]);

  const act = async (pollId: string, work: () => Promise<unknown>, toast?: string) => {
    setBusyId(pollId);
    try {
      await work();
      if (toast) showToast(toast);
      await load();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const isHidden = (pollId: string) => hiddenOverrides[`${userKey}:${pollId}`] ?? isPollHidden(userKey, pollId);
  const setHidden = (pollId: string, hide: boolean) => {
    setPollHidden(userKey, pollId, hide);
    setHiddenOverrides((prev) => ({ ...prev, [`${userKey}:${pollId}`]: hide }));
  };

  const visiblePolls = polls.filter((p) => !isHidden(p.id));
  const hiddenPolls = polls.filter((p) => isHidden(p.id));

  return (
    <section aria-label="Quick polls" className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[12.5px] font-semibold text-muted">Quick polls</h3>
        {canVote && !asking && (
          <button type="button" className="text-[12.5px] font-semibold text-accent underline" onClick={() => setAsking(true)}>
            Ask a poll
          </button>
        )}
      </div>
      {asking && (
        <NewPoll
          client={client}
          onCancel={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            void load();
          }}
        />
      )}
      {visiblePolls.length === 0 && !asking && (
        <p className="text-xs text-muted">{hiddenPolls.length > 0 ? 'All active polls are hidden.' : 'No quick polls yet.'}</p>
      )}
      {visiblePolls.map((p) => (
        <PollCard
          key={p.id}
          poll={p}
          canVote={canVote}
          busy={busyId === p.id}
          onVote={(i) => void act(p.id, () => votePoll(client, p.id, i), p.myVote !== null ? 'Vote updated' : 'Vote counted')}
          onRemove={() => void act(p.id, () => removePoll(client, p.id), 'Poll removed')}
          onHide={() => setHidden(p.id, true)}
        />
      ))}
      {hiddenPolls.length > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-line bg-chip/70 px-3 py-2 text-xs">
          <span className="text-muted">
            {hiddenPolls.length} hidden poll{hiddenPolls.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => hiddenPolls.forEach((p) => setHidden(p.id, false))}
            className="font-semibold text-accent underline"
          >
            Show all
          </button>
        </div>
      )}
    </section>
  );
}
