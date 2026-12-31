import { lazy, Suspense, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccountPanel, useAccount, useAccountSession, useDevUser } from '../modules/accounts';
import { errorMessage, Toaster } from '../modules/common';
import { fetchIsOperator, OperatorPage } from '../modules/ops';

const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel').then((m) => ({ default: m.DevPanel }))) : null;

interface Check {
  userId: string;
  operator: boolean;
}

/**
 * The operator dashboard page (requirement v2.42 §20.1), without the map. The check here only
 * chooses what to show; the server refuses every ops_* call from anyone else.
 */
export function OperatorShell({ client }: { client: SupabaseClient }) {
  useAccountSession(client);
  const devError = useDevUser(client);
  const status = useAccount((s) => s.status);
  const userId = useAccount((s) => s.profile?.userId ?? null);
  const [check, setCheck] = useState<Check | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    document.title = 'Operator dashboard · MakeCalgaryTalk';
  }, []);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetchIsOperator(client).then(
      (operator) => {
        if (!alive) return;
        setCheck({ userId, operator });
        setError(null);
      },
      (e) => alive && setError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [client, userId, attempt]);

  const known = status === 'signedIn' && check !== null && check.userId === userId;
  const allowed = known && check.operator;

  return (
    <div className="flex h-full flex-col bg-panel-solid">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 pt-[max(8px,env(safe-area-inset-top))] pb-2">
        <h1 className="truncate text-[17px] font-bold">Operator dashboard</h1>
        <a href="/" className="flex min-h-10 shrink-0 items-center rounded-full bg-chip px-3 text-[13px] font-semibold">
          Back to Home
        </a>
      </header>
      {!allowed && (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mx-auto max-w-md space-y-3">
            {known ? (
              <p>This page is for operators only.</p>
            ) : userId && error ? (
              <div className="space-y-2" role="alert">
                <p>{error}</p>
                <button type="button" onClick={() => setAttempt((a) => a + 1)} className="min-h-10 rounded-full bg-chip px-3 text-[13px] font-semibold">
                  Try again
                </button>
              </div>
            ) : userId ? (
              <p className="text-muted">Loading…</p>
            ) : (
              <AccountPanel client={client} reason="Sign in with your operator account. Enter the code from the email to stay on this page; the link in it opens Home." />
            )}
            {devError && <p className="text-accent">{devError}</p>}
          </div>
        </div>
      )}
      {/* Kept while signed out, so signing in again brings back what was being written; another account replaces it. */}
      {check?.operator && (
        <div hidden={!allowed} className="min-h-0 flex-1">
          <Suspense fallback={<p className="p-4 text-muted">Loading…</p>}>
            <OperatorPage key={check.userId} client={client} shown={allowed} />
          </Suspense>
        </div>
      )}
      <Toaster />
      {DevPanel && (
        <Suspense fallback={null}>
          {/* In the header: at the bottom it covers the buttons of a question on phones. */}
          <DevPanel client={client} place="top-[max(10px,env(safe-area-inset-top))] right-34" />
        </Suspense>
      )}
    </div>
  );
}
