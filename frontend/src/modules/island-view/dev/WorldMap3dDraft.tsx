import { Html, MapControls, OrthographicCamera } from '@react-three/drei';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Color, Matrix4, Quaternion, Vector3, type Group, type InstancedMesh } from 'three';
import { box, type BoxPart } from '../assets/boxes';
import { observationTower } from '../assets/voxel/uniqueLandmarksThree';
import { BoxBatch } from '../scene/BoxBatch';
import { useHtmlPortal } from '../scene/htmlPortal';

/**
 * DRAFT (dev only, `?map3d`): the World Map as one connected voxel Calgary (operator idea
 * 2026-12-02), to check the look and the phone frame rate before deciding. Every community is a
 * patch of voxel land from its real boundary (1 block = 250 m); unsettled land is plain, lived-in
 * communities grow houses and trees with their level (made up here). Rivers and lakes, Nose Hill,
 * Fish Creek, the CTrain with a moving train, the Calgary Tower, the Saddledome, the airport and
 * the Rockies to the west are always there. Tap a community to see its name.
 */

const CELL_M = 250;

interface Community {
  code: string;
  name: string;
  label: [number, number];
  rings: number[][];
}
interface Shapes {
  width: number;
  height: number;
  communities: Community[];
  ctrain?: { lines: { line: string; colour: string; points: number[] }[] };
}
interface Extra {
  water: { ring: number[] }[];
  landmarks: { key: string; name: string; at: [number, number] }[];
}

/** Made-up development for the picture: community → level 1–4. */
const LIVED: Record<string, number> = { MAH: 3, AUB: 2, CRA: 1, VAR: 2, BOW: 4, HIL: 3, SSD: 2, TUX: 1, EVN: 2, PAN: 1, SAD: 1, LKB: 3, SIL: 1, ROY: 2, CHN: 1, BLN: 2, MIS: 2, COP: 1, SET: 1, WIL: 2, BRD: 3, DNC: 4 };

const MEADOW = ['#d6e8b0', '#dcecb7', '#d0e3a8'];
const LIVED_GREEN = ['#8fd067', '#84c85e', '#9bd874'];
const SOIL = '#b98b5e';
const SOIL_DARK = '#9c7350';
const WATER = '#6fb6ea';
const HILL = ['#bcd27f', '#b2ca74', '#a8c26a'];
const ROOFS = ['#f4978e', '#b8a9e8', '#8ec5ea', '#f6d37a', '#f2a6c8'];

