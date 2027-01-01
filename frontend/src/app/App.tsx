import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccountPanel, CommunityLine, SessionEnded, StandingNotice, useAccount, useAccountSession, useDevUser } from '../modules/accounts';
import { BottomSheet, dayPart, dayPhase, ErrorBoundary, getSupabaseClient, MapBroken, MapLoadingOverlay, readSupabaseConfig, showToast, Toaster, useNow, useServerTime, useServerTimeRefresh, type DayPart } from '../modules/common';
import { DevClockPanel } from './DevClock';
import { useDevClock } from './useDevClock';
import { HouseSheet, MyHouseCard } from '../modules/houses';
import { isFestival, loadLookbook, loadMapView, loadVisualShowcase, useMapData, type MapWeather } from '../modules/map';
import { foundLine, HIDDEN_PLACES, JournalCard, jobTitle, useDiscovery, type HiddenPlace, type Job } from '../modules/discovery';
import { declareAdult, HouseMarketSection, MarketScreen, MyMarketCard, subscribeTradeLive, TrustedTraderBadge, useHouseMarketShown, useMarket } from '../modules/market';
import { SupportCard, usePayments } from '../modules/payments';
import { NotifySettings, UnsubscribePage, unsubscribeLink } from '../modules/notify';
import { isOperatorPage, OperatorCard, trackVisit } from '../modules/ops';
import { OperatorShell } from './OperatorShell';
import { InstallPrompt, InviteCard, InviteWelcome, useGrowth, useInviteClaim } from '../modules/growth';
import { ArrivalOverlay, EraAboutSheet, EraChip, EraProgress, MuseumBanner, useEras } from '../modules/eras';
import { devWeatherOverride, HoldTheWall, useWeather, WeatherTicker } from '../modules/weather';
import { progressLine, type CommunityStage } from '../modules/communities';
import { CrierCard, isCrierDismissed, setCrierDismissed, useToday } from '../modules/questions';
import { BuildSection } from '../modules/construction';
import { PollsStrip } from '../modules/polls';
import { BlockedNeighboursCard, HouseSocial, MySocialCard, ReturnSummary, useFavourites, useHouseSocialState } from '../modules/social';
import { useMyMaterials } from '../modules/materials';
import { audienceText, BoardSheet, NoticeSheet, PlacesList, useBoards, WriteSheet, type HallPlace, type Place, type Viewer } from '../modules/talk';
import { BottomNav, type Tab } from './BottomNav';

// Dev-only panel: the import is inside a DEV check so production builds leave it out.
const MapView = lazy(loadMapView);

const Lookbook = import.meta.env.DEV ? lazy(loadLookbook) : null;
const VisualShowcase = import.meta.env.DEV ? lazy(loadVisualShowcase) : null;
const DevPanel = import.meta.env.DEV ? lazy(() => import('./DevPanel').then((m) => ({ default: m.DevPanel }))) : null;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel px-3 py-2.5">
      <h1 className="mb-1.5 text-[17px] font-bold">{title}</h1>
      {children}
    </section>
  );
}

