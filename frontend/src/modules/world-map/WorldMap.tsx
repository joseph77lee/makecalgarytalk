import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MOOD_PALETTES } from '../island-view';
import { playSound } from '../sound';
import { getSupabaseClient, readSupabaseConfig } from '../common';
import { RankingSheet, useRanking, type RankEntry } from '../ranking';
import { fetchStatuses, loadShapes, type CommunityStatus } from './api';
import { drawIcon, type MoodColours } from './draw';
import { bbox, codeSeed, communityAt, fitView, frameBox, iconPlan, iconSpots, mapCtrain, type MapCommunity, type MapShapes, type View } from './geometry';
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
}

interface Prepared {
  c: MapCommunity;
  box: ReturnType<typeof bbox>;
  path: Path2D;
  spots: [number, number][];
  seed: number;
}

const TAP_PX = 8;
const ICON_ROOM_PX = 15;
const MAX_SCALE = 0.3;
/** A community's name shows once it covers this many screen px² (and does not overlap a bigger one). */
const NAME_MIN_PX2 = 1200;
/** Map scale (px per metre) from which CTrain station names show. */
const STATION_NAME_SCALE = 0.09;

const landmarkPictures = new Map<string, HTMLImageElement>();

/** The landmark's static picture once loaded (null until then; `onLoad` redraws the map). */
function landmarkPicture(key: string, onLoad: () => void): HTMLImageElement | null {
  let img = landmarkPictures.get(key);
  if (!img) {
    img = new Image();
    img.onload = onLoad;
    img.src = `/places/${encodeURIComponent(key)}.png`;
    landmarkPictures.set(key, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Colour tone by development level (requirement.md v1.41 §9): richer green and lit windows as it grows. */
function levelColours(level: number): { fill: string; edge: string; c: MoodColours } {
  const p = MOOD_PALETTES[level >= 2 ? 'lively' : 'normal'];
  return { fill: p.grass[0], edge: p.grass[1], c: { ground: p.grass[0], ground2: p.grass[1], roofSnow: false, lights: level >= 3 } };
}

/** Calgary World Map (requirement.md v1.29 §9): every residential community with its development. */
export function WorldMap({ myCommunityId, onEnter, onInvite, onClose, onShareLastWeek, pick }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
  const view = useRef<View>({ scale: 0.01, ox: 0, oy: 0 });
  // Latest values for the drawing loop (its listeners are set up once per shapes file).
  const live = useRef({ statuses, selected, myCode, champions });
  live.current = { statuses, selected, myCode, champions };
  const redraw = useRef<() => void>(() => {});
  const animTo = useRef<(v: View) => void>(() => {});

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
    return () => {
      alive = false;
    };
  }, [pickMode]);

  const ctrain = useMemo(() => mapCtrain(shapes), [shapes]);
  const prepared = useMemo<Prepared[]>(() => {
    if (!shapes) return [];
    return shapes.communities.map((c) => {
      const path = new Path2D();
      for (const r of c.rings) {
        path.moveTo(r[0]!, r[1]!);
        for (let i = 2; i < r.length; i += 2) path.lineTo(r[i]!, r[i + 1]!);
        path.closePath();
      }
      return { c, box: bbox(c), path, spots: iconSpots(c), seed: codeSeed(c.code) };
    });
  }, [shapes]);

  // Drawing + interaction (refs, no React state per frame).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !shapes) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let frame = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      return r;
    };
    let rect = size();
    view.current = fitView(shapes.width, shapes.height, rect.width, rect.height);
    const minScale = view.current.scale * 0.8;

    const draw = () => {
      frame = 0;
      const { scale, ox, oy } = view.current;
      const { statuses, selected, myCode, champions } = live.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      // Community grounds
      for (const p of prepared) {
        const st = statuses.get(p.c.code);
        ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
        if (!st || st.level === 0) {
          ctx.fillStyle = '#e6e9ef';
          ctx.fill(p.path);
          ctx.setLineDash([6 / scale, 5 / scale]);
          ctx.strokeStyle = '#a3acbb';
        } else {
          const m = levelColours(st.level);
          ctx.fillStyle = m.fill;
          ctx.fill(p.path);
          ctx.setLineDash([]);
          ctx.strokeStyle = m.edge;
        }
        ctx.lineWidth = 1.2 / scale;
        ctx.stroke(p.path);
        ctx.setLineDash([]);
      }
      // Highlights: my community, the selected one
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
      for (const p of prepared) {
        if (p.c.code !== myCode && p.c.code !== selected) continue;
        ctx.strokeStyle = p.c.code === selected ? '#4f46e5' : '#f97316';
        ctx.lineWidth = 3 / scale;
        ctx.stroke(p.path);
      }
      // CTrain lines and stations (requirement.md §7.9): white casing, then the line colour.
      if (ctrain) {
        ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (const pass of [0, 1]) {
          for (const l of ctrain.lines) {
            ctx.beginPath();
            ctx.moveTo(l.points[0]!, l.points[1]!);
            for (let i = 2; i < l.points.length; i += 2) ctx.lineTo(l.points[i]!, l.points[i + 1]!);
            ctx.strokeStyle = pass === 0 ? 'rgba(255,255,255,0.95)' : l.colour;
            ctx.lineWidth = (pass === 0 ? 5.5 : 3) / scale;
            ctx.stroke();
          }
        }
        ctx.lineCap = 'butt';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const r = Math.max(2.5, Math.min(5, scale * 60));
        const named = scale >= STATION_NAME_SCALE;
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.textAlign = 'left';
        for (const st of ctrain.stations) {
          const x = st.at[0] * scale + ox, y = st.at[1] * scale + oy;
          if (x < -20 || y < -20 || x > rect.width + 20 || y > rect.height + 20) continue;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = st.lines.length > 1 ? '#475569' : st.lines[0] === 'Blue' ? '#3f7fd6' : '#d94a4a';
          ctx.stroke();
          if (named) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.strokeText(`🚉 ${st.name}`, x + r + 3, y + 3);
            ctx.fillStyle = '#334155';
            ctx.fillText(`🚉 ${st.name}`, x + r + 3, y + 3);
          }
        }
      }
      // Icons (screen space; how many fit depends on the zoom)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const icon = Math.max(9, Math.min(24, scale * 220));
      for (const p of prepared) {
        const sx0 = p.box.minX * scale + ox, sx1 = p.box.maxX * scale + ox, sy0 = p.box.minY * scale + oy, sy1 = p.box.maxY * scale + oy;
        if (sx1 < 0 || sy1 < 0 || sx0 > rect.width || sy0 > rect.height) continue;
        const st = statuses.get(p.c.code);
        const level = st?.level ?? 0;
        const room = Math.floor((p.c.area * scale * scale) / (ICON_ROOM_PX * ICON_ROOM_PX));
        const plan = iconPlan(level, p.c.area, room, p.seed);
        const colours = levelColours(level).c;
        // Unsettled: a small faint cloud, only where it has room (keeps the city view calm).
        if (plan[0] === 'cloud' && room < 3) continue;
        plan.forEach((kind, i) => {
          const spot = p.spots[i];
          if (!spot) return;
          if (kind === 'cloud') ctx.globalAlpha = 0.7;
          const x = spot[0] * scale + ox, y = spot[1] * scale + oy;
          // level 4: the community's own landmark (its pre-rendered build map picture, §9)
          const picture = kind === 'landmark' && st?.landmark ? landmarkPicture(st.landmark, () => redraw.current()) : null;
          if (picture) {
            const size = icon * 2.4;
            ctx.drawImage(picture, x - size / 2, y - size * 0.7, size, size);
            return;
          }
          drawIcon(ctx, kind, x, y, icon, colours, p.seed + i);
          ctx.globalAlpha = 1;
        });
      }
      // Crowns on last week's #1 (always visible, above the main icon)
      ctx.font = `${Math.round(Math.max(16, Math.min(30, icon * 1.3)))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      for (const p of prepared) {
        if (!champions.has(p.c.code)) continue;
        ctx.fillText('👑', p.c.label[0] * scale + ox, p.c.label[1] * scale + oy - icon * 0.9);
      }
      // Names: mine and the selected one first, then bigger communities first; a name that would
      // overlap one already drawn waits for more zoom.
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round'; // no spikes on the white halo
      const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const order = [...prepared].sort(
        (a, b) =>
          Number(b.c.code === selected || b.c.code === myCode) - Number(a.c.code === selected || a.c.code === myCode) || b.c.area - a.c.area,
      );
      for (const p of order) {
        const forced = p.c.code === myCode || p.c.code === selected;
        if (!forced && p.c.area * scale * scale < NAME_MIN_PX2) continue;
        const x = p.c.label[0] * scale + ox, y = p.c.label[1] * scale + oy + icon * 1.1;
        if (x < -80 || y < -20 || x > rect.width + 80 || y > rect.height + 20) continue;
        const w = ctx.measureText(p.c.name).width;
        const r = { x0: x - w / 2 - 2, y0: y - 10, x1: x + w / 2 + 2, y1: y + 3 };
        if (!forced && placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0)) continue;
        placed.push(r);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(p.c.name, x, y);
        ctx.fillStyle = '#1e293b';
        ctx.fillText(p.c.name, x, y);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    redraw.current = schedule;
    animTo.current = (target: View) => {
      const from = { ...view.current };
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 400);
        const e = 1 - (1 - k) ** 3;
        view.current = { scale: from.scale + (target.scale - from.scale) * e, ox: from.ox + (target.ox - from.ox) * e, oy: from.oy + (target.oy - from.oy) * e };
        draw();
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    schedule();

    // Pan / pinch / wheel / tap
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch: { d: number; scale: number; cx: number; cy: number } | null = null;
    const zoomAt = (sx: number, sy: number, next: number) => {
      const v = view.current;
      const s = Math.max(minScale, Math.min(MAX_SCALE, next));
      const wx = (sx - v.ox) / v.scale, wy = (sy - v.oy) / v.scale;
      view.current = { scale: s, ox: sx - wx * s, oy: sy - wy * s };
      schedule();
    };
    const local = (e: PointerEvent | WheelEvent) => ({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      moved = 0;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), scale: view.current.scale, cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2 };
      }
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const now = local(e);
      pointers.set(e.pointerId, now);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        moved += TAP_PX;
        zoomAt(pinch.cx, pinch.cy, (pinch.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y)) / pinch.d);
        return;
      }
      moved += Math.abs(now.x - prev.x) + Math.abs(now.y - prev.y);
      view.current = { ...view.current, ox: view.current.ox + now.x - prev.x, oy: view.current.oy + now.y - prev.y };
      schedule();
    };
    const up = (e: PointerEvent) => {
      const at = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (at && moved < TAP_PX && pointers.size === 0) {
        const v = view.current;
        const hit = communityAt(prepared, (at.x - v.ox) / v.scale, (at.y - v.oy) / v.scale);
        if (hit) playSound('ui-select');
        setSelected(hit?.code ?? null);
        if (hit) animTo.current(frameBox(bbox(hit), rect.width, rect.height, MAX_SCALE * 0.5));
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      zoomAt(p.x, p.y, view.current.scale * Math.exp(-e.deltaY * 0.0015));
    };
    const resize = () => {
      rect = size();
      schedule();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', resize);
    };
    // Statuses / selection changes only need a redraw (below), not new listeners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, prepared, ctrain]);

  useEffect(() => {
    redraw.current();
  }, [statuses, selected, myCode, champions]);

  const sel = selected ? prepared.find((p) => p.c.code === selected) : undefined;
  const selStatus = selected ? statuses.get(selected) : undefined;
  const results = useMemo(() => searchCommunities(shapes?.communities ?? [], query), [shapes, query]);
  const choose = (c: MapCommunity) => {
    setQuery('');
    playSound('ui-select');
    setSelected(c.code);
    const r = canvasRef.current?.getBoundingClientRect();
    if (r) animTo.current(frameBox(bbox(c), r.width, r.height, MAX_SCALE * 0.5));
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  // Pre-selection (invite link, "near me") once the shapes and the ids are known.
  const selectId = pick?.selectId ?? null;
  const selectName = pick?.selectName ?? null;
  const selectCode = useMemo(() => {
    if (selectId) return [...statuses.values()].find((s) => s.id === selectId)?.code ?? null;
    if (selectName) return shapes?.communities.find((c) => c.name === selectName)?.code ?? null;
    return null;
  }, [selectId, selectName, statuses, shapes]);
  useEffect(() => {
    if (!selectCode || !prepared.length) return;
    const c = shapes?.communities.find((x) => x.code === selectCode);
    if (c) chooseRef.current(c);
  }, [selectCode, prepared.length, shapes]);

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
      <div className="relative min-h-0 flex-1">
        <canvas ref={canvasRef} className="h-full w-full touch-none" aria-label="Calgary World Map" />
        {!shapes && <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">{error ? `Could not load the map: ${error}` : 'Loading Calgary…'}</p>}
      </div>
      {sel && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="pointer-events-auto w-full max-w-sm rounded-3xl bg-white p-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-800">
                  {sel.c.name}
                  {sel.c.code === myCode && <span className="ml-1 text-sm text-orange-500">· my community</span>}
                </h2>
                <p className="text-xs text-slate-500">
                  {levelText(selStatus?.level ?? 0)}
                  {` · ${selStatus?.residents ?? 0} ${selStatus?.residents === 1 ? 'resident' : 'residents'}`}
                </p>
                {champions.has(sel.c.code) && <p className="mt-0.5 text-xs font-semibold text-amber-600">👑 #1 in Calgary last week</p>}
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
                  onClick={() => pick.onPick(selStatus.id, sel.c.name)}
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
                {sel.c.code === myCode ? 'Back to my community' : 'Visit this community'}
              </button>
            )}
            {!pick && onInvite && (!selStatus || selStatus.level === 0) && sel.c.code !== myCode && (
              <>
                <p className="mt-2 text-sm text-slate-600">{sel.c.name} is not settled yet. Know someone who lives here?</p>
                <button
                  type="button"
                  onClick={() => onInvite(sel.c.name)}
                  className="mt-2 w-full rounded-2xl bg-emerald-500 py-2.5 text-sm font-semibold text-white active:scale-[0.98]"
                >
                  👋 Invite a friend from {sel.c.name}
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
