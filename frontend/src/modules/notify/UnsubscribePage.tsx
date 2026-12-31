import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage } from '../common';
import { fetchKindsOn, NOTIFY_SHORT, unsubscribe, unsubscribeLink, type KindsOn, type NotifyKind } from './notify';

const buttonClass = 'min-h-11 w-full rounded-xl px-4 font-semibold disabled:opacity-60';

/**
 * Turning emails off from an email's link, without signing in (requirement v2.45 §14). Opening the page
 * changes nothing (mail scanners open links); only a button does.
 */
export function UnsubscribePage({ client }: { client: SupabaseClient }) {
  const [link] = useState(() => unsubscribeLink(window.location.search));
  const token = link?.token ?? '';
  // Undefined while loading; null for a link the server does not know.
  const [on, setOn] = useState<KindsOn | null | undefined>(token ? undefined : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    document.title = 'Email notifications · MakeCalgaryTalk';
  }, []);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetchKindsOn(client, token).then(
      (k) => {
        if (!alive) return;
        setOn(k);
        setError(null);
      },
      (e) => alive && setError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [client, token, attempt]);

  const turnOff = (kind: NotifyKind | null) => {
    setBusy(true);
    setError(null);
    unsubscribe(client, token, kind)
      .then(setOn, (e) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  const kind = link?.kind ?? null;
  const anyOn = !!on && Object.values(on).some(Boolean);
  return (
    <div className="h-full overflow-y-auto bg-panel-solid p-4 pt-[max(24px,env(safe-area-inset-top))]">
      <main className="mx-auto max-w-md space-y-3">
        <p className="font-bold">
          MakeCalgary<b className="text-accent">Talk</b>
        </p>
        <h1 className="text-[20px] font-bold">Email notifications</h1>
        {on === undefined && !error && <p className="text-muted">Loading…</p>}
        {on === null && (
          <p>
            This link does not work. You can turn emails off on Home → Account → Email notifications, or write to{' '}
            <a href="mailto:hello@makecalgarytalk.com" className="font-semibold text-accent underline">
              hello@makecalgarytalk.com
            </a>
            .
          </p>
        )}
        {on && (
          <>
            <p role="status">
              {!anyOn
                ? 'All email notifications are off.'
                : kind && !on[kind]
                  ? `You will not get ${NOTIFY_SHORT[kind]} emails any more.`
                  : 'Which emails do you want to stop?'}
            </p>
            {kind && on[kind] && (
              <button type="button" disabled={busy} onClick={() => turnOff(kind)} className={`${buttonClass} bg-accent text-on-accent`}>
                Turn off {NOTIFY_SHORT[kind]} emails
              </button>
            )}
            {anyOn && (
              <button type="button" disabled={busy} onClick={() => turnOff(null)} className={`${buttonClass} border border-line bg-chip`}>
                Turn off all emails
              </button>
            )}
            <p className="text-[13px] text-muted">
              Sign-in emails still come when you ask for one. You can turn notifications back on any time on Home → Account → Email notifications.
            </p>
          </>
        )}
        {error && (
          <div className="space-y-2" role="alert">
            <p className="text-accent">{error}</p>
            {on === undefined && (
              <button type="button" onClick={() => setAttempt((a) => a + 1)} className={`${buttonClass} border border-line bg-chip`}>
                Try again
              </button>
            )}
          </div>
        )}
        <a href="/" className="inline-flex min-h-11 items-center font-semibold text-accent underline">
          Go to MakeCalgaryTalk
        </a>
      </main>
    </div>
  );
}