/** A house sheet (requirement v2.30): house and actions on top, then Talk / Market / Guestbook tabs. */
function HouseView({
  client,
  houseId,
  mine,
  canWrite,
  viewer,
  onClose,
}: {
  client: SupabaseClient;
  houseId: string;
  mine: boolean;
  canWrite: boolean;
  viewer: string;
  onClose: () => void;
}) {
  const social = useHouseSocialState(client, houseId, mine, canWrite);
  const marketShown = useHouseMarketShown(client, houseId, viewer);
  const entries = social.data?.guestbook.length;
  return (
    <HouseSheet
      client={client}
      houseId={houseId}
      nameBadge={<TrustedTraderBadge client={client} houseId={houseId} viewer={viewer} />}
      actions={<HouseSocial client={client} houseId={houseId} mine={mine} canWrite={canWrite} part="actions" state={social} />}
      tabs={[
        ...(marketShown ? [{ id: 'market', label: 'Market', content: <HouseMarketSection client={client} houseId={houseId} viewer={viewer} /> }] : []),
        {
          id: 'guestbook',
          label: entries ? `Guestbook (${entries})` : 'Guestbook',
          content: <HouseSocial client={client} houseId={houseId} mine={mine} canWrite={canWrite} part="guestbook" state={social} />,
        },
      ]}
      onClose={onClose}
    />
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

type OpenPlace =
  | { place: Place; highlightId?: string; postId?: string }
  | { place: 'house'; houseId: string }
  | { place: 'hall'; codes: string[]; name: string }
  | { place: 'list' };

/**
 * Development only: `?phase=day|sunset|night` and `?season=…` override the server values to check
 * the map's looks (requirement.md v2.1 §19.7: the test controls are dev-only).
 */
function devMapOverride<P extends string, S extends string>(phase: P, season: S, part: DayPart): { phase: P; season: S; part: DayPart } {
  if (!import.meta.env.DEV) return { phase, season, part };
  const q = new URLSearchParams(window.location.search);
  const p = q.get('phase');
  const ss = q.get('season');
  return {
    phase: (p === 'day' || p === 'sunset' || p === 'night' ? p : phase) as P,
    part: p === 'day' ? 'afternoon' : p === 'sunset' ? 'dusk' : p === 'night' ? 'night' : part,
    season: (ss === 'spring' || ss === 'summer' || ss === 'autumn' || ss === 'winter' ? ss : season) as S,
  };
}

/** Development only: `?festival=1|0` forces the December festival on or off. */
function devFestivalOverride(live: boolean): boolean {
  if (!import.meta.env.DEV) return live;
  const f = new URLSearchParams(window.location.search).get('festival');
  return f === '1' ? true : f === '0' ? false : live;
}

/** The post id of a shared link (`?post=<uuid>`), if any. */
function linkedPost(): string | null {
  const id = new URLSearchParams(window.location.search).get('post');
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/** A shared house link (?house=<id>) opens that house (link previews, requirement §14). */
function linkedHouse(): string | null {
  const id = new URLSearchParams(window.location.search).get('house');
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

const PROLOGUE_KEY = 'mct.prologueSeen';
const HEADER_COLLAPSED_KEY = 'mct.headerCollapsed';
/** How often the weather is read again (the server syncs ECCC every 30 minutes). */
const WEATHER_REFRESH_MS = 10 * 60_000;

function readHeaderCollapsed(): boolean {
  try {
    return localStorage.getItem(HEADER_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Prologue: Mohkinstsis (requirement.md v2.1 §5.1, §5.2): a short, respectful introduction of the
 * land on the first visit, then the Fort Era. Facts to be checked against official sources (M15).
 */
function Prologue({ forceOpen = false, onCloseForce }: { forceOpen?: boolean; onCloseForce?: () => void }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(PROLOGUE_KEY) === null;
    } catch {
      return false;
    }
  });
  if (!open && !forceOpen) return null;
  const close = () => {
    try {
      localStorage.setItem(PROLOGUE_KEY, '1');
    } catch {
      // Private mode: shown again next time.
    }
    setOpen(false);
    onCloseForce?.();
  };
  return (
    <BottomSheet title="Mohkinstsis" onClose={close}>
      <div className="space-y-3">
        <p>
          Long before the fort, the place where the Bow and Elbow rivers meet was <b>Mohkinstsis</b>, a meeting place of the
          Blackfoot Confederacy, the Tsuut'ina and the Stoney Nakoda.
        </p>
        <p>
          In 1875 the North-West Mounted Police built <b>Fort Calgary</b> here. A settlement grew around it, and from it, the city.
        </p>
        <p className="text-muted">Pitch your tent, share what's happening in your neighbourhood, and watch the town grow with every post.</p>
        <button type="button" onClick={close} className="min-h-11 w-full rounded-xl bg-accent font-semibold text-on-accent">
          Enter the Fort Era
        </button>
      </div>
    </BottomSheet>
  );
}

/** Flies the map to my house when Home opens. */
function useFlyHome(tab: Tab) {
  const mine = useMapData((s) => s.spots.mine);
  const flyTo = useMapData((s) => s.flyTo);
  const known = mine !== null;
  useEffect(() => {
    if (tab !== 'home' || !mine) return;
    flyTo(mine[0], mine[1] + 4, 70);
    // Fly once per visit to Home (and once the map has placed my house), not on every map reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, flyTo, known]);
}

type HomeTab = 'house' | 'badges' | 'market' | 'account';

/** Opens Home right away (my own house tapped on the map or opened from a link, requirement v2.31). */
function GoHome({ onGo }: { onGo: () => void }) {
  useEffect(() => {
    onGo();
  }, [onGo]);
  return null;
}

function Screen({
  tab,
  client,
  onOpen,
  onTab,
  calgaryDay,
  homeTab,
  setHomeTab,
}: {
  tab: Tab;
  client: SupabaseClient;
  onOpen: (p: OpenPlace) => void;
  onTab: (tab: Tab) => void;
  calgaryDay: string | null;
  homeTab: HomeTab;
  setHomeTab: (t: HomeTab) => void;
}) {
  const viewer = useViewer();
  const profile = useAccount((s) => s.profile);
  const userId = profile?.userId ?? null;
  const userKey = userId ?? 'visitor';
  const today = useToday((s) => s.today);
  const [dismissOverrides, setDismissOverrides] = useState<Record<string, boolean>>({});
  const dismissKey = calgaryDay ? `${userKey}:${calgaryDay}` : null;
  const crierDismissed = dismissKey ? (dismissOverrides[dismissKey] ?? isCrierDismissed(userKey, calgaryDay)) : false;
  const setDismissed = (hidden: boolean) => {
    setCrierDismissed(userKey, calgaryDay, hidden);
    if (dismissKey) setDismissOverrides((prev) => ({ ...prev, [dismissKey]: hidden }));
  };
  const myLevel = useMapData((s) => s.houses.find((h) => h.mine)?.level ?? 1);
  // Yard slots by level (requirement.md v2.1 §9): Lv4 one, Lv6 three; the server checks again.
  const yardSlots = myLevel >= 6 ? 3 : myLevel >= 4 ? 1 : 0;
  // From an invite link: offer the inviter's community first.
  const invite = useGrowth((s) => s.preview);
  // Supporting the site (requirement §17): my state, reloaded when Home opens.
  const paymentsMe = usePayments((s) => s.me);
  const loadPayments = usePayments((s) => s.load);
  useEffect(() => {
    if (tab === 'home' && viewer === 'ready') void loadPayments(client);
  }, [tab, viewer, client, loadPayments]);
  const suggested = invite?.communityCode && invite.communityName ? { code: invite.communityCode, name: invite.communityName, by: invite.inviterName } : null;
  switch (tab) {
    case 'map':
      // The map is behind; the crier card and compact map controls float over it.
      return (
        <>
          {viewer !== 'ready' && <InviteWelcome />}
          <CrierCard
            client={client}
            canAnswer={viewer === 'ready'}
            blockedText={viewer === 'signedOut' ? 'Sign in or join to answer today’s question and build your house.' : 'Choose your name and community to answer.'}
            userKey={userKey}
            communityCode={profile?.communityCode ?? null}
            communityName={profile?.communityName ?? null}
            dismissed={crierDismissed}
            onDismiss={() => setDismissed(true)}
            onSignIn={() => onTab('home')}
            signInLabel={viewer === 'signedOut' ? 'Sign in / Join' : 'Finish setup'}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => onOpen({ place: 'list' })} className="panel self-start px-3 py-1.5 text-[13px] font-semibold">
              Places list
            </button>
            {crierDismissed && today && (
              <button
                type="button"
                onClick={() => setDismissed(false)}
                aria-label="Show today's question"
                className="panel inline-flex items-center gap-1.5 self-start px-2.5 py-1.5 text-[13px] font-semibold"
              >
                <svg width="16" height="16" viewBox="0 0 34 34" aria-hidden="true" className="flex-none">
                  <circle cx="17" cy="17" r="17" fill="#c23b2c" />
                  <path d="M9 15h5l7-5v14l-7-5H9z" fill="#fff" />
                </svg>
                <span>Today’s question</span>
                {!today.answered && <i className="size-2 rounded-full bg-accent" aria-hidden="true" />}
              </button>
            )}
          </div>
        </>
      );
    case 'market':
      return (
        <MarketScreen
          // Another person (or nobody) signed in: start clean, with no chat of the last one open.
          key={userKey}
          client={client}
          signedIn={viewer === 'ready'}
          communityName={profile?.communityName ?? null}
          userKey={userKey}
          onSignIn={() => onTab('home')}
          onClose={() => onTab('map')}
          onOpenHome={() => {
            setHomeTab('market');
            onTab('home');
          }}
        />
      );
    case 'home':
      // Home: close button back to map + sub-tabs so My House, clickable My Talk, and Guestbook are one tap away.
      return viewer === 'ready' ? (
        <>
          <section className="panel space-y-2 px-3 py-2.5" aria-label="Home header">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-[17px] font-bold">Home</h1>
              <button
                type="button"
                onClick={() => onTab('map')}
                aria-label="Back to map"
                title="Back to map"
                className="grid size-9 place-items-center rounded-full border border-line bg-chip text-ink hover:border-accent/40"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <CommunityLine client={client} />
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-chip p-1" role="tablist" aria-label="Home sections">
              {(
                [
                  ['house', 'House & Talk'],
                  ['badges', 'Badges & Yard'],
                  ['market', 'Market'],
                  ['account', 'Account'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={homeTab === id}
                  onClick={() => setHomeTab(id)}
                  className={`min-h-9 rounded-lg px-1 text-[12.5px] leading-tight font-semibold transition-colors ${
                    homeTab === id ? 'bg-panel text-ink shadow-sm' : 'text-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {homeTab === 'house' && (
            <>
              {/* Keyed by user: a different signed-in user always loads their own house. */}
              <MyHouseCard
                key={userId ?? 'none'}
                client={client}
                skins={paymentsMe?.skins ?? []}
                onOpenPost={(postId) => onOpen({ place: 'fort', postId })}
              />
              <MySocialCard key={`guestbook-${userId ?? 'none'}`} client={client} yardSlots={yardSlots} section="guestbook" />
            </>
          )}
          {homeTab === 'badges' && (
            <>
              <MySocialCard key={`badges-${userId ?? 'none'}`} client={client} yardSlots={yardSlots} section="badges" />
              <JournalCard key={`journal-${userId ?? 'none'}`} client={client} />
            </>
          )}
          {homeTab === 'market' && <MyMarketCard key={`market-${userId ?? 'none'}`} client={client} />}
          {homeTab === 'account' && (
            <>
              <InviteCard client={client} userKey={userId ?? 'none'} />
              <SupportCard client={client} onDeclareAdult={() => declareAdult(client).then(() => undefined)} />
              <NotifySettings key={`notify-${userId ?? 'none'}`} client={client} />
              <BlockedNeighboursCard key={`blocked-${userId ?? 'none'}`} client={client} />
              <OperatorCard client={client} userKey={userId ?? 'none'} />
              <Card title="Account">
                <AccountPanel client={client} />
              </Card>
            </>
          )}
        </>
      ) : (
        <>
          <InviteWelcome />
          <section className="panel space-y-2.5 px-3 py-2.5" aria-label="Home">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-[17px] font-bold">Home</h1>
              <button
                type="button"
                onClick={() => onTab('map')}
                aria-label="Back to map"
                title="Back to map"
                className="grid size-9 place-items-center rounded-full border border-line bg-chip text-ink hover:border-accent/40"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <AccountPanel client={client} suggested={suggested} />
          </section>
        </>
      );
  }
}

/** Halls on the map, for the places list: small halls (alley) and village halls. */
function hallsFrom(stages: CommunityStage[]): HallPlace[] {
  const out: HallPlace[] = [];
  for (const s of stages) {
    if (s.stage !== 'flag') out.push({ id: s.code, codes: [s.code], name: s.name, line: s.stage === 'alley' ? 'Small hall' : 'Village hall' });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** A community's hall by name, once it has one (requirement.md v2.1 §7.6). */
function hallName(stages: CommunityStage[], code: string | null): string | null {
  const s = code ? stages.find((x) => x.code === code) : undefined;
  if (!s || s.stage === 'flag') return null;
  return s.stage === 'alley' ? `the ${s.name} hall` : `the ${s.name} village hall`;
}

/** Who builds at a hall: an independent village builds its own; a small hall builds with the fort. */
function hallPolity(stages: CommunityStage[], codes: string[]): string | null {
  const s = stages.find((x) => x.code === codes[0]);
  if (!s) return null;
  return s.stage === 'flag' || s.stage === 'alley' ? null : `c:${s.code}`;
}

/** A hall's subtitle: whose posts, and how far to the next stage. */
function hallSubtitle(stages: CommunityStage[], codes: string[]): string {
  const lines = codes.map((c) => stages.find((s) => s.code === c)).filter((s): s is CommunityStage => !!s);
  if (lines.length === 0) return 'Posts by residents of this community';
  return `Posts by ${lines[0].name} residents · ${progressLine(lines[0])}`;
}

/** The sheets over the map: a board, the notices, or the write sheet. */
function Sheets({
  client,
  open,
  writing,
  marketOpen,
  onOpen,
  onWriting,
  onPosted,
  onTab,
  onOpenAbout,
  onGoHome,
}: {
  client: SupabaseClient;
  open: OpenPlace | null;
  writing: boolean;
  marketOpen: boolean;
  onOpen: (p: OpenPlace | null) => void;
  onWriting: (on: boolean) => void;
  onPosted: (postId: string) => void;
  onTab: (tab: Tab) => void;
  onOpenAbout: () => void;
  onGoHome: () => void;
}) {
  const viewer = useViewer();
  // Right after a shared link opens, nobody knows yet who is looking: do not tell a resident to sign in.
  const unknown = useAccount((s) => s.status === 'loading' || (s.status === 'signedIn' && !s.profile && !s.error));
  const boardViewer = unknown ? 'loading' : viewer;
  const profile = useAccount((s) => s.profile);
  const userKey = profile?.userId ?? 'visitor';
  const houses = useMapData((s) => s.houses);
  // A deleted post also leaves the map (speech bubble, badge, signposts).
  const reloadMap = () => void useMapData.getState().load(client);
  const stages = useMapData((s) => s.stages);
  const hallPlaces = useMemo(() => hallsFrom(stages), [stages]);
  const favouriteKeys = useFavourites((s) => s.keys);
  const myCommunity = profile?.communityCode && profile.communityName ? { code: profile.communityCode, name: profile.communityName } : null;
  const hasMyHouse = viewer === 'ready' && houses.some((h) => h.mine);
  // Writing from another community's hall: the post will not show there.
  const otherHall = open?.place === 'hall' && myCommunity && !open.codes.includes(myCommunity.code) ? hallName(stages, open.codes[0]) : null;
  const openHallPolity = open?.place === 'hall' ? hallPolity(stages, open.codes) : null;
  return (
    <>
      {open?.place === 'list' && (
        <BottomSheet title="Places" onClose={() => onOpen(null)}>
          <PlacesList
            onOpen={(place) => onOpen({ place })}
            halls={hallPlaces}
            onOpenHall={(codes, name) => onOpen({ place: 'hall', codes, name })}
            myCommunityCode={myCommunity?.code ?? null}
            marketOpen={marketOpen}
            onOpenMarket={() => {
              onOpen(null);
              onTab('market');
            }}
            hasMyHouse={hasMyHouse}
            onOpenMyHouse={() => {
              onOpen(null);
              onTab('home');
            }}
          />
        </BottomSheet>
      )}
      {open?.place === 'house' && houses.some((h) => h.mine && h.id === open.houseId) && <GoHome onGo={onGoHome} />}
      {open?.place === 'house' && !houses.some((h) => h.mine && h.id === open.houseId) && (
        <HouseView
          client={client}
          houseId={open.houseId}
          mine={false}
          canWrite={viewer === 'ready'}
          viewer={`${viewer}:${profile?.userId ?? ''}`}
          onClose={() => onOpen(null)}
        />
      )}
      {open?.place === 'fort' && (
        <BoardSheet
          onPostsChanged={reloadMap}
          client={client}
          viewer={boardViewer}
          community={null}
          title="Fort Calgary"
          subtitle="Everything Calgary residents post"
          myCommunity={myCommunity}
          highlightId={'highlightId' in open ? open.highlightId : undefined}
          openPostId={'postId' in open ? open.postId : undefined}
          favouriteKeys={favouriteKeys}
          secondaryTab={{
            label: 'Votes & Polls',
            content: (
              <>
                <BuildSection client={client} polity="settlement" canVote={viewer === 'ready'} userKey={userKey} />
                <PollsStrip client={client} canVote={viewer === 'ready'} userKey={userKey} />
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-chip/70 px-3 py-2 text-xs">
                  <span className="text-muted">Looking for era arrival replay or the Era Museum?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onOpen(null);
                      onOpenAbout();
                    }}
                    className="shrink-0 font-semibold text-accent underline"
                  >
                    Era Roadmap
                  </button>
                </div>
              </>
            ),
          }}
          onWrite={() => onWriting(true)}
          onClose={() => onOpen(null)}
        />
      )}
      {open?.place === 'hall' && (
        <BoardSheet
          onPostsChanged={reloadMap}
          client={client}
          viewer={boardViewer}
          community={open.codes[0]}
          members={open.codes.length > 1 ? open.codes.map((c) => ({ code: c, name: stages.find((s) => s.code === c)?.name ?? c })) : undefined}
          title={open.codes.length > 1 ? `${open.name} village hall` : `${open.name} hall`}
          subtitle={hallSubtitle(stages, open.codes)}
          secondaryTab={
            openHallPolity
              ? {
                  label: 'Village Build',
                  content: <BuildSection client={client} polity={openHallPolity} canVote={viewer === 'ready'} userKey={userKey} />,
                }
              : undefined
          }
          myCommunity={myCommunity}
          favouriteKeys={favouriteKeys}
          onWrite={() => onWriting(true)}
          onClose={() => onOpen(null)}
        />
      )}
      {open?.place === 'notices' && <NoticeSheet client={client} onClose={() => onOpen(null)} />}
      {writing &&
        (viewer === 'ready' ? (
          <WriteSheet
            client={client}
            audience={myCommunity ? audienceText(myCommunity.name, hallName(stages, myCommunity.code), otherHall) : undefined}
            onPosted={onPosted}
            onClose={() => onWriting(false)}
          />
        ) : (
          <BottomSheet title="Join your neighbours" onClose={() => onWriting(false)}>
            <AccountPanel client={client} reason="Sign in to share news with your neighbours." />
          </BottomSheet>
        ))}
    </>
  );
}

/** Desktop / wide viewport (>= 768px): panels sit on the left so the 3D village stays live and interactive beside them. */
function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => (typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : false));
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

function Shell({ client }: { client: SupabaseClient }) {
  const isDesktop = useIsDesktop();
  const [tab, setTab] = useState<Tab>('map');
  const [homeTab, setHomeTab] = useState<HomeTab>('house');
  // A shared link (?post=<id>) opens Fort Calgary with that post (requirement.md v2.1 §7.1).
  const [open, setOpen] = useState<OpenPlace | null>(() => {
    const id = linkedPost();
    if (id) return { place: 'fort', postId: id };
    const house = linkedHouse();
    return house ? { place: 'house', houseId: house } : null;
  });
  const [writing, setWriting] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [prologueOpen, setPrologueOpen] = useState(false);
  const [headerCollapsed, setHeaderCollapsed] = useState(readHeaderCollapsed);
  const toggleHeader = () => {
    setHeaderCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HEADER_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Private mode: keep in-memory state only.
      }
      return next;
    });
  };
  useAccountSession(client);
  useServerTimeRefresh(client);
  useAccountChanges(client);
  const devError = useDevUser(client);
  useFlyHome(tab);
  const loadMap = useMapData((s) => s.load);
  const markFortSeen = useMapData((s) => s.markFortSeen);
  const userId = useAccount((s) => s.profile?.userId ?? null);
  const season = useServerTime((s) => s.value?.season ?? 'winter');
  const sun = useServerTime((s) => s.value);
  const offsetMs = useServerTime((s) => s.offsetMs);
  const now = useNow(60_000);
  const devClock = useDevClock();
  const mapNow = sun && devClock.minutes !== null ? new Date(sun.nextDayStart.getTime() - (1440 - devClock.minutes) * 60_000) : new Date(now.getTime() + offsetMs);
  const livePhase = sun ? dayPhase(mapNow, sun.sunrise, sun.sunset) : 'day';
  const livePart = sun ? dayPart(mapNow, sun.sunrise, sun.sunset, sun.nextDayStart) : 'afternoon';
  const { phase, season: shownSeason, part } = devMapOverride(livePhase, season, livePart);
  // Real Calgary weather (requirement.md v2.3 §15.2), refreshed every 10 minutes.
  const loadWeather = useWeather((s) => s.load);
  useEffect(() => {
    void loadWeather(client);
    const id = window.setInterval(() => void loadWeather(client), WEATHER_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [client, loadWeather]);
  const recordSeen = useWeather((s) => s.seen);
  useEffect(() => void recordSeen(client, userId), [client, recordSeen, userId]);
  const liveWeather = useWeather((s) => s.value);
  const weather = useMemo(() => devWeatherOverride(liveWeather, window.location.search, import.meta.env.DEV), [liveWeather]);
  const mapWeather = useMemo<MapWeather>(() => {
    // A forced dev season without a forced snow cover shows that season's usual ground.
    const q = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null;
    const forcedSeason = q?.has('season') && !q.has('snow');
    const snow = forcedSeason ? (shownSeason === 'winter' ? 1 : 0) : (weather?.snowCover ?? (shownSeason === 'winter' ? 0.8 : 0));
    return { state: weather?.state ?? 'clear', snow };
  }, [weather, shownSeason]);
  // The map reloads when the user changes, on tab changes, and after writing; the era with it.
  const loadEras = useEras((s) => s.load);
  useEffect(() => {
    void loadMap(client);
    void loadEras(client);
  }, [client, loadMap, loadEras, userId, tab, writing]);
  const residents = useMapData((s) => s.residents);
  const shownEra = useEras((s) => s.shown);
  // The arrival cutscene: plays by itself once for residents who were here before the era came.
  const cutscenePlaying = useEras((s) => (s.playing !== null && !s.done ? s.playKey : null));
  const finishCutscene = useEras((s) => s.finish);
  const arrival = useEras((s) => s.status?.arrival ?? null);
  const autoPlayed = useRef(false);
  useEffect(() => {
    if (arrival && userId && tab === 'map' && !autoPlayed.current) {
      autoPlayed.current = true;
      useEras.getState().play(arrival.n, true);
    }
  }, [arrival, userId, tab]);
  const inCutscene = useEras((s) => s.playing !== null || s.museum !== null);
  // The Market tab appears once the operator switch opens the marketplace (requirement §13.1).
  const marketOpen = useEras((s) => s.status?.marketOpen === true);
  // Traders' stalls & unread trade badge, refreshed with the map and tab changes.
  const loadStalls = useMarket((s) => s.loadStalls);
  const loadUnread = useMarket((s) => s.loadUnread);
  const stalls = useMarket((s) => s.stalls);
  const marketUnread = useMarket((s) => s.unreadCount);
  useEffect(() => {
    if (marketOpen) {
      void loadStalls(client);
      if (userId) void loadUnread(client);
    }
  }, [client, loadStalls, loadUnread, marketOpen, tab, userId]);
  // Live trade chat (requirement v2.12): one private Realtime channel per signed-in resident.
  const liveSignal = useMarket((s) => s.liveSignal);
  useEffect(() => {
    if (!marketOpen || !userId) return;
    return subscribeTradeLive(client, userId, (tradeId) => liveSignal(client, tradeId));
  }, [client, liveSignal, marketOpen, userId]);
  const clearMine = useMarket((s) => s.clearMine);
  useEffect(() => {
    if (!userId) clearMine();
  }, [clearMine, userId]);
  const mapMarket = useMemo(() => ({ open: marketOpen, stalls: stalls.map((x) => ({ key: x.key, tier: x.tier })) }), [marketOpen, stalls]);
  // If the switch closes while the Market tab is open, show the map.
  const activeTab: Tab = tab === 'market' && !marketOpen ? 'map' : tab;
  // The railway's silhouettes: only while the railway is the next era (never in the museum).
  // Development only: `?era=fort&teaser=1` shows the railway's teaser (stakes and silhouettes) on any data.
  const devTeaser = import.meta.env.DEV && new URLSearchParams(window.location.search).has('teaser');
  const eraTeaser = useEras((s) => (s.status?.next?.key === 'railway' && s.status.next.teaser && s.museum === null) || (devTeaser && s.shown === 'fort'));
  const loadFavourites = useFavourites((s) => s.load);
  useEffect(() => void loadFavourites(userId ? client : null), [client, loadFavourites, userId]);
  const shellViewer = useViewer();
  // Invite links (requirement §6.2): read once, recorded when the newcomer is ready.
  const startGrowth = useGrowth((s) => s.start);
  useEffect(() => startGrowth(client), [client, startGrowth]);
  useInviteClaim(client, shellViewer === 'ready');
  // Back from Stripe Checkout (?support=thanks|cancelled).
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get('support');
    if (r === 'thanks') showToast('Thank you for supporting the town! Your thanks arrive as soon as Stripe confirms.', 'reward');
    else if (r === 'cancelled') showToast('Checkout cancelled. Nothing was charged.');
  }, []);
  const flyTo = useMapData((s) => s.flyTo);
  // My own house is Home (requirement v2.31), not the visitor's house sheet.
  const goHome = useCallback(() => {
    setOpen(null);
    setHomeTab('house');
    setTab('home');
  }, []);
  const openPlace = (p: OpenPlace | null) => {
    if (p?.place === 'house' && useMapData.getState().houses.some((h) => h.mine && h.id === p.houseId)) {
      goHome();
      return;
    }
    if (p?.place === 'fort') {
      markFortSeen();
      flyTo(0, 4, 90);
    }
    if (p?.place === 'notices') flyTo(3, 9);
    if (p?.place === 'hall') {
      const spot = useMapData.getState().spots.halls[p.codes[0]];
      if (spot) flyTo(spot[0], spot[1] + 4, 80);
    }
    setOpen(p);
  };
  useEffect(() => {
    if (linkedPost()) flyTo(0, 4);
  }, [flyTo]);
  // NPC journal and the hidden cat (requirement.md v2.5 §4a, §16): the map reports taps; the
  // discovery module records them (signed-in residents) and the badges they earn.
  const calgaryDay = useServerTime((s) => s.value?.calgaryDay ?? null);
  // Own day-level analytics: one visit per browser and Calgary day (requirement §20.3).
  useEffect(() => {
    if (calgaryDay) trackVisit(client, calgaryDay);
  }, [client, calgaryDay]);
  const festival = useMemo(() => devFestivalOverride(isFestival(calgaryDay)), [calgaryDay]);
  const loadJournal = useDiscovery((s) => s.load);
  useEffect(() => void loadJournal(client), [client, loadJournal, userId]);
  const meet = useDiscovery((s) => s.meet);
  const catFound = useDiscovery((s) => s.findCat);
  const meetNpc = useCallback(
    (job: Job) => {
      if (!userId) return;
      meet(client, job)
        .then((j) => {
          if (!j) return;
          if (j.newBadge) showToast('You met everyone in the fort! A hitching post is on its way to your yard.');
          else showToast(`Met the ${jobTitle(job).toLowerCase()} — added to your Fort journal (${j.met.length}/${j.jobs.length}).`);
        })
        .catch(() => {});
    },
    [client, meet, userId],
  );
  const placeFound = useDiscovery((s) => s.findPlace);
  const foundPlaces = useDiscovery((s) => s.journal?.places);
  const rumours = useMemo(() => HIDDEN_PLACES.map((p) => p.key).filter((k) => !foundPlaces?.includes(k)), [foundPlaces]);
  const findPlace = useCallback(
    (place: HiddenPlace) => {
      if (!userId) return;
      placeFound(client, place)
        .then((j) => j && showToast(foundLine(place, j.places.length, j.newBadge === true)))
        .catch(() => {});
    },
    [client, placeFound, userId],
  );
  const findCat = useCallback(() => {
    if (!userId) return;
    catFound(client)
      .then((j) => j?.newBadge && showToast('You found the fort cat! A cat’s bowl is on its way to your yard.'))
      .catch(() => {});
  }, [client, catFound, userId]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <ErrorBoundary fallback={<MapBroken />}>
      <Suspense fallback={<MapLoadingOverlay pct={18} label="Loading Calgary map…" />}>
        <MapView
        season={shownSeason}
        phase={phase}
        part={part}
        weather={mapWeather}
        onOpenFort={() => openPlace({ place: 'fort' })}
        onOpenNotices={() => openPlace({ place: 'notices' })}
        onOpenHouse={(houseId) => openPlace({ place: 'house', houseId })}
        onOpenHall={(codes, name) => openPlace({ place: 'hall', codes, name })}
        calgaryDay={calgaryDay}
        festival={festival}
        onMeetNpc={meetNpc}
        onFindCat={findCat}
        onFindPlace={findPlace}
        rumours={rumours}
        paused={!isDesktop && (activeTab !== 'map' || open !== null || writing || aboutOpen || prologueOpen) && cutscenePlaying === null}
        era={shownEra}
        eraTeaser={eraTeaser}
        cutscene={cutscenePlaying}
        onCutsceneEnd={finishCutscene}
        market={mapMarket}
        onOpenMarket={() => setTab('market')}
        />
      </Suspense>
      </ErrorBoundary>
      {import.meta.env.DEV && <DevClockPanel clock={devClock} part={part} />}
      <div className="tilt-top" aria-hidden="true" />
      <div className="tilt-bottom" aria-hidden="true" />
      {/* Top stack, left on wide screens like the prototype; the empty space lets taps reach the map. */}
      <ArrivalOverlay client={client} />
      <MuseumBanner client={client} />
      <header className={`pointer-events-none relative w-full max-w-[440px] px-3 pt-[max(12px,env(safe-area-inset-top))] ${inCutscene ? 'invisible' : ''}`}>
        <div className={`panel px-3 ${headerCollapsed ? 'py-1.5' : 'py-[9px]'}`}>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="About MakeCalgaryTalk and era progression"
              className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span className="flex min-w-0 items-center gap-1">
                <span className={`${headerCollapsed ? 'text-[14.5px] sm:text-[16px]' : 'text-[15.5px] sm:text-[19px]'} truncate font-bold tracking-[-0.02em]`}>
                  MakeCalgary<b className="text-accent">Talk</b>
                </span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-muted">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 16v-4M12 8h.01" />
                </svg>
              </span>
              <EraChip />
            </button>
            <button
              type="button"
              onClick={toggleHeader}
              aria-expanded={!headerCollapsed}
              aria-label={headerCollapsed ? 'Expand era banner' : 'Collapse era banner'}
              title={headerCollapsed ? 'Expand banner' : 'Collapse banner'}
              className="grid size-7 flex-none place-items-center rounded-full text-muted hover:bg-chip hover:text-ink"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`transition-transform ${headerCollapsed ? 'rotate-180' : ''}`}
              >
                <path d="M18 15l-6-6-6 6" />
              </svg>
            </button>
          </div>
          <EraProgress residents={residents} compact={headerCollapsed} />
          {!headerCollapsed && <WeatherTicker weather={weather} />}
        </div>
      </header>
      <main
        className={`relative z-10 min-h-0 w-full max-w-[440px] flex-1 overflow-y-auto px-3 py-2 [-webkit-overflow-scrolling:touch] ${
          activeTab === 'map' ? 'pointer-events-none' : 'pointer-events-auto touch-pan-y overscroll-contain'
        } ${inCutscene ? 'invisible' : ''}`}
      >
        <div className="flex flex-col gap-2 pb-6">
          {devError && (
            <p className="panel px-3 py-2.5 text-sm text-accent" role="alert">
              {devError}
            </p>
          )}
          <SessionEnded
            onSignIn={
              activeTab === 'home'
                ? undefined
                : () => {
                    setOpen(null);
                    setTab('home');
                  }
            }
          />
          {weather?.wall.open && <HoldTheWall client={client} weather={weather} signedIn={!!userId} />}
          {userId && <StandingNotice client={client} userKey={userId} />}
          <InstallPrompt ready={shellViewer === 'ready'} />
          <Screen tab={activeTab} client={client} onOpen={openPlace} onTab={setTab} calgaryDay={calgaryDay} homeTab={homeTab} setHomeTab={setHomeTab} />
        </div>
      </main>
      <footer className={`pointer-events-none relative flex justify-center px-2.5 pb-[max(10px,env(safe-area-inset-bottom))] ${inCutscene ? 'invisible' : ''}`}>
        <BottomNav active={activeTab} onChange={setTab} onWrite={() => setWriting(true)} showMarket={marketOpen} marketUnread={userId ? marketUnread : 0} />
      </footer>
      <Sheets
        client={client}
        open={open}
        writing={writing}
        marketOpen={marketOpen}
        onOpen={openPlace}
        onWriting={setWriting}
        onTab={setTab}
        onOpenAbout={() => setAboutOpen(true)}
        onGoHome={goHome}
        onPosted={(postId) => {
          setWriting(false);
          setTab('map');
          flyTo(0, 4);
          setOpen({ place: 'fort', highlightId: postId });
        }}
      />
      {aboutOpen && (
        <EraAboutSheet
          residents={residents}
          onReplay={(n) => useEras.getState().play(n)}
          onMuseum={(key) => useEras.getState().openMuseum(key)}
          onPrologue={() => setPrologueOpen(true)}
          onClose={() => setAboutOpen(false)}
        />
      )}
      <Prologue forceOpen={prologueOpen} onCloseForce={() => setPrologueOpen(false)} />
      {shellViewer === 'ready' && userId && <ReturnSummary key={userId} client={client} userKey={userId} />}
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
  // `?bench=1` is the showcase's model bench tab.
  if (VisualShowcase && ['showcase', 'bench'].some((k) => new URLSearchParams(window.location.search).has(k))) {
    return (
      <Suspense fallback={null}>
        <VisualShowcase />
      </Suspense>
    );
  }
  if (Lookbook && new URLSearchParams(window.location.search).has('lookbook')) {
    return (
      <Suspense fallback={null}>
        <Lookbook />
      </Suspense>
    );
  }
  if (unsubscribeLink(window.location.search)) return <UnsubscribePage client={getSupabaseClient(config.config)} />;
  if (isOperatorPage(window.location.search)) return <OperatorShell client={getSupabaseClient(config.config)} />;
  return <Shell client={getSupabaseClient(config.config)} />;
}
