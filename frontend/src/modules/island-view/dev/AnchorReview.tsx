/**
 * Dev tool (`?anchors`, `npm run dev` only; PLAN M34): reviews a community's anchors — where its
 * village centre, Main Street, real places and landmark really are — on the satellite view, with
 * the island plan made from them drawn on top (each lot at its real position, a line from every
 * anchor to the lots it pulls). Drag a pin and save: the dev server writes the hand fix
 * (supabase/data/community_anchors_override.json) and makes the preview plan again
 * (vite.config.ts `anchorReview`). Satellite tiles: Esri World Imagery (reference only).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decodePlan, tileLonLat, type IslandPlan } from '../plan/islandPlan';

type LonLat = [number, number];
type Place = { keys: string[]; at: LonLat; note?: string; source?: string };
type Anchors = { centre: LonLat | null; places: Place[]; roads: { name: string; line: LonLat[] }[]; review: string[]; notes?: string[]; reviewed?: boolean };
type Override = { centre?: LonLat; places?: Place[]; drop?: string[]; reviewed?: boolean } | null;
type One = { code: string; anchors: Anchors; override: Override; boundary: LonLat[][] };
type Row = { code: string; name: string; review: string[]; reviewed: boolean; priority: boolean };

const SIZE = 720;
const TILE = 256;
const world = (lon: number, lat: number): [number, number] => {
  const phi = (lat * Math.PI) / 180;
  return [((lon + 180) / 360) * TILE, ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * TILE];
};
const unworld = (x: number, y: number): LonLat => [(x / TILE) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILE))) * 180) / Math.PI];

/** The view: a zoom that fits the boundary, its tile zoom and the world-pixel origin. */
function viewFor(boundary: LonLat[][]) {
  const pts = boundary.flat().map(([lon, lat]) => world(lon, lat));
  const [minx, maxx] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
  const [miny, maxy] = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const zoom = Math.log2((SIZE * 0.86) / Math.max(maxx - minx, maxy - miny));
  const tz = Math.min(19, Math.ceil(zoom));
  const k = 2 ** zoom;
  return { zoom, tz, k, ox: ((minx + maxx) / 2) * k - SIZE / 2, oy: ((miny + maxy) / 2) * k - SIZE / 2 };
}
type View = ReturnType<typeof viewFor>;
const toScreen = (v: View, [lon, lat]: LonLat): [number, number] => {
  const [x, y] = world(lon, lat);
  return [x * v.k - v.ox, y * v.k - v.oy];
};
const toLonLat = (v: View, sx: number, sy: number): LonLat => unworld((sx + v.ox) / v.k, (sy + v.oy) / v.k);

const short = (key: string) => key.replace(/^(place\.[a-z-]+\.|real\.|touch\.)/, '').replace(/@.*/, '');
const lotColour = (key: string) =>
  key.startsWith('landmark') ? '#f43f5e' : key.startsWith('main-street') ? '#f59e0b' : key.startsWith('place.') ? '#a855f7' : key.startsWith('real.') || key.includes('@') ? '#22c55e' : key.startsWith('spare') ? '#94a3b8' : key.startsWith('decoration') ? '#84cc16' : '#38bdf8';

