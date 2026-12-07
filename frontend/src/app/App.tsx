import { useEffect, useMemo, useState } from 'react';
import { hideSplash, splashProgress } from '../modules/common';
import { Avatar, moveTo } from '../modules/avatar';
import { BuildMap, ChangesPanel, StreakBar, changesPanelOpen, isLandmarkKey, type ChangeCard, type ChangeItem } from '../modules/community-state';
import { ActionBar, AttendanceSheet, SessionScreen, Toast, useDailyActions, type ServerCommunityState } from '../modules/daily-actions';
import { mockResidents, mockServerBuildings, simulatedState } from './mockBuildMap';
import { IdentityScreen, ProfileButton, shirtColor, useIdentity } from '../modules/identity';
import { AdminDashboard } from '../modules/admin';
import { track } from '../modules/analytics';
import { InviteFab, InviteSection, arrivedByInvite, inviteNudge, shareOutcomeText, useInvites } from '../modules/invites';
import { installSound, playSound } from '../modules/sound';
import { QuestionPopUp, useQuestion } from '../modules/daily-question';
import { NewspaperPanel, newsBuildingKeys, opensNews, useNews, useTodayPostBubbles } from '../modules/news';
import { MoveSection, ResidencyChip, useResidency } from '../modules/residency';
import { useRanking, weeklyAnnouncement, weeklyCardTitle } from '../modules/ranking';
import { ShareCardDialog, type ShareCard } from '../modules/share-cards';
import { WorldMap } from '../modules/world-map';
import { StartScreen } from './StartScreen';
import { GuideButton } from './Guide';
import { guideDone } from './guideDone';
import { hintsFor } from './hints';
import {
  AnchorReview,
  AssetGallery,
  PicturePrinter,
  IslandDevPanel,
  IslandHud,
  IslandView,
  captureIsland,
  requestLookAt,
  celebrateNewBuilding,
  iceSeason,
  migrationSeason,
  useMockCommunityStore,
  type CommunityViewState,
  type IslandPlan,
} from '../modules/island-view';

const params = new URLSearchParams(window.location.search);
/** `?mock` shows the M1 mock island with its dev panel (no server needed). */
const mockMode = params.has('mock');
/** `?admin` shows the operator dashboard (operators only, checked by the server). */
const adminMode = params.has('admin');

/** `?gallery` shows the Art Pass style samples (M19), no sign-in needed. */
const galleryMode = params.has('gallery');
/** `?pictures` (dev server only) prints the build map's static pictures. */
const picturesMode = import.meta.env.DEV && params.has('pictures');
/** `?anchors[=CODE]` (dev server only) reviews the island anchors on the satellite view (M34). */
const anchorsMode = import.meta.env.DEV && params.has('anchors');

export function App() {
  // sound starts on the first tap and pauses while the page is hidden (§10.5)
  useEffect(() => installSound(), []);
  // screens without a first 3D frame take the first-load splash away themselves (M32)
  useEffect(() => {
    if (galleryMode || picturesMode || anchorsMode || adminMode) hideSplash();
  }, []);
  if (galleryMode) return <AssetGallery />;
  if (picturesMode) return <PicturePrinter />;
  if (anchorsMode) return <AnchorReview />;
  return mockMode ? <MockApp /> : <IdentityGate />;
}

/**
 * The first visit (requirement.md v1.54 §5.1): the World Map behind one card; starting with a
 * community makes the anonymous account (Turnstile), a random villager and picks the community.
 */
function IdentityGate() {
  const status = useIdentity((s) => s.status);
  const init = useIdentity((s) => s.init);
  useEffect(() => {
    void init();
  }, [init]);
  // the account is ready (or the first visit starts): next the map or the island loads
  const accountReady = status !== 'loading';
  useEffect(() => {
    if (accountReady) splashProgress('account');
  }, [accountReady]);
  if (status === 'ready') return adminMode ? <AdminDashboard /> : <LiveApp />;
  return (
    <main className="relative h-dvh w-full overflow-hidden bg-gradient-to-b from-sky-100 to-indigo-50">
      {(status === 'welcome' || status === 'starting') && (
        <StartScreen onPick={(id) => useIdentity.getState().start(() => useResidency.getState().choose(id))} />
      )}
      <IdentityScreen />
    </main>
  );
}

