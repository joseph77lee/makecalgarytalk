import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CityDiorama, type CityCamera, type CityStatus } from '../island-view';
import { playSound } from '../sound';
import { getSupabaseClient, readSupabaseConfig } from '../common';
import { RankingSheet, useRanking, type RankEntry } from '../ranking';
import { fetchBoard, fetchStatuses, loadShapes, type BoardPost, type CommunityStatus } from './api';
import { hasUnseen, readSeen, writeSeen } from './boardText';
import { CalgaryBoard } from './CalgaryBoard';
import type { MapCommunity, MapShapes } from './geometry';
import { levelText, searchCommunities } from './mapText';

/**
 * Picking a community (requirement.md v1.54 §5.1, §6.4): the first visit and "Change my community".
 * No visiting or ranking; the selected community's card has the pick button instead.
 */
export interface MapPick {
  /** e.g. "Start with this community". */
  actionLabel: string;
  onPick: (communityId: string, communityName: string) => void;
  /** The card shown while nothing is selected (the first-visit card). */
  intro?: ReactNode;
  /** Under the pick button (the 13+ and Terms line). */
  footer?: ReactNode;
  busy?: boolean;
  /** Selects this community (from "near me"). */
  selectId?: string | null;
  /** Selects the community with this name (an invite link names the inviter's community). */
  selectName?: string | null;
  /** Whether the map can be closed (not on the first visit). */
  closable?: boolean;
}

interface Props {
  /** The community I play in (highlighted), if any. */
  myCommunityId: string | null;
  onEnter?: (communityId: string) => void;
  onInvite?: (communityName: string) => void;
  onClose?: () => void;
  pick?: MapPick;
  /** Share my community's result of last week (from the ranking sheet). */
  onShareLastWeek?: (entry: RankEntry) => void;
  /** The server's Calgary day (the diorama's season). */
  calgaryDay?: string;
}