export function AnchorReview() {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<'review' | 'priority' | 'all'>('priority');
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('anchors') || 'MAH');
  const [one, setOne] = useState<One | null>(null);
  const [plan, setPlan] = useState<IslandPlan | null>(null);
  const [stage, setStage] = useState(5);
  const [moved, setMoved] = useState<Record<string, LonLat>>({});
  const [status, setStatus] = useState('');
  const [version, setVersion] = useState(0);
  const drag = useRef<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    void fetch('/__dev/anchors/list').then((r) => r.json()).then(setRows);
  }, [version]);
  useEffect(() => {
    let live = true;
    void Promise.all([
      fetch(`/__dev/anchors/one?code=${code}`).then((r) => r.json()),
      fetch(`/islands-proto/${code}.json?v=${Date.now()}`).then((r) => (r.ok ? r.json() : fetch(`/islands/${code}.json`).then((x) => x.json()))),
    ]).then(([o, p]) => {
      if (!live) return;
      setOne(o as One);
      setPlan(decodePlan(p));
      setMoved({});
    });
    const url = new URL(window.location.href);
    url.searchParams.set('anchors', code);
    window.history.replaceState(null, '', url);
    return () => {
      live = false;
    };
  }, [code, version]);

  const view = useMemo(() => (one ? viewFor(one.boundary) : null), [one]);
  const shown = rows.filter((r) => (filter === 'all' ? true : filter === 'priority' ? r.priority : r.review.length > 0));

  const pins = useMemo(() => {
    if (!one) return [];
    const out: { id: string; label: string; at: LonLat; keys: string[]; hand: boolean }[] = [];
    if (one.anchors.centre) out.push({ id: 'centre', label: 'centre', at: moved.centre ?? one.anchors.centre, keys: [], hand: Boolean(one.override?.centre) });
    one.anchors.places.forEach((p, i) => out.push({ id: `p${i}`, label: p.keys.join(', '), at: moved[`p${i}`] ?? p.at, keys: p.keys, hand: p.source === 'hand' }));
    return out;
  }, [one, moved]);

  const save = useCallback(
    async (change: Record<string, unknown>) => {
      setStatus('saving and making the island again…');
      const r = await fetch('/__dev/anchors/save', { method: 'POST', body: JSON.stringify({ code, change }) });
      const body = (await r.json()) as { ok: boolean; log?: string; error?: string };
      setStatus(body.ok ? (body.log ?? '').split('\n').filter((l) => l.includes(code) || l.startsWith('written')).join(' · ') || 'saved' : `error: ${body.error}`);
      setVersion((v) => v + 1);
    },
    [code],
  );

  const saveMoves = () => {
    if (!one) return;
    const prev = one.override?.places ?? [];
    const placeMoves = pins.filter((p) => p.id !== 'centre' && moved[p.id]).map((p) => ({ keys: p.keys, at: p.at.map((n) => Math.round(n * 1e5) / 1e5) as LonLat, note: 'moved in the review tool', source: 'hand' }));
    const keysMoved = new Set(placeMoves.flatMap((p) => p.keys));
    const change: Record<string, unknown> = { places: [...prev.filter((p) => !p.keys.some((k) => keysMoved.has(k))), ...placeMoves] };
    if (moved.centre) change.centre = moved.centre.map((n) => Math.round(n * 1e5) / 1e5);
    void save(change);
  };

  const dropPin = (keys: string[]) => {
    if (!one) return;
    void save({ drop: [...new Set([...(one.override?.drop ?? []), ...keys])], places: (one.override?.places ?? []).filter((p) => !p.keys.some((k) => keys.includes(k))) });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !view || !svg.current) return;
    // a lost pointer-up must not leave the pin stuck to the cursor (moves without a button down)
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      drag.current = null;
      return;
    }
    const r = svg.current.getBoundingClientRect();
    const s = SIZE / r.width;
    const at = toLonLat(view, (e.clientX - r.left) * s, (e.clientY - r.top) * s);
    setMoved((m) => ({ ...m, [drag.current!]: at }));
  };

  const tiles = useMemo(() => {
    if (!view) return [];
    const scale = 2 ** (view.zoom - view.tz);
    const size = TILE * scale;
    const x0 = Math.floor(view.ox / size), y0 = Math.floor(view.oy / size);
    const out: { key: string; src: string; left: number; top: number; size: number }[] = [];
    for (let tx = x0; tx * size < view.ox + SIZE; tx++)
      for (let ty = y0; ty * size < view.oy + SIZE; ty++)
        out.push({ key: `${tx}/${ty}`, src: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${view.tz}/${ty}/${tx}`, left: tx * size - view.ox, top: ty * size - view.oy, size });
    return out;
  }, [view]);

  const tileRect = (x: number, z: number) => {
    const a = toScreen(view!, tileLonLat(plan!.geo!, x, z));
    const b = toScreen(view!, tileLonLat(plan!.geo!, x + 1, z + 1));
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
  };
  const stageOf = useMemo(() => new Map(plan?.tiles.map((t) => [`${t.x},${t.z}`, t.stage]) ?? []), [plan]);
  const lotStage = (l: { x: number; z: number; w: number; d: number }) => {
    let s = 0;
    for (let i = 0; i < l.w; i++) for (let j = 0; j < l.d; j++) s = Math.max(s, stageOf.get(`${l.x + i},${l.z + j}`) ?? 0);
    return s;
  };

  return (
    <main className="min-h-dvh bg-slate-900 p-3 text-slate-100">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-3 lg:flex-row">
        <aside className="flex flex-col gap-2 lg:w-72">
          <h1 className="text-lg font-bold">Island anchors</h1>
          <div className="flex gap-1 text-xs">
            {(['priority', 'review', 'all'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`rounded px-2 py-1 ${filter === f ? 'bg-sky-600' : 'bg-slate-700'}`}>
                {f === 'priority' ? 'Landmark (39)' : f === 'review' ? 'Needs a look' : 'All'}
              </button>
            ))}
          </div>
          <select value={code} onChange={(e) => setCode(e.target.value)} className="rounded bg-slate-800 p-2 text-sm lg:hidden">
            {shown.map((r) => (
              <option key={r.code} value={r.code}>
                {r.reviewed ? '✓ ' : r.review.length ? '! ' : ''}
                {r.code} {r.name}
              </option>
            ))}
          </select>
          <ul className="hidden max-h-[70vh] overflow-y-auto text-sm lg:block">
            {shown.map((r) => (
              <li key={r.code}>
                <button onClick={() => setCode(r.code)} className={`w-full rounded px-2 py-1 text-left ${r.code === code ? 'bg-slate-700' : ''}`}>
                  <span className="inline-block w-4">{r.reviewed ? '✓' : r.review.length ? '!' : ''}</span>
                  {r.code} {r.name}
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <section className="flex flex-1 flex-col gap-2">
          <div className="relative w-full max-w-[720px] overflow-hidden rounded bg-slate-800" style={{ aspectRatio: '1' }}>
            <div className="absolute inset-0">
              {tiles.map((t) => (
                <img key={t.key} src={t.src} alt="" draggable={false} className="absolute select-none" style={{ left: `${(t.left / SIZE) * 100}%`, top: `${(t.top / SIZE) * 100}%`, width: `${(t.size / SIZE) * 100}%`, height: `${(t.size / SIZE) * 100}%` }} />
              ))}
            </div>
            {view && one && plan?.geo && (
              <svg
                ref={svg}
                viewBox={`0 0 ${SIZE} ${SIZE}`}
                className="absolute inset-0 h-full w-full touch-none"
                onPointerMove={onMove}
                onPointerUp={() => (drag.current = null)}
                onPointerLeave={() => (drag.current = null)}
              >
                {one.boundary.map((ring, i) => (
                  <polygon key={i} points={ring.map((p) => toScreen(view, p).join(',')).join(' ')} fill="none" stroke="#fde047" strokeWidth={2} />
                ))}
                {plan.tiles.filter((t) => t.stage <= stage).map((t) => {
                  const r = tileRect(t.x, t.z);
                  return <rect key={`t${t.x},${t.z}`} {...{ x: r.x, y: r.y, width: r.w, height: r.h }} fill="#ffffff" fillOpacity={t.stage === 0 ? 0.22 : 0.1} />;
                })}
                {plan.paths.filter((t) => (stageOf.get(`${t.x},${t.z}`) ?? 0) <= stage).map((t) => {
                  const r = tileRect(t.x, t.z);
                  return <rect key={`p${t.x},${t.z}`} {...{ x: r.x, y: r.y, width: r.w, height: r.h }} fill="#e2e8f0" fillOpacity={0.55} />;
                })}
                {plan.water.map((t) => {
                  const r = tileRect(t.x, t.z);
                  return <rect key={`w${t.x},${t.z}`} {...{ x: r.x, y: r.y, width: r.w, height: r.h }} fill="#3b82f6" fillOpacity={0.45} />;
                })}
                {plan.houses.filter((t) => (stageOf.get(`${t.x},${t.z}`) ?? 0) <= stage).map((t) => {
                  const r = tileRect(t.x, t.z);
                  return <rect key={`h${t.x},${t.z}`} x={r.x + r.w * 0.25} y={r.y + r.h * 0.25} width={r.w * 0.5} height={r.h * 0.5} fill="#b45309" />;
                })}
                {one.anchors.roads.map((rd, i) => (
                  <polyline key={`r${i}`} points={rd.line.map((p) => toScreen(view, p).join(',')).join(' ')} fill="none" stroke="#f97316" strokeWidth={2} strokeDasharray="6 4" />
                ))}
                {Object.entries(plan.lots)
                  .filter(([k, l]) => !k.startsWith('decoration') && lotStage(l) <= stage)
                  .map(([k, l]) => {
                    const a = tileRect(l.x, l.z);
                    const b = tileRect(l.x + l.w - 1, l.z + l.d - 1);
                    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
                    return (
                      <g key={k}>
                        <rect x={x} y={y} width={Math.max(a.x, b.x) + b.w - x} height={Math.max(a.y, b.y) + b.h - y} fill={lotColour(k)} fillOpacity={0.55} stroke="#0f172a" strokeWidth={1} />
                        <text x={x + 2} y={y + 10} fontSize={9} fill="#fff" stroke="#0f172a" strokeWidth={2} paintOrder="stroke">
                          {short(k)}
                        </text>
                      </g>
                    );
                  })}
                {pins.map((p) => {
                  const [sx, sy] = toScreen(view, p.at);
                  const lots = Object.entries(plan.lots).filter(([k]) => {
                    const ak = k.split('.').pop()!.split('@')[0]!;
                    return p.keys.some((key) => key === ak || (key.endsWith('-') && k.startsWith(key)));
                  });
                  return (
                    <g key={p.id}>
                      {lots.map(([k, l]) => {
                        const c = tileRect(l.x + l.w / 2 - 0.5, l.z + l.d / 2 - 0.5);
                        return <line key={k} x1={sx} y1={sy} x2={c.x + c.w / 2} y2={c.y + c.h / 2} stroke="#fff" strokeOpacity={0.7} strokeWidth={1} />;
                      })}
                      <circle
                        cx={sx}
                        cy={sy}
                        r={9}
                        fill={p.id === 'centre' ? '#facc15' : p.hand ? '#ec4899' : '#0ea5e9'}
                        stroke="#fff"
                        strokeWidth={2}
                        className="cursor-grab"
                        onPointerDown={(e) => {
                          (e.target as Element).setPointerCapture?.(e.pointerId);
                          drag.current = p.id;
                        }}
                      />
                      <text x={sx + 11} y={sy + 4} fontSize={11} fill="#fff" stroke="#0f172a" strokeWidth={3} paintOrder="stroke">
                        {p.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2">
              Land stage {stage}
              <input type="range" min={0} max={5} value={stage} onChange={(e) => setStage(Number(e.target.value))} />
            </label>
            <button disabled={!Object.keys(moved).length} onClick={saveMoves} className="rounded bg-sky-600 px-3 py-1 disabled:opacity-40">
              Save moved pins
            </button>
            <button onClick={() => void save({ reviewed: !one?.anchors.reviewed })} className="rounded bg-emerald-700 px-3 py-1">
              {one?.anchors.reviewed ? 'Mark not reviewed' : 'Mark reviewed ✓'}
            </button>
          </div>
          {one && (
            <div className="text-xs text-slate-300">
              {one.anchors.review.map((r) => (
                <p key={r} className="text-amber-300">! {r}</p>
              ))}
              {(one.anchors.notes ?? []).map((r) => (
                <p key={r}>· {r}</p>
              ))}
              <ul className="mt-1">
                {pins.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.id === 'centre' ? '#facc15' : p.hand ? '#ec4899' : '#0ea5e9' }} />
                    {p.label}
                    {p.id !== 'centre' && (
                      <button onClick={() => dropPin(p.keys)} className="text-rose-300 underline">
                        remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-1">{status}</p>
              <p className="mt-1 text-slate-500">Yellow: boundary · white: island land (brighter: first land) · orange dashes: main roads · pins: blue automatic, pink by hand, yellow centre. Imagery © Esri.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