function inRing(r: number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function rnd(a: number, b = 0): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

interface Grid {
  cols: number;
  rows: number;
  /** community index per cell, −1 none, −2 land between communities (filled holes) */
  owner: Int16Array;
  water: Uint8Array;
  hill: Float32Array;
  park: Uint8Array;
}

function buildGrid(shapes: Shapes, extra: Extra): Grid {
  const cols = Math.ceil(shapes.width / CELL_M);
  const rows = Math.ceil(shapes.height / CELL_M);
  const owner = new Int16Array(cols * rows).fill(-1);
  const boxes = shapes.communities.map((c) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of c.rings)
      for (let i = 0; i < r.length; i += 2) {
        minX = Math.min(minX, r[i]!);
        maxX = Math.max(maxX, r[i]!);
        minY = Math.min(minY, r[i + 1]!);
        maxY = Math.max(maxY, r[i + 1]!);
      }
    return { minX, minY, maxX, maxY };
  });
  shapes.communities.forEach((c, k) => {
    const b = boxes[k]!;
    for (let row = Math.floor(b.minY / CELL_M); row <= Math.floor(b.maxY / CELL_M); row++)
      for (let col = Math.floor(b.minX / CELL_M); col <= Math.floor(b.maxX / CELL_M); col++) {
        if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
        const x = (col + 0.5) * CELL_M, y = (row + 0.5) * CELL_M;
        if (c.rings.some((r) => inRing(r, x, y))) owner[row * cols + col] = k;
      }
  });
  // holes inside the city (parks, industry) become land: flood the outside, the rest is inside
  const outside = new Uint8Array(cols * rows);
  const stack: number[] = [];
  for (let col = 0; col < cols; col++) stack.push(col, (rows - 1) * cols + col);
  for (let row = 0; row < rows; row++) stack.push(row * cols, row * cols + cols - 1);
  while (stack.length) {
    const i = stack.pop()!;
    if (outside[i] || owner[i]! >= 0) continue;
    outside[i] = 1;
    const col = i % cols, row = (i / cols) | 0;
    if (col > 0) stack.push(i - 1);
    if (col < cols - 1) stack.push(i + 1);
    if (row > 0) stack.push(i - cols);
    if (row < rows - 1) stack.push(i + cols);
  }
  for (let i = 0; i < owner.length; i++) if (owner[i] === -1 && !outside[i]) owner[i] = -2;
  // water: any of four samples inside a water piece
  const water = new Uint8Array(cols * rows);
  for (const w of extra.water) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < w.ring.length; i += 2) {
      minX = Math.min(minX, w.ring[i]!);
      maxX = Math.max(maxX, w.ring[i]!);
      minY = Math.min(minY, w.ring[i + 1]!);
      maxY = Math.max(maxY, w.ring[i + 1]!);
    }
    for (let row = Math.floor(minY / CELL_M); row <= Math.floor(maxY / CELL_M); row++)
      for (let col = Math.floor(minX / CELL_M); col <= Math.floor(maxX / CELL_M); col++) {
        if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
        const i = row * cols + col;
        if (owner[i]! === -1) continue;
        for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.5]] as const)
          if (inRing(w.ring, (col + fx) * CELL_M, (row + fy) * CELL_M)) {
            water[i] = 1;
            break;
          }
      }
  }
  // Nose Hill: a terraced hill; Fish Creek: a wooded valley
  const hill = new Float32Array(cols * rows);
  const park = new Uint8Array(cols * rows);
  const nose = extra.landmarks.find((l) => l.key === 'nose-hill');
  const fish = extra.landmarks.find((l) => l.key === 'fish-creek');
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      if (owner[i] === -1) continue;
      const x = (col + 0.5) * CELL_M, y = (row + 0.5) * CELL_M;
      if (nose && owner[i] === -2) {
        const d = Math.hypot((x - nose.at[0]) / 2100, (y - nose.at[1]) / 1700);
        if (d < 1) hill[i] = Math.ceil((1 - d) * 4) * 0.35;
      }
      if (fish && owner[i] === -2 && Math.abs(y - fish.at[1]) < 900 && Math.abs(x - fish.at[0] + 1200) < 6500) park[i] = 1;
    }
  return { cols, rows, owner, water, hill, park };
}

/** The land blocks: a grass top per cell (tappable), earth sides only along the edges. */
function Ground({ grid, shapes, onPick }: { grid: Grid; shapes: Shapes; onPick: (k: number) => void }) {
  const ref = useRef<InstancedMesh>(null);
  const cells = useMemo(() => {
    const out: { i: number; col: number; row: number; h: number; c: string }[] = [];
    for (let i = 0; i < grid.owner.length; i++) {
      const k = grid.owner[i]!;
      if (k === -1) continue;
      const col = i % grid.cols, row = (i / grid.cols) | 0;
      const code = k >= 0 ? shapes.communities[k]!.code : '';
      const n = Math.floor(rnd(col, row) * 3);
      const c = grid.water[i] ? WATER : grid.hill[i]! > 0 ? HILL[n]! : grid.park[i] ? '#a3cf7e' : LIVED[code] ? LIVED_GREEN[n]! : k === -2 ? '#c9dfa0' : MEADOW[n]!;
      out.push({ i, col, row, h: grid.water[i] ? -0.12 : grid.hill[i]!, c });
    }
    return out;
  }, [grid, shapes]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), col = new Color();
    cells.forEach((cell, j) => {
      m.compose(p.set(cell.col + 0.5, cell.h / 2 - 0.15, cell.row + 0.5), q, s.set(1, 0.3 + cell.h, 1));
      mesh.setMatrixAt(j, m);
      mesh.setColorAt(j, col.set(cell.c));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [cells]);
  const sides = useMemo(() => {
    const parts: BoxPart[] = [];
    const land = (col: number, row: number) => col >= 0 && row >= 0 && col < grid.cols && row < grid.rows && grid.owner[row * grid.cols + col] !== -1;
    for (const cell of cells) {
      const edge = !land(cell.col + 1, cell.row) || !land(cell.col - 1, cell.row) || !land(cell.col, cell.row + 1) || !land(cell.col, cell.row - 1);
      if (!edge) continue;
      parts.push(box('solid', cell.col + 0.5, -2.6, cell.row + 0.5, 1, 1.4, 1, SOIL_DARK), box('solid', cell.col + 0.5, -1.2, cell.row + 0.5, 1, 0.9, 1, SOIL));
    }
    return parts;
  }, [cells, grid]);
  const down = useRef<[number, number] | null>(null);
  return (
    <>
      <instancedMesh
        ref={ref}
        args={[undefined, undefined, cells.length]}
        frustumCulled={false}
        onPointerDown={(e: ThreeEvent<PointerEvent>) => {
          down.current = [e.clientX, e.clientY];
        }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          const d = down.current;
          if (d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 6) return;
          e.stopPropagation();
          const cell = e.instanceId !== undefined ? cells[e.instanceId] : undefined;
          if (cell) onPick(grid.owner[cell.i]!);
        }}
      >
        <boxGeometry />
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>
      <BoxBatch parts={sides} castShadow={false} receiveShadow={false} />
    </>
  );
}