/** The real game: community state from the server, daily actions. */
function LiveApp() {
  const status = useDailyActions((s) => s.status);
  const server = useDailyActions((s) => s.server);
  const view = useDailyActions((s) => s.view);
  const [mapOpen, setMapOpen] = useState(false);
  // "Help build it today" on the build map points at that construction in the action bar for a while.
  const [helpKey, setHelpKey] = useState<string | null>(null);
  useEffect(() => {
    if (!helpKey) return;
    const t = setTimeout(() => setHelpKey(null), 6000);
    return () => clearTimeout(t);
  }, [helpKey]);
  const [worldOpen, setWorldOpen] = useState(false);
  // "Change my community" (§6.4) opens the World Map to pick one.
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeBusy, setChangeBusy] = useState(false);
  const myCommunityId = useResidency((s) => s.status?.play_community?.id ?? null);
  const changesSeen = useIdentity((s) => s.changesSeenToday);
  // the starter guide's ticks (v1.57 §5.3)
  const customized = useIdentity((s) => s.customized);
  const residencyVisitor = useResidency((s) => s.status?.visitor ?? null);
  const invitesMine = useInvites((s) => s.mine);
  const markChangesSeen = useIdentity((s) => s.markChangesSeen);
  const plan = useDailyActions((s) => s.plan);
  const init = useDailyActions((s) => s.init);
  const residencyStatus = useResidency((s) => s.status?.status);
  const ranking = useRanking((s) => s.data);
  const [shareCard, setShareCard] = useState<{ card: ShareCard; island: HTMLCanvasElement | null } | null>(null);
  const member = server?.me?.member === true;
  const homeId = member ? server?.community.id : undefined;
  // Own analytics (§21): today's visit and the community on screen; an invite-link arrival once.
  const shownCode = server?.community.code ?? null;
  useEffect(() => {
    if (status === 'ready') track.visit(shownCode);
  }, [status, shownCode]);
  useEffect(() => {
    if (arrivedByInvite) track.inviteVisit();
  }, []);
  useEffect(() => {
    // Monday: last week's result for "Since yesterday" (§12.1). Cached on the server.
    if (homeId) void useRanking.getState().load();
  }, [homeId]);
  useEffect(() => {
    void init();
    void useResidency.getState().init();
    void useInvites.getState().init();
    // Where the player plays comes from Residency: reload the game when it changes
    // (first check-in, verification, move started/completed/cancelled).
    return useResidency.subscribe((s, prev) => {
      const key = (r: typeof s.status) => (r ? `${r.play_community?.id ?? ''}:${r.visitor}` : null);
      if (prev.status && key(s.status) !== key(prev.status)) {
        void useDailyActions.getState().reload();
        void useInvites.getState().reload(); // badges change with verifications
      }
    });
  }, [init]);

  const invite = () => {
    const name = server?.me?.member ? server.community.name : null;
    void useInvites
      .getState()
      .invite(name)
      .then((o) => {
        if (o === 'shared' || o === 'copied') track.share('invite');
        const text = shareOutcomeText(o);
        if (text) useDailyActions.getState().showToast(text);
      });
  };
  // A nudge for the floating Invite button at a good moment (closest goal wins).
  const waiting = (landmark: boolean) =>
    server?.buildings
      .filter((b) => b.status === 'locked' && b.remaining && b.remaining.residents > 0 && isLandmarkKey(b.key) === landmark)
      .sort((x, y) => (x.remaining?.residents ?? 0) - (y.remaining?.residents ?? 0))[0];
  const closest = waiting(false);
  const closestLandmark = waiting(true);
  const nudge = server
    ? inviteNudge({
        nextLandResidents: server.community.next_land_residents,
        closestBuildingResidents: closest?.remaining?.residents ?? null,
        closestBuildingTitle: closest?.name ?? null,
        closestLandmarkResidents: closestLandmark?.remaining?.residents ?? null,
        closestLandmarkTitle: closestLandmark?.name ?? null,
        builtSinceYesterday: server.changes.built[0]?.title ?? null,
        landGrew: server.changes.land_grew,
      })
    : null;
  // Share cards always name the community; the island picture only when it is that community's island.
  const openCard = (c: ChangeCard, communityName: string) =>
    setShareCard({ card: { ...c, communityName }, island: server?.community.name === communityName ? captureIsland() : null });
  const weekly = member && ranking?.home?.code === server?.community.code ? weeklyAnnouncement(ranking) : null;
  const extraChanges: ChangeItem[] = weekly ? [{ icon: '🏆', text: weekly.text, card: { kind: 'weekly', title: weeklyCardTitle(weekly.rank) } }] : [];
  // No "Since yesterday" panel on the tutorial day: what it lists just happened in front of the player (v1.55 §5.1).
  const panelOpen = !!server?.me?.member && !server.me.tutorial_project && !server.me.tutorial_done_today && changesPanelOpen(server.changes, changesSeen, extraChanges);
  // No welcome card and nothing to tap away on entering (v1.55 §5.1): a new player starts with the
  // Welcome sign tutorial on the action bar; its end is celebrated below.
  const inTutorial = !!server?.me?.member && !!server.me.tutorial_project;
  const tutorialDone = useDailyActions((s) => s.tutorialDone);
  const todayShares = useDailyActions((s) => s.todayShares);
  const [bannerGone, setBannerGone] = useState<number | null>(null);
  // Neighbours had already settled here during my tutorial (their Welcome sign stands): the banner
  // tells me I am joining them when my sign rises and their places appear.
  const othersHere = inTutorial && !!server?.buildings.some((b) => b.key === 'welcome-sign' && b.status === 'built');
  const [joinedNeighbours, setJoinedNeighbours] = useState(false);
  if (othersHere && !joinedNeighbours) setJoinedNeighbours(true);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const builtBanner = tutorialDone !== null && bannerGone !== tutorialDone;
  useEffect(() => {
    if (tutorialDone === null) return;
    playSound('celebrate-built');
    celebrateNewBuilding();
    const t = setTimeout(() => setBannerGone(tutorialDone), 4500);
    return () => clearTimeout(t);
  }, [tutorialDone]);
  // Today's question pops up once the changes panel is out of the way, for players who can still
  // answer it in their own community (§14.1; the server sends none while it is turned off).
  const questionCommunity = status === 'ready' && server?.me?.member && !panelOpen && !inTutorial ? server.community.id : null;
  useEffect(() => {
    if (questionCommunity) void useQuestion.getState().load(questionCommunity, { popUp: true });
  }, [questionCommunity, server?.calgary_day]);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-gradient-to-b from-sky-100 to-indigo-50">
      <>
          {view && plan && server && (
            <Island
              plan={plan}
              state={view}
              communityId={server.community.id}
              ice={iceSeason(server.calgary_day)}
              migration={migrationSeason(server.calgary_day)}
              showAvatar={!!server.me}
              hints={(hasPosts) =>
                hintsFor({
                  mine: !!server.me?.member,
                  inTutorial,
                  communityName: server.community.name,
                  verified: server.me?.visitor === false,
                  linked: server.me?.linked === true,
                  hallBuilt: server.buildings.some((b) => b.key === 'community-hall' && b.status === 'built'),
                  hasPosts,
                  readyTomorrow: server.projects.filter((p) => p.progress + (p.today ?? 0) >= p.required).map((p) => p.title),
                  customized,
                  attendedToday: server.me?.attended_today === true,
                  tutorialDoneToday: server.me?.tutorial_done_today === true,
                  helpedElsewhere: server.me?.helped_elsewhere === true,
                })
              }
              newsBuildings={newsBuildingKeys(view.buildings.filter((b) => b.status === 'built' || b.level > 1).map((b) => b.key))}
              callout={
                // the daily check-in waits on the Welcome sign (v1.55 §7.6d, v1.59): from the day after the tutorial
                server.me?.member && !inTutorial && !server.me.tutorial_done_today && server.me.attended_today === false && view.buildings.some((b) => b.key === 'welcome-sign' && b.status === 'built')
                  ? { buildingKey: 'welcome-sign', label: '✋ Check in', onTap: () => setAttendanceOpen(true) }
                  : null
              }
              onBuildingTap={(key) => {
                // The Community Hall holds the newspaper (v1.55 §11); the Welcome sign is the daily
                // attendance spot with its monthly board (§7.6d), once it stands for me.
                if (opensNews(key)) void useNews.getState().show(server.community.id);
                else if (key === 'welcome-sign' && view.buildings.some((b) => b.key === 'welcome-sign' && b.status === 'built')) setAttendanceOpen(true);
              }}
            />
          )}
          {view && (
            <IslandHud
              state={view}
              left={
                <ProfileButton>
                  <MoveSection onChange={() => setChangeOpen(true)} />
                  <InviteSection onInvite={invite} />
                </ProfileButton>
              }
              right={
                <>
                  <button
                    type="button"
                    onClick={() => setWorldOpen(true)}
                    aria-label="Calgary map"
                    title="Calgary map"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/85 text-lg shadow-sm backdrop-blur"
                  >
                    🗺️
                  </button>
                </>
              }
            />
          )}
          {view && (
            // above the weather chip and the compass in the island's lower-left column (v1.55 §5.3)
            <div className="absolute bottom-[16.5rem] left-3 z-20">
              <GuideButton
                done={guideDone({
                  hasCommunity: !!myCommunityId,
                  customized,
                  mine: !!server?.me?.member,
                  inTutorial,
                  attendedToday: server?.me?.attended_today === true,
                  verified: residencyVisitor === false,
                  helpedElsewhere: server?.me?.helped_elsewhere === true,
                  invited: invitesMine?.invited ?? 0,
                  linked: server?.me?.linked === true,
                  hallBuilt: !!server?.buildings.some((b) => b.key === 'community-hall' && b.status === 'built'),
                })}
              />
            </div>
          )}
          {status === 'ready' && server && (
            <>
              <StreakBar
                streak={server.streak}
                nextLandResidents={server.community.next_land_residents}
                onOpenMap={() => {
                  playSound('ui-click');
                  setMapOpen(true);
                }}
                onInvite={server.me?.member ? invite : undefined}
              >
                <ResidencyChip />
                {!server.me?.member && myCommunityId && (
                  <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-slate-800/85 py-1.5 pl-3 pr-1.5 text-xs text-white shadow-sm backdrop-blur">
                    <span>👀 Visiting {server.community.name}</span>
                    <button
                      type="button"
                      onClick={() => void useDailyActions.getState().reload()}
                      className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-800"
                    >
                      Back home
                    </button>
                  </div>
                )}
              </StreakBar>
              <ActionBar highlightKey={helpKey} />
              {server.me?.member && !inTutorial && (
                // Remounts when the changes panel closes, so the nudge is not shown behind it.
                <InviteFab
                  key={panelOpen ? 'behind-panel' : 'visible'}
                  calgaryDay={server.calgary_day}
                  nudge={panelOpen ? null : nudge}
                  onInvite={invite}
                />
              )}
              {builtBanner && (
                <div role="status" className="pointer-events-none absolute inset-x-0 top-28 z-40 flex justify-center px-4">
                  <p className="rounded-3xl bg-white/95 px-5 py-3 text-center text-sm font-semibold text-slate-800 shadow-lg">
                    🎉 You built it! {joinedNeighbours ? 'Your neighbours are already building here: join them!' : 'Now help build your neighbourhood.'}
                    <span className="mt-1 block text-xs font-normal text-slate-600">From tomorrow, tap your Welcome sign once a day to check in.</span>
                  </p>
                </div>
              )}
              {inTutorial || server.me?.tutorial_done_today ? null : (
                // Only in my own community (visiting elsewhere must not use up today's panel).
                server.me?.member && (
                  <ChangesPanel
                    changes={server.changes}
                    seen={changesSeen}
                    extra={extraChanges}
                    onShare={(c) => openCard(c, server.community.name)}
                    onSeen={() => {
                      // A new building is celebrated on the island once the panel closes (§7.4).
                      if (server.changes.built.length > 0) celebrateNewBuilding();
                      markChangesSeen();
                    }}
                  />
                )
              )}
            </>
          )}
          {attendanceOpen && server && (
            <AttendanceSheet
              communityId={server.community.id}
              communityName={server.community.name}
              mine={!!server.me?.member}
              onCheckedIn={() => {
                playSound('bubble-pop');
                // the "✋ Check in" chip goes away once the state knows (attended_today)
                void useDailyActions.getState().refresh();
              }}
              onClose={() => setAttendanceOpen(false)}
            />
          )}
          {mapOpen && server && view && (
            <BuildMap
              community={server.community}
              streakDays={server.streak.days}
              buildings={server.buildings}
              today={todayShares}
              onClose={() => {
                playSound('ui-close');
                setMapOpen(false);
              }}
              onInvite={server.me?.member ? invite : undefined}
              onHelp={
                server.me?.member
                  ? (key) => {
                      setMapOpen(false);
                      setHelpKey(key);
                    }
                  : undefined
              }
              onSeeOnIsland={(key) => {
                setMapOpen(false);
                requestLookAt(key);
              }}
            />
          )}
      </>
      {status === 'no-community' && residencyStatus === 'new' && (
        // Signed in before but no community yet: the same first-visit card.
        <StartScreen
          onPick={async (id) => {
            const problem = await useResidency.getState().choose(id);
            if (!problem) await useDailyActions.getState().reload();
            return problem;
          }}
        />
      )}
      {changeOpen && (
        // Above the profile sheet it is opened from (that sheet is z-50).
        <div className="fixed inset-0 z-[60]">
          <WorldMap
            myCommunityId={myCommunityId}
            onClose={() => setChangeOpen(false)}
            pick={{
              actionLabel: 'Make this my community',
              closable: true,
              busy: changeBusy,
              onPick: (id) => {
                setChangeBusy(true);
                void useResidency
                  .getState()
                  .choose(id)
                  .then((problem) => {
                    setChangeBusy(false);
                    if (problem) useDailyActions.getState().showToast(problem);
                    else setChangeOpen(false);
                  });
              },
            }}
          />
        </div>
      )}
      {worldOpen && (
        <WorldMap
          myCommunityId={myCommunityId}
          calgaryDay={server?.calgary_day}
          onClose={() => setWorldOpen(false)}
          onShareLastWeek={(e) => e.rank !== null && openCard({ kind: 'weekly', title: weeklyCardTitle(e.rank) }, e.name)}
          onEnter={(id) => {
            setWorldOpen(false);
            if (id !== server?.community.id) void useDailyActions.getState().viewCommunity(id);
          }}
          onInvite={(name) =>
            void useInvites
              .getState()
              .invite(name, 'start')
              .then((o) => {
                const text = shareOutcomeText(o);
                if (text) useDailyActions.getState().showToast(text);
              })
          }
        />
      )}
      {shareCard && (
        <ShareCardDialog
          card={shareCard.card}
          island={shareCard.island}
          onClose={() => setShareCard(null)}
          onResult={(m) => m && useDailyActions.getState().showToast(m)}
          onShared={(kind) => track.share(kind)}
        />
      )}
      {questionCommunity && server && <QuestionPopUp community={server.community.name} />}
      <NewspaperPanel />
      <SessionScreen />
      <Toast />
    </main>
  );
}

