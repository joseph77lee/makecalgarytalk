import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccountPanel, useAccount, useAccountSession, useDevUser } from '../modules/accounts';
import { BottomSheet, getSupabaseClient, readSupabaseConfig, Toaster, useServerTimeRefresh } from '../modules/common';
import { MyHouseCard } from '../modules/houses';
import { CrierCard } from '../modules/questions';
import { useMyMaterials } from '../modules/materials';
import { BoardSheet, NoticeSheet, PlacesList, useBoards, WriteSheet, type Place, type Viewer } from '../modules/talk';
import { BottomNav, type Tab } from './BottomNav';

// Dev-only panel: the import is inside a DEV check so production builds leave it out.
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel').then((m) => ({ default: m.DevPanel }))) : null;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel px-3 py-2.5">
      <h1 className="mb-1.5 text-[17px] font-bold">{title}</h1>
      {children}
    </section>
  );
}

/** The Town Crier's card style from the prototype: red megaphone, small caption, one strong line. */
function CrierLine({ caption, line }: { caption: string; line: string }) {
  return (
    <section className="panel flex items-center gap-2.5 px-3 py-2.5">
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true" className="flex-none">
        <circle cx="17" cy="17" r="17" fill="#c23b2c" />
        <path d="M9 15h5l7-5v14l-7-5H9z" fill="#fff" />
        <path d="M24 13c1.6 1.2 1.6 6.8 0 8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </svg>
      <div>
        <small className="block text-[12.5px] text-muted">{caption}</small>
        <strong className="block text-[14.5px] leading-snug font-semibold">{line}</strong>
      </div>
    </section>
  );
}

function useViewer(): Viewer {
  const status = useAccount((s) => s.status);
  const profile = useAccount((s) => s.profile);
  if (status !== 'signedIn') return 'signedOut';
  return profile?.displayName && profile.communityCode ? 'ready' : 'needsSetup';
}

/** Feeds and Materials follow the signed-in user and their community. */
function useAccountChanges(client: SupabaseClient) {
  const userId = useAccount((s) => s.profile?.userId ?? null);
  const community = useAccount((s) => s.profile?.communityCode ?? null);
  const invalidate = useBoards((s) => s.invalidate);
  const refreshMaterials = useMyMaterials((s) => s.refresh);
  const clearMaterials = useMyMaterials((s) => s.clear);
  useEffect(() => {
    invalidate();
    if (userId) void refreshMaterials(client);
    else clearMaterials();
  }, [client, userId, community, invalidate, refreshMaterials, clearMaterials]);
}

interface OpenPlace {
  place: Place;
  highlightId?: string;
}

function Screen({ tab, client, onOpen }: { tab: Tab; client: SupabaseClient; onOpen: (p: OpenPlace) => void }) {
  const viewer = useViewer();
  const userId = useAccount((s) => s.profile?.userId ?? null);
  switch (tab) {
    case 'map':
      // Until the map is built (M4) the places list is the way into the boards.
      return (
        <>
          <CrierCard
            client={client}
            canAnswer={viewer === 'ready'}
            blockedText={viewer === 'signedOut' ? 'Sign in on Home to answer.' : 'Choose your name and community on Home to answer.'}
            userKey={userId ?? 'visitor'}
          />
          <PlacesList onOpen={(place) => onOpen({ place })} />
        </>
      );
    case 'market':
      return <CrierLine caption="Neighbour market" line="The market opens when the railway arrives." />;
    case 'home':
      // Home: my house first, then my account (requirement.md v2.1 §7.1; the map flies here in M4).
      return viewer === 'ready' ? (
        <>
          {/* Keyed by user: a different signed-in user always loads their own house. */}
          <MyHouseCard key={userId ?? 'none'} client={client} />
          <Card title="Account">
            <AccountPanel client={client} />
          </Card>
        </>
      ) : (
        <Card title="Home">
          <AccountPanel client={client} />
        </Card>
      );
  }
}

/** The sheets over the map: a board, the notices, or the write sheet. */
function Sheets({
  client,
  open,
  writing,
  onOpen,
  onWriting,
  onPosted,
}: {
  client: SupabaseClient;
  open: OpenPlace | null;
  writing: boolean;
  onOpen: (p: OpenPlace | null) => void;
  onWriting: (on: boolean) => void;
  onPosted: (postId: string) => void;
}) {
  const viewer = useViewer();
  const profile = useAccount((s) => s.profile);
  const myCommunity = profile?.communityCode && profile.communityName ? { code: profile.communityCode, name: profile.communityName } : null;
  return (
    <>
      {open?.place === 'fort' && (
        <BoardSheet
          client={client}
          viewer={viewer}
          community={null}
          title="Fort Calgary"
          subtitle="Everything Calgary residents post"
          myCommunity={myCommunity}
          highlightId={open.highlightId}
          onWrite={() => onWriting(true)}
          onClose={() => onOpen(null)}
        />
      )}
      {open?.place === 'notices' && <NoticeSheet client={client} onClose={() => onOpen(null)} />}
      {writing &&
        (viewer === 'ready' ? (
          <WriteSheet client={client} hallName={null} onPosted={onPosted} onClose={() => onWriting(false)} />
        ) : (
          <BottomSheet title="Join your neighbours" onClose={() => onWriting(false)}>
            <AccountPanel client={client} reason="Sign in to share news with your neighbours." />
          </BottomSheet>
        ))}
    </>
  );
}

function Shell({ client }: { client: SupabaseClient }) {
  const [tab, setTab] = useState<Tab>('map');
  const [open, setOpen] = useState<OpenPlace | null>(null);
  const [writing, setWriting] = useState(false);
  useAccountSession(client);
  useServerTimeRefresh(client);
  useAccountChanges(client);
  const devError = useDevUser(client);

  return (
    <div className="flex h-full flex-col">
      <div className="tilt-top" aria-hidden="true" />
      <div className="tilt-bottom" aria-hidden="true" />
      {/* Top stack, left on wide screens like the prototype (the map will fill the rest in M4). */}
      <header className="relative w-full max-w-[440px] px-3 pt-[max(12px,env(safe-area-inset-top))]">
        <div className="panel flex items-center justify-between gap-2 px-3 py-[9px]">
          <span className="text-[19px] font-bold tracking-[-0.01em]">
            MakeCalgary<b className="text-accent">Talk</b>
          </span>
          {/* Era chip: fixed text until the era comes from the server (M4). */}
          <span className="whitespace-nowrap rounded-full bg-accent px-2.5 py-1 text-[12.5px] font-semibold text-on-accent">
            Ch. 1 · Fort Era 1875
          </span>
        </div>
      </header>
      <main className="relative flex w-full max-w-[440px] flex-1 flex-col gap-2 overflow-y-auto px-3 py-2">
        {devError && (
          <p className="panel px-3 py-2.5 text-sm text-accent" role="alert">
            {devError}
          </p>
        )}
        <Screen tab={tab} client={client} onOpen={setOpen} />
      </main>
      <footer className="relative flex justify-center px-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <BottomNav active={tab} onChange={setTab} onWrite={() => setWriting(true)} showMarket={false} />
      </footer>
      <Sheets
        client={client}
        open={open}
        writing={writing}
        onOpen={setOpen}
        onWriting={setWriting}
        onPosted={(postId) => {
          setWriting(false);
          setTab('map');
          setOpen({ place: 'fort', highlightId: postId });
        }}
      />
      <Toaster />
      {DevPanel && (
        <Suspense fallback={null}>
          <DevPanel client={client} />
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
