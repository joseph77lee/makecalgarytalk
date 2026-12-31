import { useCallback, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { showToast } from '../common';
import { PhotoStrip } from '../photos';
import { useAction, useLoaded, useUnsaved, type View } from './hooks';
import { fetchQueue, moderate, QUEUE_LABEL, sanction, type QueueItem } from './ops';
import { Ask, btn, input, Waiting } from './ui';

/** What the operator is writing about one item; kept while they look at other items or menus. */
interface Draft {
  reason: string;
  days: string;
  /** The reason went out with a warning, suspension or ban: closing the tab loses nothing. */
  sent: boolean;
}
const EMPTY: Draft = { reason: '', days: '3', sent: false };
const keyOf = (i: QueueItem) => `${i.kind}-${i.id}`;
const stateOf = (i: QueueItem) => (i.hidden ? 'Hidden' : i.photosHidden ? 'Photos hidden' : 'Visible');
const reportsOf = (i: QueueItem) => `${i.reports} report${i.reports === 1 ? '' : 's'}${i.otherReports > 0 ? ` + ${i.otherReports} from new residents` : ''}`;

type Step = 'remove' | 'remove_photos' | 'warn' | 'suspend' | 'ban';

function askText(step: Step, item: QueueItem, days: string): { question: string; text: string; yes: string } {
  const what = QUEUE_LABEL[item.kind].toLowerCase();
  switch (step) {
    case 'remove':
      return {
        question: `Remove this ${what}?`,
        text: `It disappears for everyone and its author is told why.${item.kind === 'listing' ? ' Its open trades are cancelled.' : ''} This cannot be undone.`,
        yes: 'Remove',
      };
    case 'remove_photos':
      return { question: 'Remove the photos?', text: 'The text stays and its author is told why. This cannot be undone.', yes: 'Remove photos' };
    case 'warn':
      return { question: 'Warn the author?', text: 'They see your reason on their next visit. This cannot be undone.', yes: 'Warn' };
    case 'suspend':
      return { question: `Suspend the author for ${days} day${days === '1' ? '' : 's'}?`, text: 'They cannot write, vote or trade until it ends, and they see your reason. You can lift it in Suspensions.', yes: 'Suspend' };
    case 'ban':
      return { question: 'Ban the author?', text: 'They cannot write, vote or trade any more, they see your reason, and their house fades over 30 days. You can lift it in Suspensions.', yes: 'Ban' };
  }
}

function ReportDetail({ client, item, draft, onDraft, onQueue }: { client: SupabaseClient; item: QueueItem; draft: Draft; onDraft: (d: Draft) => void; onQueue: (q: QueueItem[]) => void }) {
  const { busy, run } = useAction();
  const [step, setStep] = useState<Step | null>(null);
  const reason = draft.reason.trim();
  const daysOk = Number(draft.days) >= 1 && Number(draft.days) <= 365;
  const act = (s: Step) => {
    if (s === 'remove' || s === 'remove_photos') return run(() => moderate(client, item.kind, item.id, s, reason), onQueue).then(() => setStep(null));
    return run(
      () => sanction(client, { kind: item.kind, id: item.id, sanction: s, reason, days: s === 'suspend' ? Number(draft.days) : null }),
      (name) => {
        showToast(`${s === 'warn' ? 'Warned' : s === 'suspend' ? 'Suspended' : 'Banned'} ${name ?? 'the author'}.`);
        onDraft({ ...draft, sent: true });
      },
    ).then(() => setStep(null));
  };
  // The question stands still while it is open: what it says is what will be sent.
  const locked = busy || step !== null;
  const ask = step && askText(step, item, draft.days);
  return (
    <article className="max-w-3xl space-y-3 text-sm" aria-label="Report">
      <header className="space-y-0.5">
        <h2 className="text-[16px] font-bold [overflow-wrap:anywhere]">
          {QUEUE_LABEL[item.kind]} by {item.authorName ?? 'a deleted account'}
        </h2>
        <p className="text-[13px] text-muted">
          {item.communityName ?? 'Calgary'} · {item.day} · <span className={stateOf(item) === 'Visible' ? '' : 'font-semibold text-accent'}>{stateOf(item)}</span> · {reportsOf(item)}
        </p>
      </header>
      <p className="rounded-xl bg-chip px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.body}</p>
      {item.reportedText && (
        <p className="rounded-xl border border-line px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
          <b>Edited since. When reported:</b> {item.reportedText}
        </p>
      )}
      <div className="max-w-md">
        <PhotoStrip client={client} photos={item.photos} title={`Reported ${QUEUE_LABEL[item.kind].toLowerCase()}`} />
      </div>
      {item.reasons.length > 0 && <p className="text-muted">Reasons: {item.reasons.join(', ')}</p>}
      {item.details.length > 0 && (
        <ul className="space-y-1" aria-label="What reporters added">
          {item.details.map((d, i) => (
            <li key={i} className="rounded-lg border border-line px-3 py-1.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
              “{d.text}” <span className="text-muted">({d.reason})</span>
            </li>
          ))}
        </ul>
      )}
      <label className="block">
        <span className="text-[12.5px] text-muted">Reason for the author</span>
        <input value={draft.reason} disabled={locked} maxLength={300} onChange={(e) => onDraft({ ...draft, reason: e.target.value, sent: false })} className={input} />
        <span className="text-[12px] text-muted">Needed to warn, suspend or ban. When removing without one, the author sees the reported reason.</span>
      </label>
      <section className="space-y-1.5" aria-label="This item">
        <h3 className="font-bold">{QUEUE_LABEL[item.kind]}</h3>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={locked} onClick={() => void run(() => moderate(client, item.kind, item.id, 'restore'), onQueue)} className={`${btn} bg-chip`}>
            Restore
          </button>
          {(item.kind === 'post' || item.kind === 'listing') && item.photos.length > 0 && (
            <button type="button" disabled={locked} onClick={() => setStep('remove_photos')} className={`${btn} bg-chip text-accent`}>
              Remove photos
            </button>
          )}
          <button type="button" disabled={locked} onClick={() => setStep('remove')} className={`${btn} bg-chip text-accent`}>
            Remove {QUEUE_LABEL[item.kind].toLowerCase()}
          </button>
        </div>
      </section>
      <section className="space-y-1.5" aria-label="Its author">
        <h3 className="font-bold">Author</h3>
        <div className="flex flex-wrap items-end gap-1.5">
          <button type="button" disabled={locked || !reason} onClick={() => setStep('warn')} className={`${btn} bg-chip`}>
            Warn
          </button>
          <label className="w-20">
            <span className="text-[12px] text-muted">Days (1–365)</span>
            <input inputMode="numeric" value={draft.days} disabled={locked} maxLength={3} onChange={(e) => onDraft({ ...draft, days: e.target.value.replace(/\D/g, '') })} className={input} />
          </label>
          <button type="button" disabled={locked || !reason || !daysOk} onClick={() => setStep('suspend')} className={`${btn} bg-chip`}>
            Suspend
          </button>
          <button type="button" disabled={locked || !reason} onClick={() => setStep('ban')} className={`${btn} bg-chip text-accent`}>
            Ban
          </button>
        </div>
      </section>
      {step && ask && <Ask {...ask} busy={busy} onYes={() => void act(step)} onNo={() => setStep(null)} />}
    </article>
  );
}

/** The queue beside the chosen report; on a phone one or the other. */
export function Reports({ client, view }: { client: SupabaseClient; view: View }) {
  const { data: q, error, set, load } = useLoaded(
    useCallback(() => fetchQueue(client), [client]),
    view,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const unsaved = (q ?? []).some((i) => {
    const d = drafts[keyOf(i)];
    return d !== undefined && !d.sent && d.reason.trim() !== '';
  });
  useUnsaved('reports', unsaved);
  if (!q || error) {
    return (
      <div className="p-4 text-sm">
        <Waiting error={error} onRetry={load} />
      </div>
    );
  }
  if (q.length === 0) return <p className="p-4 text-sm text-muted">Nothing to review. Hidden and reported posts, comments, guestbook entries, listings and market 👍 notes appear here.</p>;
  const item = q.find((i) => keyOf(i) === chosen);
  return (
    <div className="h-full md:grid md:grid-cols-[minmax(240px,320px)_1fr]">
      <div className={`h-full overflow-y-auto p-3 md:block md:border-r md:border-line ${item ? 'hidden' : ''}`}>
        <p className="mb-2 text-[13px] text-muted">{q.length} to review</p>
        <ul className="space-y-1.5">
          {q.map((i) => (
            <li key={keyOf(i)}>
              <button
                type="button"
                aria-pressed={i === item}
                onClick={() => setChosen(keyOf(i))}
                className={`block w-full rounded-xl border px-3 py-2 text-left text-[13px] ${i === item ? 'border-accent bg-chip' : 'border-transparent bg-chip hover:border-line'}`}
              >
                <span className="flex justify-between gap-2">
                  <b className="truncate">
                    {QUEUE_LABEL[i.kind]} · {i.authorName ?? 'deleted'}
                  </b>
                  <span className={`shrink-0 ${stateOf(i) === 'Visible' ? 'text-muted' : 'font-semibold text-accent'}`}>{stateOf(i)}</span>
                </span>
                <span className="line-clamp-2 [overflow-wrap:anywhere]">{i.body}</span>
                <span className="text-muted">
                  {i.day} · {reportsOf(i)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className={`h-full overflow-y-auto p-4 md:block ${item ? '' : 'hidden'}`}>
        {item ? (
          <>
            <button type="button" onClick={() => setChosen(null)} className={`${btn} mb-3 bg-chip md:hidden`}>
              ← All reports
            </button>
            <ReportDetail key={keyOf(item)} client={client} item={item} draft={drafts[keyOf(item)] ?? EMPTY} onDraft={(d) => setDrafts((all) => ({ ...all, [keyOf(item)]: d }))} onQueue={set} />
          </>
        ) : (
          <p className="text-sm text-muted">Choose a report from the list.</p>
        )}
      </div>
    </div>
  );
}
