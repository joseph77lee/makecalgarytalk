import { useEffect, useMemo, useRef, useState } from 'react';
import { isShapes, type MapCommunity, type MapShapes } from '../geometry';

/**
 * DRAFT (dev only, `?mapdraft`): a look for the World Map to show the operator before building it
 * (2026-12-02): the city as one floating island (a), lived-in communities in colour and the rest in
 * soft mist (b), rivers, parks and landmarks to find your way with names when zoomed in (c), and
 * the city filling the phone's width (d). Statuses here are made up for the picture.
 */

interface Extra {
  water: { type: string; ring: number[] }[];
  landmarks: { key: string; name: string; at: [number, number] }[];
}

const SOIL = '#c99a6b';
const SOIL_DARK = '#a77b54';
const MIST = '#eef3f8';
const MIST_EDGE = '#dfe7f0';
const GREENS = ['#a8d88a', '#9fd47a', '#b5de8f', '#93cb6c', '#bfe39a'];
const WATER = '#8ec5ea';
const PARK = '#b8dc95';
const ROOFS = ['#f4978e', '#b8a9e8', '#8ec5ea', '#f6d37a', '#f2a6c8'];
/** Communities shown as lived in for the picture (a few in each part of the city). */
const LIVED = new Set(['MAH', 'AUB', 'CRA', 'VAR', 'BOW', 'BEL', 'HIL', 'SSD', 'TUX', 'EVN', 'PAN', 'SAD', 'FAL', 'LKB', 'SIL', 'ROY', 'CHN', 'DNC', 'BLN', 'MIS', 'COP', 'SET', 'WIL', 'RID', 'BRD']);

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function WorldMapDraft() {
  const [shapes, setShapes] = useState<MapShapes | null>(null);
  const [extra, setExtra] = useState<Extra | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    void fetch('/worldmap/calgary.json').then((r) => r.json()).then((d: unknown) => isShapes(d) && setShapes(d));
    void fetch('/worldmap/water.json').then((r) => r.json()).then((d: Extra) => setExtra(d));
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const mine = useMemo(() => shapes?.communities.find((c) => c.code === 'MAH') ?? null, [shapes]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !shapes || !extra) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = size.w * dpr;
    el.height = size.h * dpr;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(ctx, size.w, size.h, shapes, extra, zoomed ? mine : null);
  }, [shapes, extra, size, zoomed, mine]);

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} className="block" />
      <div className="pointer-events-none absolute inset-x-0 top-0 p-3">
        <div className="pointer-events-auto rounded-full bg-white/90 px-4 py-2.5 text-sm text-slate-400 shadow-sm">🔎 Which community do you live in?</div>
      </div>
      <div className="absolute inset-x-3 bottom-3 rounded-3xl bg-white/95 p-3 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-slate-800">🏘️ Grow your neighbourhood together</p>
            <p className="text-xs text-slate-500">Draft look · statuses are made up</p>
          </div>
          <button type="button" onClick={() => setZoomed(!zoomed)} className="shrink-0 rounded-full bg-sky-100 px-3 py-1.5 text-xs font-semibold text-sky-800">
            {zoomed ? 'Whole city' : 'Zoom in'}
          </button>
        </div>
      </div>
    </div>
  );
}

