import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccountPanel, useAccount, useAccountSession, useDevUser } from '../modules/accounts';
import { getSupabaseClient, readSupabaseConfig, useServerTimeRefresh } from '../modules/common';
import { BottomNav, type Tab } from './BottomNav';

// Dev-only panel: the import is inside a DEV check so production builds leave it out.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel').then((m) => ({ default: m.DevPanel }))) : null;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-4 shadow-md backdrop-blur-md">
      <h1 className="mb-2 text-xl font-bold">{title}</h1>
      {children}
    </section>
  );
}

function Screen({ tab, client }: { tab: Tab; client: SupabaseClient }) {
  const status = useAccount((s) => s.status);
  switch (tab) {
    case 'square':
      return (
        <Card title="Calgary Square">
          <p className="text-muted">News and questions from your neighbours will appear here.</p>
        </Card>
      );
    case 'map':
      return (
        <Card title="Map">
          <p className="text-muted">The fort and its settlement are being built.</p>
        </Card>
      );
    case 'write':
      return status === 'signedIn' ? (
        <Card title="Write">
          <p className="text-muted">Posting opens soon.</p>
        </Card>
      ) : (
        <Card title="Write">
          <AccountPanel client={client} reason="Sign in to share news with your neighbours." />
        </Card>
      );
    case 'market':
      return (
        <Card title="Market">
          <p className="text-muted">The neighbour market opens when the railway arrives.</p>
        </Card>
      );
    case 'home':
      return (
        <Card title="Home">
          <AccountPanel client={client} />
        </Card>
      );
  }
}

function Shell({ client }: { client: SupabaseClient }) {
  const [tab, setTab] = useState<Tab>('square');
  useAccountSession(client);
  useServerTimeRefresh(client);
  const devError = useDevUser(client);

  return (
    <div className="flex h-full flex-col">
      <header className="mx-auto w-full max-w-[560px] px-3 pt-[max(12px,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between rounded-2xl border border-line bg-panel px-3 py-2.5 shadow-md backdrop-blur-md">
          <span className="text-[19px] font-bold tracking-tight">
            MakeCalgary<b className="text-accent">Talk</b>
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[560px] flex-1 overflow-y-auto px-3 py-3">
        {devError && (
          <p className="mb-3 rounded-xl bg-panel p-3 text-sm text-accent" role="alert">
            {devError}
          </p>
        )}
        <Screen tab={tab} client={client} />
      </main>
      <footer className="px-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <BottomNav active={tab} onChange={setTab} />
      </footer>
      {DevPanel && (
        <Suspense fallback={null}>
          <DevPanel />
        </Suspense>
      )}
    </div>
  );
}

export function App() {
  const config = useMemo(() => readSupabaseConfig(), []);
  if (!config.ok) {
    return (
      <div className="p-4">
        <Card title="Setup needed">
          <p className="text-muted">Missing settings: {config.missing.join(', ')}. See frontend/.env.example.</p>
        </Card>
      </div>
    );
  }
  return <Shell client={getSupabaseClient(config.config)} />;
}