/** Houses and trees on lived-in communities (count grows with the level), trees in Fish Creek, the city's landmarks and the Rockies. */
function Props({ grid, shapes, extra }: { grid: Grid; shapes: Shapes; extra: Extra }) {
  const parts = useMemo(() => {
    const out: BoxPart[] = [];
    const tree = (x: number, z: number, y: number, n: number) => {
      out.push(box('solid', x, y, z, 0.1, 0.25, 0.1, '#8b6a4b'));
      out.push(box('solid', x, y + 0.25, z, 0.45, 0.45, 0.45, ['#6fb35a', '#5f9a6a', '#7cbf63'][n % 3]!));
    };
    const house = (x: number, z: number, n: number) => {
      out.push(box('solid', x, 0, z, 0.46, 0.32, 0.42, '#fbf3e4'));
      out.push(box('solid', x, 0.32, z, 0.54, 0.18, 0.5, ROOFS[n % ROOFS.length]!));
    };
    for (let i = 0; i < grid.owner.length; i++) {
      const k = grid.owner[i]!;
      if (grid.water[i]) continue;
      const col = i % grid.cols, row = (i / grid.cols) | 0;
      const r = rnd(col, row);
      if (k >= 0) {
        const level = LIVED[shapes.communities[k]!.code] ?? 0;
        if (level > 0 && r < 0.14 * level) house(col + 0.3 + rnd(row, col) * 0.4, row + 0.3 + rnd(col + 7, row) * 0.4, col + row);
        if (level > 0 && rnd(col + 3, row + 5) < 0.06 * level) tree(col + 0.75, row + 0.25, 0, col);
        // unsettled land: a lone tree now and then
        if (level === 0 && r < 0.02) tree(col + 0.5, row + 0.5, 0, row);
      } else if (grid.park[i] && r < 0.55) tree(col + 0.3 + rnd(row, col) * 0.4, row + 0.5, 0, col + row);
    }
    // downtown towers around the Calgary Tower
    const dnc = shapes.communities.find((c) => c.code === 'DNC');
    if (dnc) {
      const [cx, cz] = [dnc.label[0] / CELL_M, dnc.label[1] / CELL_M];
      for (let j = 0; j < 14; j++) {
        const x = cx + (rnd(j, 1) - 0.5) * 5, z = cz + (rnd(j, 2) - 0.5) * 2.5;
        const h = 1.4 + rnd(j, 3) * 3.4;
        out.push(box('solid', x, 0, z, 0.5, h, 0.5, ['#a9c3dd', '#c8d3df', '#e6d3b3', '#9fb7cf'][j % 4]!));
      }
    }
    // Saddledome: a curved roof on a round base
    const sd = extra.landmarks.find((l) => l.key === 'saddledome');
    if (sd) {
      const [x, z] = [sd.at[0] / CELL_M, sd.at[1] / CELL_M];
      out.push(box('solid', x, 0, z, 1.4, 0.35, 1.4, '#d6dde7'));
      for (let j = -3; j <= 3; j++) out.push(box('solid', x + j * 0.2, 0.35 + Math.abs(j) * 0.06, z, 0.2, 0.12, 1.3, '#c4ccd8'));
      out.push(box('solid', x, 0.2, z + 0.71, 1.4, 0.06, 0.02, '#c0392b'));
    }
    // airport: two north–south runways and the east–west one, a terminal
    const ap = extra.landmarks.find((l) => l.key === 'airport');
    if (ap) {
      const [x, z] = [ap.at[0] / CELL_M, ap.at[1] / CELL_M];
      out.push(box('solid', x - 0.7, 0.01, z, 0.35, 0.03, 15, '#7d8592'), box('solid', x + 1.8, 0.01, z - 1, 0.35, 0.03, 17, '#7d8592'), box('solid', x - 2.5, 0.01, z - 2.5, 9, 0.03, 0.3, '#7d8592'));
      out.push(box('solid', x - 2.6, 0, z + 1.5, 1.6, 0.3, 0.8, '#e8ecf2'), box('solid', x - 2.0, 0, z + 1.2, 0.2, 0.9, 0.2, '#e8ecf2'));
    }
    // the Rockies on the horizon to the north-west: a range of overlapping stepped peaks, snow on top
    for (let j = 0; j < 18; j++) {
      const x = -20 + j * ((grid.cols * 0.75 + 20) / 18) + (rnd(j, 8) - 0.5) * 4;
      const z = -10 - rnd(j, 9) * 8 - (j < 6 ? (6 - j) * 1.5 : 0);
      const h = 6 + rnd(j, 4) * 9 - j * 0.25;
      const steps = 6;
      for (let s = 0; s < steps; s++) {
        const w = (8 + rnd(j, 5) * 5) * (1 - s / steps) + 0.6;
        const snowy = s >= steps - 2;
        out.push(box('solid', x, -2.6 + s * (h / steps), z, w, h / steps + 0.01, w * 0.85, snowy ? '#f5f8fc' : ['#8796ae', '#95a4ba', '#a3b0c4'][(s + j) % 3]!));
      }
    }
    return out;
  }, [grid, shapes, extra]);
  const tower = useMemo(() => observationTower(1), []);
  const dnc = shapes.communities.find((c) => c.code === 'DNC');
  return (
    <>
      <BoxBatch parts={parts} castShadow={false} receiveShadow={false} />
      {dnc && (
        <group position={[dnc.label[0] / CELL_M + 0.5, 0, dnc.label[1] / CELL_M + 1.5]} scale={0.9}>
          <BoxBatch parts={tower} castShadow={false} receiveShadow={false} />
        </group>
      )}
    </>
  );
}

