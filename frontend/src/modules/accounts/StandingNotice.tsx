import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { ackNotice, dayName, fetchStanding, REMOVED_TITLE, removedWhy, type Standing } from './standing';

const TITLE = { warn: 'A note from the operator', suspend: 'Your account is suspended', ban: 'Your account can no longer post' } as const;

/**
 * The operator's warning, suspension or ban (requirement §12.1): shown once until acknowledged;
 * a suspension or ban also stays as a short line while it lasts. Then what the operator removed, one at a time.
 */
export function StandingNotice({ client, userKey }: { client: SupabaseClient; userKey: string }) {
  const [s, setS] = useState<Standing | null>(null);
  useEffect(() => {
    let alive = true;
    fetchStanding(client)
      .then((x) => alive && setS(x))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client, userKey]);
  if (!s) return null;
  const n = s.notice;
  if (n) {
    return (
      <section className="panel space-y-1.5 border-accent px-3 py-2.5" role="alert" aria-label={TITLE[n.kind]}>
        <h2 className="text-[15px] font-bold">{TITLE[n.kind]}</h2>
        <p className="text-[13.5px]">{n.reason}</p>
        {n.kind === 'suspend' && n.untilDay && <p className="text-[12.5px] text-muted">You can read, but not write, until {dayName(n.untilDay)}.</p>}
        {n.kind === 'warn' && <p className="text-[12.5px] text-muted">Please keep MakeCalgaryTalk friendly and useful for your neighbours.</p>}
        <button
          type="button"
          onClick={() =>
            void ackNotice(client, n.id)
              .then(setS)
              .catch(() => {})
          }
          className="min-h-10 rounded-xl bg-chip px-3 text-[13px] font-semibold"
        >
          I understand
        </button>
      </section>
    );
  }
  const r = s.removed;
  if (r) {
    return (
      <section className="panel space-y-1.5 px-3 py-2.5" role="status" aria-label={REMOVED_TITLE[r.what]}>
        <h2 className="text-[15px] font-bold">{REMOVED_TITLE[r.what]}</h2>
        {r.excerpt && <p className="line-clamp-2 text-[13px] text-muted [overflow-wrap:anywhere]">“{r.excerpt}”</p>}
        <p className="text-[13.5px] [overflow-wrap:anywhere]">{removedWhy(r)}</p>
        {(r.what === 'post' || r.what === 'comment' || r.what === 'entry') && <p className="text-[12.5px] text-muted">Any Materials it earned were taken back.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void ackNotice(client, r.id)
                .then(setS)
                .catch((e) => showToast(errorMessage(e), 'error'))
            }
            className="min-h-10 rounded-xl bg-chip px-3 text-[13px] font-semibold"
          >
            I understand
          </button>
          <a href="/terms.html" target="_blank" rel="noopener" className="inline-flex min-h-10 items-center px-1 text-[13px] font-semibold text-accent">
            Read the rules
          </a>
        </div>
      </section>
    );
  }
  if (!s.blocked) return null;
  return (
    <p className="panel px-3 py-2 text-[13px]" role="status">
      {s.blockedKind === 'ban' ? 'This account can no longer post.' : `Suspended until ${s.untilDay ? dayName(s.untilDay) : 'later'}: you can read, but not write.`}
    </p>
  );
}