function MockApp() {
  const state = useMockCommunityStore((s) => s.state);
  const plan = useMockCommunityStore((s) => s.plan);
  const loadPlan = useMockCommunityStore((s) => s.loadPlan);
  const [mapOpen, setMapOpen] = useState(false);
  useEffect(() => {
    // `?mock&plan=BLN` shows another community's real shape; `&residents=N` simulates its growth.
    void loadPlan(params.get('plan') ?? undefined).then(() => {
      const n = Number(params.get('residents'));
      const p = useMockCommunityStore.getState().plan;
      if (p && Number.isInteger(n) && n > 0) useMockCommunityStore.getState().update((s) => simulatedState(p, s, n));
    });
  }, [loadPlan]);
  // `?mock&streak=14`: the community streak the mock build map assumes
  const streakDays = Number(params.get('streak') ?? 7);
  const residents = mockResidents(state.landStage);
  return (
    <main className="relative h-dvh w-full overflow-hidden">
      {plan && <Island plan={plan} state={state} />}
      <IslandHud
        state={state}
        right={
          <button type="button" onClick={() => setMapOpen(true)} aria-label="Build map" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/85 text-lg shadow-sm backdrop-blur">
            🌳
          </button>
        }
      />
      <IslandDevPanel />
      {mapOpen && plan && (
        <BuildMap
          community={
            {
              id: 'mock',
              code: plan.code,
              name: plan.name,
              residents,
              land_stage: state.landStage,
              settled: true,
              level: 0,
              persona: plan.persona,
              vitality: state.vitality,
              mini_villagers: state.miniVillagerCount,
              next_land_residents: null,
            } as ServerCommunityState['community']
          }
          streakDays={streakDays}
          buildings={mockServerBuildings(plan, state, streakDays)}
          onClose={() => setMapOpen(false)}
          onHelp={() => setMapOpen(false)}
          onSeeOnIsland={(key) => {
            setMapOpen(false);
            requestLookAt(key);
          }}
        />
      )}
    </main>
  );
}