/** CTrain tracks and a train running along the Red Line. */
function Ctrain({ shapes }: { shapes: Shapes }) {
  const parts = useMemo(() => {
    const out: BoxPart[] = [];
    for (const l of shapes.ctrain?.lines ?? []) {
      for (let i = 2; i < l.points.length; i += 2) {
        const [ax, az, bx, bz] = [l.points[i - 2]! / CELL_M, l.points[i - 1]! / CELL_M, l.points[i]! / CELL_M, l.points[i + 1]! / CELL_M];
        const len = Math.hypot(bx - ax, bz - az);
        out.push({ layer: 'solid', p: [(ax + bx) / 2, 0.04, (az + bz) / 2], s: [len + 0.1, 0.06, 0.22], c: l.colour, r: [0, -Math.atan2(bz - az, bx - ax), 0] });
      }
    }
    return out;
  }, [shapes]);
  const red = shapes.ctrain?.lines.find((l) => l.line.toLowerCase().includes('red')) ?? shapes.ctrain?.lines[0];
  const path = useMemo(() => {
    if (!red) return null;
    const pts: [number, number][] = [];
    for (let i = 0; i < red.points.length; i += 2) pts.push([red.points[i]! / CELL_M, red.points[i + 1]! / CELL_M]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    return { pts, cum, total: cum[cum.length - 1]! };
  }, [red]);
  const train = useRef<Group>(null);
  useFrame(({ clock }) => {
    const g = train.current;
    if (!g || !path) return;
    // there and back along the line, about 40 s each way
    const u = (clock.elapsedTime / 40) % 2;
    const d = (u < 1 ? u : 2 - u) * path.total;
    let i = 1;
    while (i < path.cum.length - 1 && path.cum[i]! < d) i++;
    const [a, b] = [path.pts[i - 1]!, path.pts[i]!];
    const f = (d - path.cum[i - 1]!) / Math.max(1e-6, path.cum[i]! - path.cum[i - 1]!);
    g.position.set(a[0] + (b[0] - a[0]) * f, 0.1, a[1] + (b[1] - a[1]) * f);
    g.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  return (
    <>
      <BoxBatch parts={parts} castShadow={false} receiveShadow={false} />
      <group ref={train}>
        <mesh position={[0, 0.12, 0]}>
          <boxGeometry args={[1.6, 0.24, 0.3]} />
          <meshStandardMaterial color="#d9534f" />
        </mesh>
        <mesh position={[0, 0.2, 0.152]}>
          <boxGeometry args={[1.4, 0.06, 0.01]} />
          <meshStandardMaterial color="#f3f6fa" />
        </mesh>
      </group>
    </>
  );
}

/** Landmark and home labels (HTML overlays in a fixed container, see htmlPortal.ts). */
function Labels({ extra, mah }: { extra: Extra; mah: Community | null }) {
  const portal = useHtmlPortal();
  return (
    <>
          {extra.landmarks
        .filter((l) => l.key !== 'bow-river')
        .map((l) => (
          <Html key={l.key} portal={portal} position={[l.at[0] / CELL_M, l.key === 'calgary-tower' ? 7 : 1.4, l.at[1] / CELL_M]} center style={{ pointerEvents: 'none' }}>
            <span className="whitespace-nowrap rounded-full bg-white/90 px-1.5 py-px text-[10px] font-semibold text-slate-700 shadow-sm">{l.name}</span>
          </Html>
        ))}
      {mah && (
        <Html portal={portal} position={[mah.label[0] / CELL_M, 1.2, mah.label[1] / CELL_M]} center style={{ pointerEvents: 'none' }}>
          <span className="whitespace-nowrap rounded-full bg-orange-500 px-1.5 py-px text-[10px] font-bold text-white shadow">🏠 Mahogany</span>
        </Html>
      )}
    </>
  );
}

/** Frame rate, written straight into its own label so the scene never re-renders for it. */
function Fps() {
  const acc = useRef({ n: 0, t: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.n++;
    a.t += dt;
    if (a.t >= 1) {
      const el = document.getElementById('map3d-fps');
      if (el) el.textContent = `${Math.round(a.n / a.t)} fps`;
      a.n = 0;
      a.t = 0;
    }
  });
  return null;
}

export function WorldMap3dDraft() {
  const [shapes, setShapes] = useState<Shapes | null>(null);
  const [extra, setExtra] = useState<Extra | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    void fetch('/worldmap/calgary.json').then((r) => r.json()).then(setShapes);
    void fetch('/worldmap/water.json').then((r) => r.json()).then(setExtra);
  }, []);
  const grid = useMemo(() => (shapes && extra ? buildGrid(shapes, extra) : null), [shapes, extra]);
  const centre: [number, number, number] = grid ? [grid.cols / 2, 0, grid.rows / 2] : [0, 0, 0];
  const mah = shapes?.communities.find((c) => c.code === 'MAH');
  // seen from the south, tilted (north up): the city is longer north–south and fills a phone held upright
  const camPos: [number, number, number] = [centre[0], 95, centre[2] + 160];
  // the city's diagonal fills the phone's width
  const zoom = typeof window !== 'undefined' && grid ? window.innerWidth / (grid.cols * 1.08) : 3;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-gradient-to-b from-sky-200 to-sky-50">
      {grid && shapes && extra && (
        <Canvas dpr={[1, 1.5]} gl={{ antialias: true }}>
          <OrthographicCamera makeDefault position={camPos} zoom={zoom} near={1} far={1000} />
          <MapControls target={centre} enableRotate={false} minZoom={2} maxZoom={60} zoomSpeed={2.2} screenSpacePanning />
          <hemisphereLight args={['#f4f9ff', '#d8c8a8', 1.7]} />
          <directionalLight position={[-40, 120, 80]} intensity={1.6} />
          <Ground grid={grid} shapes={shapes} onPick={(k) => setPicked(k >= 0 ? shapes.communities[k]!.name : null)} />
          <Props grid={grid} shapes={shapes} extra={extra} />
          <Ctrain shapes={shapes} />
          <Labels extra={extra} mah={mah ?? null} />
          <Fps />
        </Canvas>
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3">
        <div className="pointer-events-auto rounded-full bg-white/90 px-4 py-2.5 text-sm text-slate-400 shadow-sm">🔎 Which community do you live in?</div>
        <span id="map3d-fps" className="rounded-full bg-slate-800/70 px-2 py-1 text-[11px] font-semibold text-white">…</span>
      </div>
      <div className="absolute inset-x-3 bottom-3 rounded-3xl bg-white/95 p-3 shadow-lg">
        <p className="text-sm font-bold text-slate-800">{picked ? `📍 ${picked}` : '🏘️ Grow your neighbourhood together'}</p>
        <p className="text-xs text-slate-500">3D draft · pinch to zoom, drag to move, tap a community · development is made up</p>
      </div>
    </div>
  );
}