/** Calgary World Map (requirement.md v1.59 §9): the city's diorama, the search, the picked community's card and the Calgary Board. */
export function WorldMap({ myCommunityId, onEnter, onInvite, onClose, onShareLastWeek, pick, calgaryDay = '' }: Props) {
  const camera = useRef<CityCamera | null>(null);
  const [namesOn, setNamesOn] = useState(true);
  const [board, setBoard] = useState<BoardPost[] | null>(null);
  const [boardOpen, setBoardOpen] = useState(false);
  const [seen, setSeen] = useState(() => readSeen());
  const [serverDay, setServerDay] = useState('');
  const [shapes, setShapes] = useState<MapShapes | null>(null);
  const [statuses, setStatuses] = useState<Map<string, CommunityStatus>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // the map opens with a soft whoosh (§10.5); not as the first screen (sound waits for a tap)
  const pickMode = !!pick;
  useEffect(() => {
    if (!pickMode) playSound('map-whoosh');
  }, [pickMode]);
  const [query, setQuery] = useState('');
  const [rankingOpen, setRankingOpen] = useState(false);
  // Last week's #1 wears the crown for the whole week (requirement.md v1.31 §12.1).
  const championList = useRanking((s) => s.data?.last_week.champions);
  const champions = useMemo(() => new Set(championList ?? []), [championList]);
  const myCode = useMemo(() => [...statuses.values()].find((s) => s.id === myCommunityId)?.code ?? null, [statuses, myCommunityId]);
  useEffect(() => {
    let alive = true;
    void loadShapes().then((s) => alive && setShapes(s), (e: unknown) => alive && setError(String(e)));
    const cfg = readSupabaseConfig();
    if (cfg.ok)
      void fetchStatuses(getSupabaseClient(cfg.config)).then(
        (list) => alive && setStatuses(new Map(list.map((s) => [s.code, s]))),
        () => {}, // the map still works; every community looks unsettled
      );
    if (!pickMode) void useRanking.getState().load();
    if (cfg.ok)
      void fetchBoard(getSupabaseClient(cfg.config)).then(
        (b) => {
          if (!alive) return;
          setBoard(b.posts);
          setServerDay(b.calgaryDay);
        },
        () => alive && setBoard([]),
      );
    return () => {
      alive = false;
    };
  }, [pickMode]);

  const cityStatuses = useMemo(() => {
    const out: Record<string, CityStatus> = {};
    for (const [code, st] of statuses) out[code] = { level: st.level, residents: st.residents, built: st.built, building: st.building };
    return out;
  }, [statuses]);

  const sel = selected ? shapes?.communities.find((c) => c.code === selected) : undefined;
  const selStatus = selected ? statuses.get(selected) : undefined;
  const results = useMemo(() => searchCommunities(shapes?.communities ?? [], query), [shapes, query]);
  const choose = (c: MapCommunity) => {
    setQuery('');
    playSound('ui-select');
    setSelected(c.code);
    camera.current?.focus(c.code);
  };
  const chooseRef = useRef(choose);
  useEffect(() => {
    chooseRef.current = choose;
  });
  // Pre-selection (invite link, "near me") once the shapes and the ids are known.
  const selectId = pick?.selectId ?? null;
  const selectName = pick?.selectName ?? null;
  const selectCode = useMemo(() => {
    if (selectId) return [...statuses.values()].find((s) => s.id === selectId)?.code ?? null;
    if (selectName) return shapes?.communities.find((c) => c.name === selectName)?.code ?? null;
    return null;
  }, [selectId, selectName, statuses, shapes]);
  useEffect(() => {
    if (!selectCode || !shapes) return;
    const c = shapes?.communities.find((x) => x.code === selectCode);
    if (c) chooseRef.current(c);
  }, [selectCode, shapes]);

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-gradient-to-b from-sky-100 to-indigo-50">
      <header className="flex items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="relative min-w-0 flex-1">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick ? '🔎 Which community do you live in?' : '🔎 Find a community'}
            className="w-full rounded-full bg-white/95 px-4 py-2 text-sm shadow-sm outline-none focus:ring-2 focus:ring-indigo-300"
          />
          {results.length > 0 && (
            <ul className="absolute inset-x-0 top-11 z-10 overflow-hidden rounded-2xl bg-white shadow-lg">
              {results.map((c) => (
                <li key={c.code}>
                  <button type="button" onClick={() => choose(c)} className="block w-full px-4 py-2 text-left text-sm hover:bg-indigo-50">
                    {c.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            playSound('ui-click');
            setBoardOpen(true);
            const newest = Math.max(0, ...(board ?? []).map((p) => p.id));
            writeSeen(newest);
            setSeen(newest);
          }}
          aria-label="Calgary Board"
          className="relative rounded-full bg-white/95 px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm"
        >
          📌
          {board && hasUnseen(board, seen) && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white" aria-label="New" />}
        </button>
        {!pick && (
          <button
            type="button"
            onClick={() => {
              playSound('ui-click');
              setRankingOpen(true);
            }}
            aria-label="Weekly ranking"
            className="rounded-full bg-white/95 px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm"
          >
            🏆
          </button>
        )}
        {(!pick || pick.closable) && onClose && (
          <button type="button" onClick={() => { playSound('ui-close'); onClose(); }} aria-label="Close the map" className="rounded-full bg-white/95 px-3 py-2 text-sm text-slate-700 shadow-sm">
            ✕
          </button>
        )}
      </header>
      <div className="relative isolate min-h-0 flex-1">
        {shapes && (
          <CityDiorama
            shapes={shapes}
            statuses={cityStatuses}
            myCode={myCode}
            picked={selected}
            onPick={(code) => {
              setSelected(code);
              if (code) camera.current?.focus(code);
            }}
            names={namesOn}
            calgaryDay={calgaryDay || serverDay}
            startCode={myCode}
            cameraRef={camera}
          />
        )}
        {!shapes && <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">{error ? `Could not load the map: ${error}` : 'Loading Calgary…'}</p>}
        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-2">
          <button
            type="button"
            onClick={() => setNamesOn(!namesOn)}
            aria-pressed={namesOn}
            aria-label={namesOn ? 'Hide community names' : 'Show community names'}
            className={`h-11 w-11 rounded-2xl text-sm font-extrabold shadow-md ${namesOn ? 'bg-white/95 text-slate-700' : 'bg-slate-700/80 text-white'}`}
          >
            Aa
          </button>
          <button type="button" onClick={() => camera.current?.zoomBy(1.4)} aria-label="Zoom in" className="h-11 w-11 rounded-2xl bg-white/95 text-2xl font-bold text-slate-700 shadow-md">
            +
          </button>
          <button type="button" onClick={() => camera.current?.zoomBy(1 / 1.4)} aria-label="Zoom out" className="h-11 w-11 rounded-2xl bg-white/95 text-2xl font-bold text-slate-700 shadow-md">
            −
          </button>
          {myCode && (
            <button type="button" onClick={() => camera.current?.focus(myCode)} aria-label="My community" className="h-11 w-11 rounded-2xl bg-white/95 text-lg shadow-md">
              🏠
            </button>
          )}
        </div>
      </div>
      {sel && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto w-full max-w-sm rounded-3xl bg-white p-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-800">
                  {sel.name}
                  {sel.code === myCode && <span className="ml-1 text-sm text-orange-500">· my community</span>}
                </h2>
                <p className="text-xs text-slate-500">
                  {levelText(selStatus?.level ?? 0)}
                  {` · ${selStatus?.residents ?? 0} ${selStatus?.residents === 1 ? 'resident' : 'residents'}`}
                </p>
                {champions.has(sel.code) && <p className="mt-0.5 text-xs font-semibold text-amber-600">👑 #1 in Calgary last week</p>}
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close" className="rounded-full bg-slate-100 px-2.5 py-1 text-sm text-slate-600">
                ✕
              </button>
            </div>
            {pick && selStatus && (
              <>
                {selStatus.residents === 0 && <p className="mt-2 text-sm text-slate-600">Nobody lives here yet: you could be the first!</p>}
                <button
                  type="button"
                  disabled={pick.busy}
                  onClick={() => pick.onPick(selStatus.id, sel.name)}
                  className="mt-3 w-full rounded-2xl bg-emerald-500 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-60"
                >
                  {pick.busy ? 'Getting your island ready…' : pick.actionLabel}
                </button>
                {pick.footer}
              </>
            )}
            {!pick && selStatus && onEnter && (
              <button
                type="button"
                onClick={() => {
                  playSound('map-whoosh');
                  onEnter(selStatus.id);
                }}
                className="mt-3 w-full rounded-2xl bg-indigo-500 py-2.5 text-sm font-semibold text-white active:scale-[0.98]"
              >
                {sel.code === myCode ? 'Back to my community' : 'Visit this community'}
              </button>
            )}
            {!pick && onInvite && (!selStatus || selStatus.level === 0) && sel.code !== myCode && (
              <>
                <p className="mt-2 text-sm text-slate-600">{sel.name} is not settled yet. Know someone who lives here?</p>
                <button
                  type="button"
                  onClick={() => onInvite(sel.name)}
                  className="mt-2 w-full rounded-2xl bg-emerald-500 py-2.5 text-sm font-semibold text-white active:scale-[0.98]"
                >
                  👋 Invite a friend from {sel.name}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {pick?.intro && !sel && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto w-full max-w-sm">{pick.intro}</div>
        </div>
      )}
      {boardOpen && <CalgaryBoard posts={board} onClose={() => setBoardOpen(false)} />}
      {rankingOpen && (
        <RankingSheet
          onClose={() => setRankingOpen(false)}
          onShareLastWeek={onShareLastWeek}
          onPick={(code) => {
            setRankingOpen(false);
            const c = shapes?.communities.find((x) => x.code === code);
            if (c) choose(c);
          }}
        />
      )}
    </div>
  );
}
