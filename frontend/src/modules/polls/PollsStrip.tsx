import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, newActionId, showToast } from '../common';
import { createPoll, draftProblem, fetchPolls, OPTION_MAX, QUESTION_MAX, removePoll, votePoll, type Poll } from './polls';

function PollCard({ poll, canVote, onVote, onRemove }: { poll: Poll; canVote: boolean; onVote: (i: number) => void; onRemove: () => void }) {
  const shown = poll.options.some((o) => o.votes !== null);
  return (
    <article className="space-y-1.5 rounded-xl bg-chip p-3" aria-label={`Poll: ${poll.question}`}>
      <p className="text-[12.5px] text-muted">
        Quick poll · {poll.authorName ?? 'A neighbour'}
        {poll.communityName && ` · ${poll.communityName}`}
        {poll.closed && ' · closed'}
      </p>
      <p className="font-semibold">{poll.question}</p>
      <ul className="space-y-1">
        {poll.options.map((o, i) => {
          const pct = shown && poll.total > 0 ? Math.round(((o.votes ?? 0) / poll.total) * 100) : 0;
          return (
            <li key={o.label}>
              <button
                type="button"
                disabled={!canVote || poll.closed || poll.myVote !== null}
                onClick={() => onVote(i)}
                aria-pressed={poll.myVote === i}
                className={`relative w-full overflow-hidden rounded-lg border bg-panel px-3 py-1.5 text-left text-sm disabled:cursor-default ${poll.myVote === i ? 'border-accent' : 'border-line'}`}
              >
                {shown && <i className="absolute inset-y-0 left-0 bg-gold/25" style={{ width: `${pct}%` }} aria-hidden="true" />}
                <span className="relative flex justify-between gap-2">
                  <span>{o.label}</span>
                  {shown && <span className="text-muted">{pct}%</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="flex justify-between text-xs text-muted">
        <span>
          {poll.total} vote{poll.total === 1 ? '' : 's'}
          {!shown && ' · results show after you vote'}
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

function NewPoll({ client, onDone }: { client: SupabaseClient; onDone: () => void }) {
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
        {options.length < 4 ? (
          <button type="button" className="text-sm font-semibold underline" onClick={() => setOptions([...options, ''])}>
            Add an answer
          </button>
        ) : (
          <span />
        )}
        <button type="submit" disabled={!!problem || sending} className="min-h-10 rounded-xl bg-accent px-3 font-semibold text-on-accent disabled:opacity-60">
          Post poll
        </button>
      </div>
      <p className="text-xs text-muted">{problem ?? 'Polls earn no Materials. One poll a day; open for 7 days.'}</p>
    </form>
  );
}

/** Quick polls at the top of the Fort Calgary board. */
export function PollsStrip({ client, canVote }: { client: SupabaseClient; canVote: boolean }) {
  const [polls, setPolls] = useState<Poll[]>([]);
  const [asking, setAsking] = useState(false);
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
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await load();
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };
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
          onDone={() => {
            setAsking(false);
            void load();
          }}
        />
      )}
      {polls.map((p) => (
        <PollCard key={p.id} poll={p} canVote={canVote} onVote={(i) => void act(() => votePoll(client, p.id, i))} onRemove={() => void act(() => removePoll(client, p.id))} />
      ))}
    </section>
  );
}
