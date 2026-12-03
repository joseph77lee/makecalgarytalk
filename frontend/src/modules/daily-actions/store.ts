/**
 * Daily actions session: loads the player's community from the server, runs the
 * optimistic action queue and refreshes when the Calgary day rolls over.
 * Dependencies are injected so the whole flow can be tested with fakes.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { HELP_MESSAGES, helpState, type HelpState } from './helpRule';
import { create } from 'zustand';
import { formatCountdown, msUntil } from '../common';
import type { CommunityViewState, IslandPlan, Tile } from '../island-view';
import {
  REJECT_MESSAGES,
  applyResult,
  batchFailed,
  canAct,
  enqueue,
  initialQueue,
  syncEnergy,
  takeBatch,
  type QueueState,
} from './actionQueue';
import { api, type CommunityListItem, type ServerCommunityState } from './api';
import { toViewState } from './toViewState';
import { todayShares } from './todayHelp';

/** `no-community`: the player has no community yet (Residency finds it) and is not looking around. */
export type SessionStatus = 'loading' | 'no-config' | 'signed-out' | 'no-community' | 'ready' | 'error';

export interface DailyActionsDeps {
  /** Resolves the Supabase client, or null when the app has no configuration. */
  getClient: () => SupabaseClient | null;
  /** Makes sure someone is signed in; returns false if nobody can be (production before M6). */
  ensureSession: (client: SupabaseClient) => Promise<boolean>;
  moveTo: (tile: Tile) => { seq: number };
  /** Calls back once the avatar arrived for `seq`, or after `timeoutMs` (whichever first). */
  whenArrived: (seq: number, cb: () => void, timeoutMs: number) => void;
  /** Loads the community's stored island plan. */
  loadPlan: (code: string) => Promise<IslandPlan>;
  /** Where the avatar walks to help a building (next to its lot), or null if not on the island. */
  siteTile: (plan: IslandPlan, view: CommunityViewState, buildingKey: string) => Tile | null;
  /** The avatar reached the site and works there (`buildingKey`: what is being built). */
  onHelped: (site: Tile, buildingKey: string) => void;
  /** Optional feedback (sounds): a project was tapped, or the tap was refused. */
  feedback?: (kind: 'tap' | 'refused') => void;
  randomId: () => string;
  now: () => Date;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export interface DailyActionsState {
  status: SessionStatus;
  error: string | null;
  communities: CommunityListItem[] | null;
  /** The "look around" list is open (view any community without joining). */
  pickerOpen: boolean;
  server: ServerCommunityState | null;
  view: CommunityViewState | null;
  plan: IslandPlan | null;
  queue: QueueState | null;
  /** Today's helps per building key as a share of the required (v1.60 §7.6), for the bars. */
  todayShares: Record<string, number>;
  toast: { id: number; text: string } | null;
  init: () => Promise<void>;
  /** Reloads where the player plays (after a residency change). */
  reload: () => Promise<void>;
  openLookAround: () => Promise<void>;
  closeLookAround: () => void;
  /** Shows any community, view only. */
  viewCommunity: (communityId: string) => Promise<void>;
  refresh: () => Promise<void>;
  act: (projectIndex: number) => void;
  /** One Welcome sign tutorial help (v1.55 §7.6d): free (no daily energy), the sign rises on the 3rd. */
  actTutorial: () => void;
  /** Set when the player's Welcome sign tutorial finished (the app celebrates once per value). */
  tutorialDone: number | null;
  flush: () => Promise<void>;
  showToast: (text: string) => void;
}

const PENDING_KEY = 'mct.pendingActions.v1';
const TODAY_KEY = 'mct.todayHelp.v1';
/** Retry delays after a network failure (ms). */
export const RETRY_DELAYS = [2000, 5000, 15000, 30000];
/** If the avatar never arrives (tapped elsewhere), send anyway after this. */
export const ARRIVAL_TIMEOUT_MS = 4000;
/** Refresh shortly after Calgary midnight so the new progress shows. */
export const MIDNIGHT_GRACE_MS = 1500;

export function createDailyActionsStore(deps: DailyActionsDeps) {
  let flushing = false;
  let retryIndex = 0;
  let retryTimer: unknown = null;
  let dayTimer: unknown = null;
  let toastId = 0;
  /** Calgary day on which the state was refreshed after the first accepted action. */
  let refreshedAfterHelpDay: string | null = null;
  let tutorialBusy = false;
  let tutorialSeq = 0;

  const client = (): SupabaseClient => {
    const c = deps.getClient();
    if (!c) throw new Error('Supabase is not configured');
    return c;
  };

  const savePending = (q: QueueState | null) => {
    try {
      deps.storage?.setItem(PENDING_KEY, JSON.stringify((q?.pending ?? []).map((p) => ({ id: p.id, projectId: p.projectId }))));
      if (q) deps.storage?.setItem(TODAY_KEY, JSON.stringify({ day: q.day, today: q.today }));
    } catch {
      // storage may be unavailable (private mode); retries then last only for this page
    }
  };
  /** "+N today" counts saved on this device for the given Calgary day (a convenience only). */
  const loadToday = (day: string): Record<string, number> => {
    try {
      const raw = deps.storage?.getItem(TODAY_KEY);
      const v: unknown = raw ? JSON.parse(raw) : null;
      if (typeof v === 'object' && v !== null && (v as { day?: unknown }).day === day) {
        const today = (v as { today?: unknown }).today;
        if (typeof today === 'object' && today !== null) {
          return Object.fromEntries(Object.entries(today).filter(([, n]) => Number.isInteger(n) && (n as number) > 0)) as Record<string, number>;
        }
      }
    } catch {
      // ignore unreadable storage
    }
    return {};
  };
  const loadPending = (): { id: string; projectId: string }[] => {
    try {
      const raw = deps.storage?.getItem(PENDING_KEY);
      const list: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(list)
        ? list.filter((x): x is { id: string; projectId: string } => typeof x?.id === 'string' && typeof x?.projectId === 'string')
        : [];
    } catch {
      return [];
    }
  };

  return create<DailyActionsState>((set, get) => {
    // My confirmed helps per project when the state was loaded (already in the server's `today`).
    let mineAtLoad: Record<string, number> = {};
    /** The view and today's shares for this server state and queue (my new helps show at once). */
    const derive = (server: ServerCommunityState, queue: QueueState | null, actedToday: boolean) => {
      const shares = todayShares(server, queue, mineAtLoad);
      return { todayShares: shares, view: toViewState(server, actedToday, shares) };
    };
    const setQueue = (q: QueueState) => {
      const { server } = get();
      const actedToday = Object.values(q.today).some((n) => n > 0) || q.pending.length > 0;
      set(server ? { queue: q, ...derive(server, q, actedToday) } : { queue: q });
      savePending(q);
    };

    const scheduleDayRefresh = (nextDayStart: string) => {
      if (dayTimer !== null) deps.clearTimer(dayTimer);
      const wait = msUntil(new Date(nextDayStart), deps.now()) + MIDNIGHT_GRACE_MS;
      dayTimer = deps.setTimer(() => {
        dayTimer = null;
        void get().refresh();
      }, wait);
    };

    const loadState = async (communityId: string) => {
      const server = await api.getCommunityState(client(), communityId);
      const plan = get().plan?.code === server.community.code ? get().plan : await deps.loadPlan(server.community.code);
      const prev = get().queue;
      const energyLeft = server.me?.energy_left ?? 0;
      const energyMax = server.me?.energy_max ?? 3;
      let queue = prev ? syncEnergy(prev, energyLeft, energyMax, server.calgary_day) : initialQueue(energyLeft, energyMax, server.calgary_day);
      if (!prev) {
        queue = { ...queue, today: loadToday(server.calgary_day) };
        for (const p of loadPending()) queue = { ...queue, pending: [...queue.pending, { ...p, sending: false }] };
      }
      const actedToday = Object.values(queue.today).some((n) => n > 0);
      mineAtLoad = { ...queue.today };
      set({ server, plan, queue, status: 'ready', error: null, ...derive(server, queue, actedToday) });
      scheduleDayRefresh(server.next_day_start);
      if (queue.pending.length > 0) void get().flush();
    };

    return {
      status: 'loading',
      error: null,
      communities: null,
      pickerOpen: false,
      server: null,
      view: null,
      plan: null,
      queue: null,
      todayShares: {},
      toast: null,
      tutorialDone: null,

      async init() {
        try {
          const c = deps.getClient();
          if (!c) return set({ status: 'no-config' });
          if (!(await deps.ensureSession(c))) return set({ status: 'signed-out' });
          await get().reload();
        } catch (e) {
          set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
        }
      },

      async reload() {
        try {
          const me = await api.getMe(client());
          if (me.community_id) {
            await loadState(me.community_id);
          } else if (!get().server) {
            set({ status: 'no-community' });
          } else {
            await get().refresh(); // keep looking around
          }
        } catch (e) {
          set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
        }
      },

      async openLookAround() {
        try {
          set({ communities: get().communities ?? (await api.listCommunities(client())), pickerOpen: true });
        } catch (e) {
          get().showToast(`Could not load communities: ${e instanceof Error ? e.message : String(e)}`);
        }
      },

      closeLookAround() {
        set({ pickerOpen: false });
      },

      async viewCommunity(communityId) {
        try {
          set({ pickerOpen: false });
          await loadState(communityId);
        } catch (e) {
          get().showToast(`Could not load that community: ${e instanceof Error ? e.message : String(e)}`);
        }
      },

      async refresh() {
        const id = get().server?.community.id;
        if (!id) return;
        try {
          await loadState(id);
        } catch (e) {
          get().showToast(`Could not refresh: ${e instanceof Error ? e.message : String(e)}`);
        }
      },

      act(projectIndex) {
        const { server, queue, plan, view } = get();
        const project = server?.projects[projectIndex];
        if (!server || !queue || !project) return;
        // Help reaches any community's Welcome sign and starter steps (v1.55 §6.3); the rest is
        // for its Verified Residents, the Hall also needs a linked account.
        const state = helpState(server, project);
        if (state !== 'open' || !server.me) {
          get().showToast(server.me ? HELP_MESSAGES[state as Exclude<HelpState, 'open'>] : 'Sign in to help build.');
          deps.feedback?.('refused');
          return;
        }
        if (!canAct(queue)) {
          const wait = formatCountdown(msUntil(new Date(server.next_day_start), deps.now()));
          get().showToast(`No energy left today. New energy in ${wait}.`);
          deps.feedback?.('refused');
          return;
        }
        setQueue(enqueue(queue, deps.randomId(), project.id));
        deps.feedback?.('tap');
        const site = (plan && view && deps.siteTile(plan, view, project.building_key)) || { x: 0, z: 0 };
        const { seq } = deps.moveTo(site);
        deps.whenArrived(
          seq,
          () => {
            deps.onHelped(site, project.building_key);
            void get().flush();
          },
          ARRIVAL_TIMEOUT_MS,
        );
      },

      actTutorial() {
        const { server, plan, view } = get();
        const t = server?.me?.tutorial_project;
        if (!server?.me || !t || tutorialBusy || t.progress >= t.required) return;
        tutorialBusy = true;
        deps.feedback?.('tap');
        // shown at once on the bar and the island; the server confirms
        const step = (progress: number) => {
          const s = get().server;
          if (!s?.me?.tutorial_project) return;
          const next = { ...s, me: { ...s.me, tutorial_project: { ...s.me.tutorial_project, progress } } };
          set({ server: next, ...derive(next, get().queue, true) });
        };
        step(t.progress + 1);
        const site = (plan && view && deps.siteTile(plan, view, t.building_key)) || { x: 0, z: 0 };
        const { seq } = deps.moveTo(site);
        deps.whenArrived(
          seq,
          () => {
            deps.onHelped(site, t.building_key);
            void (async () => {
              try {
                const result = await api.submitActions(client(), [{ id: deps.randomId(), project_id: t.id }]);
                const r = result.results[0];
                if (r?.status === 'rejected') {
                  get().showToast(REJECT_MESSAGES[r.reason]);
                  await get().refresh();
                } else if (result.tutorial_left === 0) {
                  tutorialSeq += 1;
                  set({ tutorialDone: tutorialSeq });
                  await get().refresh(); // the sign stands; the starter steps open (§7.6d)
                }
              } catch {
                step(t.progress);
                get().showToast('Could not reach the server. Please try again.');
              } finally {
                tutorialBusy = false;
              }
            })();
          },
          ARRIVAL_TIMEOUT_MS,
        );
      },

      async flush() {
        if (flushing) return;
        flushing = true;
        try {
          for (;;) {
            const q = get().queue;
            if (!q) break;
            const { q: sending, batch } = takeBatch(q);
            if (batch.length === 0) break;
            setQueue(sending);
            try {
              const result = await api.submitActions(client(), batch.map((b) => ({ id: b.id, project_id: b.projectId })));
              const { q: next, feedback } = applyResult(get().queue as QueueState, batch, result);
              setQueue(next);
              retryIndex = 0;
              for (const r of feedback.rejected) get().showToast(REJECT_MESSAGES[r.reason]);
              const helped = result.results.some((r) => r.status === 'accepted');
              if (feedback.rejected.some((r) => r.reason === 'project_not_active' || r.reason === 'full_today')) {
                void get().refresh();
              } else if (helped && refreshedAfterHelpDay !== result.calgary_day) {
                // Once a day: the streak bar ("2/6 today") should count my first help at once.
                refreshedAfterHelpDay = result.calgary_day;
                void get().refresh();
              }
            } catch {
              setQueue(batchFailed(get().queue as QueueState, batch));
              const delay = RETRY_DELAYS[Math.min(retryIndex, RETRY_DELAYS.length - 1)];
              retryIndex += 1;
              if (retryTimer !== null) deps.clearTimer(retryTimer);
              retryTimer = deps.setTimer(() => {
                retryTimer = null;
                void get().flush();
              }, delay);
              break;
            }
          }
        } finally {
          flushing = false;
        }
      },

      showToast(text) {
        toastId += 1;
        set({ toast: { id: toastId, text } });
      },
    };
  });
}