function draw(ctx: CanvasRenderingContext2D, W: number, H: number, shapes: MapShapes, extra: Extra, focus: MapCommunity | null) {
  // (d) the city fills the phone's width; zoomed in, about 7 km across around my community
  const pad = 10;
  const baseScale = (W - pad * 2) / shapes.width;
  const scale = focus ? W / 7000 : baseScale;
  const cx = focus ? focus.label[0] : shapes.width / 2;
  const cy = focus ? focus.label[1] : shapes.height / 2;
  const ox = W / 2 - cx * scale;
  const oy = H * 0.5 - cy * scale + (focus ? 0 : 10);
  const X = (x: number) => ox + x * scale;
  const Y = (y: number) => oy + y * scale;
  const depth = Math.max(8, Math.min(22, scale * 900));

  // sky and the Rockies on the western horizon
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#cfe8fa');
  sky.addColorStop(1, '#f1f7fd');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  if (!focus) mountains(ctx, W, Y(0) - 6);

  const ring = (r: number[], dy = 0) => {
    ctx.beginPath();
    ctx.moveTo(X(r[0]!), Y(r[1]!) + dy);
    for (let i = 2; i < r.length; i += 2) ctx.lineTo(X(r[i]!), Y(r[i + 1]!) + dy);
    ctx.closePath();
  };
  const parks = extra.landmarks.filter((l) => l.key === 'nose-hill' || l.key === 'fish-creek');
  const parkShape = (l: Extra['landmarks'][number], dy = 0) => {
    ctx.beginPath();
    if (l.key === 'nose-hill') ctx.ellipse(X(l.at[0]), Y(l.at[1]) + dy, 1900 * scale, 1500 * scale, 0, 0, Math.PI * 2);
    else ctx.ellipse(X(l.at[0]) - 1200 * scale, Y(l.at[1]) + dy, 6200 * scale, 700 * scale, -0.05, 0, Math.PI * 2);
  };

  // (a) a soft shadow under the island, then its earth sides (the land drawn lower, darker)
  if (!focus) {
    ctx.fillStyle = 'rgba(80, 100, 130, 0.12)';
    ctx.beginPath();
    ctx.ellipse(W / 2, Y(shapes.height) + 26, (W / 2) * 0.82, 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  for (const [dy, colour] of [
    [depth, SOIL_DARK],
    [depth * 0.55, SOIL],
  ] as const) {
    ctx.fillStyle = colour;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 3;
    for (const c of shapes.communities)
      for (const r of c.rings) {
        ring(r, dy);
        ctx.fill();
        ctx.stroke();
      }
    for (const l of parks) {
      parkShape(l, dy);
      ctx.fill();
    }
  }

  // parks fill the gaps between communities
  ctx.fillStyle = PARK;
  for (const l of parks) {
    parkShape(l);
    ctx.fill();
  }

  // (b) lived-in communities in greens, the others in soft mist
  for (const c of shapes.communities) {
    const lived = LIVED.has(c.code);
    ctx.fillStyle = lived ? GREENS[hash(c.code) % GREENS.length]! : MIST;
    ctx.strokeStyle = lived ? 'rgba(255,255,255,0.9)' : MIST_EDGE;
    ctx.lineWidth = lived ? 1.2 : 0.8;
    for (const r of c.rings) {
      ring(r);
      ctx.fill();
      ctx.stroke();
    }
  }

  // (c) water: lakes, the reservoir and the rivers
  // water stays inside the land (river pieces run on past the city edge)
  ctx.save();
  ctx.beginPath();
  for (const c of shapes.communities)
    for (const r of c.rings) {
      ctx.moveTo(X(r[0]!), Y(r[1]!));
      for (let i = 2; i < r.length; i += 2) ctx.lineTo(X(r[i]!), Y(r[i + 1]!));
      ctx.closePath();
    }
  ctx.clip();
  ctx.fillStyle = WATER;
  for (const w of extra.water) {
    ring(w.ring);
    ctx.fill();
  }
  ctx.restore();

  // CTrain, thin
  for (const l of shapes.ctrain?.lines ?? []) {
    ctx.strokeStyle = l.colour;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = focus ? 3 : 1.6;
    ctx.beginPath();
    for (let i = 0; i < l.points.length; i += 2) {
      if (i) ctx.lineTo(X(l.points[i]!), Y(l.points[i + 1]!));
      else ctx.moveTo(X(l.points[i]!), Y(l.points[i + 1]!));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // (b) little houses on lived-in communities; mist puffs on a few of the others
  const s = focus ? 18 : 9;
  for (const c of shapes.communities) {
    const [lx, ly] = [X(c.label[0]), Y(c.label[1])];
    if (LIVED.has(c.code)) house(ctx, lx, ly, s, ROOFS[hash(c.code) % ROOFS.length]!);
    else if (hash(c.code) % 3 === 0) puff(ctx, lx, ly, s * 0.9);
  }

  // (c) landmarks with small labels
  for (const l of extra.landmarks) {
    const [lx, ly] = [X(l.at[0]), Y(l.at[1])];
    landmarkIcon(ctx, l.key, lx, ly, focus ? 22 : 13);
    if (l.key !== 'bow-river' || focus) label(ctx, l.name, lx, ly + (focus ? 18 : 11), focus ? 11 : 8.5, l.key === 'bow-river' ? '#2f6f9f' : '#334155');
  }
  if (!focus) {
    const bow = extra.landmarks.find((l) => l.key === 'bow-river');
    if (bow) label(ctx, 'Bow River', X(bow.at[0]) - 14, Y(bow.at[1]) - 6, 8.5, '#2f6f9f', true);
  }

  // (c) names when zoomed in
  if (focus) {
    for (const c of shapes.communities) {
      const [lx, ly] = [X(c.label[0]), Y(c.label[1])];
      if (lx < -40 || lx > W + 40 || ly < -20 || ly > H + 20) continue;
      label(ctx, c.name, lx, ly + 16, c.code === focus.code ? 12 : 10, c.code === focus.code ? '#c2410c' : '#475569', false, c.code === focus.code);
    }
  }
}

function mountains(ctx: CanvasRenderingContext2D, W: number, base: number) {
  const peaks = [
    [0.02, 70],
    [0.12, 95],
    [0.22, 60],
    [0.31, 82],
    [0.4, 50],
    [0.5, 38],
    [0.62, 30],
  ] as const;
  for (const [far, colour, snow] of [
    [true, '#c3d2e6', '#eef3fa'],
    [false, '#a9bcd6', '#ffffff'],
  ] as const) {
    for (const [fx, h] of peaks) {
      const x = fx * W + (far ? 18 : 0);
      const hh = h * (far ? 1.1 : 0.8);
      const half = hh * 0.9;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x - half, base);
      ctx.lineTo(x, base - hh);
      ctx.lineTo(x + half, base);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = snow;
      ctx.beginPath();
      ctx.moveTo(x - half * 0.28, base - hh * 0.72);
      ctx.lineTo(x, base - hh);
      ctx.lineTo(x + half * 0.28, base - hh * 0.72);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function house(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, roof: string) {
  ctx.fillStyle = '#fbf3e4';
  ctx.fillRect(x - s * 0.4, y - s * 0.15, s * 0.8, s * 0.55);
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.52, y - s * 0.12);
  ctx.lineTo(x, y - s * 0.55);
  ctx.lineTo(x + s * 0.52, y - s * 0.12);
  ctx.closePath();
  ctx.fill();
}

function puff(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const [dx, dy, r] of [
    [-0.35, 0.05, 0.3],
    [0, -0.08, 0.38],
    [0.35, 0.05, 0.3],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

function landmarkIcon(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, s: number) {
  ctx.save();
  ctx.translate(x, y);
  switch (key) {
    case 'calgary-tower':
      ctx.fillStyle = '#e7e2d6';
      ctx.fillRect(-s * 0.08, -s * 0.9, s * 0.16, s * 1.0);
      ctx.fillStyle = '#d9534f';
      ctx.fillRect(-s * 0.26, -s * 1.02, s * 0.52, s * 0.2);
      ctx.fillStyle = '#9aa5b5';
      ctx.fillRect(-s * 0.03, -s * 1.3, s * 0.06, s * 0.28);
      break;
    case 'saddledome':
      ctx.fillStyle = '#d5dde8';
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, s * 0.1);
      ctx.quadraticCurveTo(-s * 0.25, -s * 0.15, 0, -s * 0.05);
      ctx.quadraticCurveTo(s * 0.25, -s * 0.15, s * 0.5, s * 0.1);
      ctx.lineTo(s * 0.45, s * 0.3);
      ctx.lineTo(-s * 0.45, s * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#c0392b';
      ctx.fillRect(-s * 0.45, s * 0.18, s * 0.9, s * 0.06);
      break;
    case 'airport':
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, 0);
      ctx.lineTo(s * 0.5, -s * 0.06);
      ctx.lineTo(s * 0.5, s * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-s * 0.05, -s * 0.4, s * 0.12, s * 0.8);
      ctx.fillRect(-s * 0.42, -s * 0.15, s * 0.08, s * 0.3);
      break;
    case 'nose-hill':
    case 'fish-creek':
      for (const [dx, h] of [
        [-0.3, 0.7],
        [0.05, 0.9],
        [0.35, 0.65],
      ] as const) {
        ctx.fillStyle = '#5f9a6a';
        ctx.beginPath();
        ctx.moveTo(dx * s - s * 0.2, s * 0.15);
        ctx.lineTo(dx * s, s * 0.15 - h * s);
        ctx.lineTo(dx * s + s * 0.2, s * 0.15);
        ctx.closePath();
        ctx.fill();
      }
      break;
    default:
      break;
  }
  ctx.restore();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string, italic = false, strong = false) {
  ctx.font = `${italic ? 'italic ' : ''}${strong ? 700 : 600} ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width;
  if (!italic) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2 - 4, y - size * 0.75, w + 8, size * 1.5, size);
    ctx.fill();
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}