/** My avatar walks only in the community I play in (not while looking around elsewhere). */
function Island({
  plan,
  state,
  showAvatar = true,
  newsBuildings = [],
  onBuildingTap,
  communityId = null,
  hints,
  ice,
  migration,
  callout = null,
}: {
  plan: IslandPlan;
  state: CommunityViewState;
  /** Hint bubbles for the player's state (v1.55 §7.3), given whether today's posts ride the villagers. */
  hints?: (hasPosts: boolean) => string[];
  /** Community shown (today's local posts ride on the mini villagers, §7.3); null in previews. */
  communityId?: string | null;
  showAvatar?: boolean;
  newsBuildings?: string[];
  onBuildingTap?: (key: string) => void;
  /** Rinks frozen today (from the server's Calgary day, v1.55 §7.6c). */
  ice?: boolean;
  /** Spring or fall migration today (geese may fly over, v1.58 §7.3). */
  migration?: boolean;
  /** A tappable chip over one building (v1.59). */
  callout?: { buildingKey: string; label: string; onTap: () => void } | null;
}) {
  const profile = useIdentity((s) => s.profile);
  const postBubbles = useTodayPostBubbles(communityId);
  const hintList = hints ? hints(postBubbles.length > 0) : [];
  // a stable list for the island (its hint rotation restarts only when the sentences change)
  const hintKey = hintList.join('|');
  const stableHints = useMemo(() => (hintKey ? hintKey.split('|') : []), [hintKey]);
  return (
    <IslandView
      plan={plan}
      state={state}
      onTileTap={showAvatar ? moveTo : undefined}
      onBuildingTap={onBuildingTap}
      newsBuildingKeys={newsBuildings}
      postBubbles={postBubbles}
      hints={stableHints}
      ice={ice}
      migration={migration}
      callout={callout}
      onPostTap={communityId ? () => void useNews.getState().show(communityId) : undefined}
    >
      {showAvatar && <Avatar nickname={profile?.nickname ?? 'You'} shirtColor={shirtColor(profile?.shirt)} look={profile?.look ?? null} />}
    </IslandView>
  );
}
