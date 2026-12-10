import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { MapControls } from '@react-three/drei';
import * as THREE from 'three';
import type { DayPhase } from '../common';
import { LabelLayer, LabelProjector, type LabelRefs, type MapLabel } from './labels';
import { tapOnly } from './modelKit';
import { FavouriteStar, FortModel, HouseModel, MarketLotModel, NoticeBoardModel, SignpostModel, WreathModel, YardItemModel } from './models';
import { houseSize } from './modelKit';
import { useMapData, type MapHouse, type Signpost, type Yard } from './mapStore';
import { useFavourites } from '../social';
import {
  bankDistance,
  bubbleLine,
  COMMUNITY_PLACES,
  GROUND,
  LEAVES,
  layoutSettlement,
  MARKET_HALF,
  MARKET_LOT,
  NOTICE_BOARD,
  PAN_LIMIT,
  RIVERS,
  terrainHeight,
  TERRAIN_SIZE,
  treeSpots,
  WATER,
  WATER_Y,
  type MapSeason,
  type PlacedHouse,
} from './scene';

export interface MapViewProps {
  season: MapSeason;
  phase: DayPhase;
  onOpenFort: () => void;
  onOpenNotices: () => void;
  onOpenHouse: (houseId: string) => void;
}

/** The part of drei's MapControls this file uses. */
type MapControlsImpl = { target: THREE.Vector3 };

const SEGMENTS = 100;
/** Default camera offset from its target (oblique, no rotation); closer than the prototype so people can be tapped. */
const CAMERA_OFFSET = new THREE.Vector3(24, 34, 42);

const LIGHT: Record<DayPhase, { sun: number; sunColour: string; hemi: number; dir: [number, number, number]; glow: number; sky: [string, string] }> = {
  day: { sun: 2.7, sunColour: '#fff1dc', hemi: 1.15, dir: [0.45, 1, 0.55], glow: 0, sky: ['#6fb3e6', '#d8ecf7'] },
  sunset: { sun: 2, sunColour: '#ffac64', hemi: 0.8, dir: [-1, 0.3, 0.2], glow: 0.8, sky: ['#56679e', '#f4ad78'] },
  night: { sun: 0.75, sunColour: '#9fb4ff', hemi: 0.6, dir: [0.35, 0.9, -0.4], glow: 1.9, sky: ['#0a1530', '#24365a'] },
};

const pill = 'whitespace-nowrap rounded-full border border-line bg-panel px-2.5 py-0.5 text-[12px] font-semibold text-ink shadow';
const waterText = 'whitespace-nowrap text-[13px] font-semibold italic text-white [text-shadow:0_1px_3px_rgba(0,30,60,.7)]';

function Terrain({ season }: { season: MapSeason }) {
  const built = useMemo(() => {
    let g: THREE.BufferGeometry = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, SEGMENTS, SEGMENTS);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)));
    g = g.toNonIndexed();
    g.computeVertexNormals();
    const pos = g.attributes.position;
    const faces = pos.count / 3;
    const kind = new Uint8Array(faces);
    const jitter = new Float32Array(faces);
    for (let f = 0; f < faces; f++) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = 0; k < 3; k++) {
        x += pos.getX(f * 3 + k);
        y += pos.getY(f * 3 + k);
        z += pos.getZ(f * 3 + k);
      }
      x /= 3;
      y /= 3;
      z /= 3;
      const bank = bankDistance(x, z);
      kind[f] = y < WATER_Y + 0.05 ? 4 : bank < 2.2 ? 2 : y > 3.2 ? 1 : 0;
      jitter[f] = 0.9 + (Math.abs(Math.sin(x * 3.1 + z * 1.7)) % 1) * 0.2;
    }
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
    return { g, kind, jitter };
  }, []);

  // Colours are painted on a fresh copy per season (no mutation after render).
  const geometry = useMemo(() => {
    const g = built.g.clone();
    const colours = GROUND[season].map((c) => new THREE.Color(c));
    const attr = g.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let f = 0; f < built.kind.length; f++) {
      c.copy(colours[built.kind[f]]).multiplyScalar(built.jitter[f]);
      for (let k = 0; k < 3; k++) attr.setXYZ(f * 3 + k, c.r, c.g, c.b);
    }
    return g;
  }, [built, season]);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors flatShading roughness={1} />
    </mesh>
  );
}

function Trees({ season }: { season: MapSeason }) {
  const spots = useMemo(() => treeSpots(), []);
  const broad = useMemo(() => spots.filter((s) => !s.conifer), [spots]);
  const conifers = useMemo(() => spots.filter((s) => s.conifer), [spots]);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const cones = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    broad.forEach((t, i) => {
      const y = terrainHeight(t.x, t.z);
      m.compose(v.set(t.x, y + 0.75 * t.scale, t.z), q.identity(), sc.setScalar(t.scale));
      trunks.current?.setMatrixAt(i, m);
      m.compose(v.set(t.x, y + 2.4 * t.scale, t.z), q.setFromAxisAngle(up, t.shade * 6), sc.set(1.05 * t.scale, 1.35 * t.scale, 1.05 * t.scale));
      crowns.current?.setMatrixAt(i, m);
    });
    conifers.forEach((t, i) => {
      const y = terrainHeight(t.x, t.z);
      m.compose(v.set(t.x, y + 1.7 * t.scale, t.z), q.identity(), sc.set(1.1 * t.scale, 2 * t.scale, 1.1 * t.scale));
      cones.current?.setMatrixAt(i, m);
    });
    for (const r of [trunks, crowns, cones]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
  }, [broad, conifers]);

  useLayoutEffect(() => {
    const leaves = LEAVES[season];
    const snow = new THREE.Color('#eef3f7');
    const c = new THREE.Color();
    broad.forEach((t, i) => {
      c.set(leaves[Math.floor(t.shade * leaves.length)]);
      crowns.current?.setColorAt(i, c);
    });
    conifers.forEach((t, i) => {
      c.set(['#2f5d3a', '#3a6b44', '#2a5233'][Math.floor(t.shade * 3)]);
      if (season === 'winter') c.lerp(snow, 0.45);
      cones.current?.setColorAt(i, c);
    });
    for (const r of [crowns, cones]) if (r.current?.instanceColor) r.current.instanceColor.needsUpdate = true;
  }, [broad, conifers, season]);

  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, broad.length]} castShadow>
        <cylinderGeometry args={[0.11, 0.16, 1.5, 5]} />
        <meshStandardMaterial color="#6e5038" flatShading />
      </instancedMesh>
      {/* In winter broadleaf trees are bare: trunks only, no grey blobs (§19.7). */}
      <instancedMesh ref={crowns} args={[undefined, undefined, broad.length]} castShadow visible={season !== 'winter'}>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={cones} args={[undefined, undefined, conifers.length]} castShadow>
        <coneGeometry args={[1, 1.7, 7]} />
        <meshStandardMaterial flatShading roughness={0.9} />
      </instancedMesh>
    </group>
  );
}

/** Height of a house's roof ridge (labels and the favourite star sit just above it). */
function houseTop(level: number): number {
  const size = houseSize(level);
  return level <= 1 ? size.h : size.h + size.d * 0.55;
}

/** Yard slots sit in front of the house, left to right. */
const YARD_SPOTS: [number, number][] = [
  [-1.9, 1.9],
  [1.9, 1.9],
  [2.3, -0.6],
];

function Houses({
  houses,
  placed,
  yards,
  favourites,
  glow,
  snow,
  onOpen,
}: {
  houses: MapHouse[];
  placed: PlacedHouse[];
  yards: Record<string, Yard>;
  favourites: Set<string>;
  glow: number;
  snow: number;
  onOpen: (id: string) => void;
}) {
  const byId = useMemo(() => new Map(houses.map((h) => [h.id, h])), [houses]);
  return (
    <group>
      {placed.map((p) => {
        const h = byId.get(p.id);
        if (!h) return null;
        const yard = yards[h.id];
        const size = houseSize(h.level);
        // The wreath hangs above the door; the star floats over the roof ridge.
        const top = houseTop(h.level) + 0.5;
        return (
          <group key={p.id} position={[p.x, terrainHeight(p.x, p.z) - 0.05, p.z]} rotation={[0, p.rotation, 0]} onClick={tapOnly(() => onOpen(h.id))}>
            <HouseModel level={h.level} colour={h.colour} dormant={h.dormant} lanterns={h.lanterns} glow={glow} snow={snow} />
            {yard?.items.map((y) => {
              const spot = YARD_SPOTS[y.slot];
              return spot ? (
                <group key={y.slot} position={[spot[0], 0, spot[1]]}>
                  <YardItemModel item={y.item} glow={glow} />
                </group>
              ) : null;
            })}
            {(yard?.wreath || h.housewarming) && (
              <group position={h.level <= 1 ? [0, 0.55, size.d / 2 + 0.05] : [-size.w * 0.2, Math.min(1.25, size.h - 0.3), size.d / 2 + 0.06]}>
                <WreathModel />
              </group>
            )}
            {h.ownerKey && favourites.has(h.ownerKey) && (
              <group position={[0, top, 0]}>
                <FavouriteStar />
              </group>
            )}
            {/* An invisible, larger target so small houses are easy to tap on a phone. */}
            <mesh position={[0, 1.2, 0]} visible={false}>
              <boxGeometry args={[3.4, 2.6, 3.4]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

interface SignSpot extends Signpost {
  x: number;
  z: number;
}

/** Signposts stand near the fort on their community's side, up to three per community. */
function signpostSpots(signposts: Signpost[]): SignSpot[] {
  const perCommunity = new Map<string, number>();
  return signposts.map((s) => {
    const i = perCommunity.get(s.communityCode) ?? 0;
    perCommunity.set(s.communityCode, i + 1);
    const a = (((COMMUNITY_PLACES[s.communityCode]?.bearing ?? 180) + (i - 1) * 7) * Math.PI) / 180;
    const r = 11.2;
    return { ...s, x: Math.sin(a) * r, z: -Math.cos(a) * r };
  });
}

/** Where to write each river's name: a point of its bank near the middle of the view. */
function riverLabelSpot(name: string): [number, number, number] {
  const ring = RIVERS.find((r) => r.name === name)?.ring ?? [];
  let best: [number, number] = [0, 0];
  let bestD = Infinity;
  const aim: [number, number] = name === 'Bow River' ? [-45, -20] : [12, 45];
  for (const [x, z] of ring) {
    const d = Math.hypot(x - aim[0], z - aim[1]);
    if (d < bestD) {
      bestD = d;
      best = [x, z];
    }
  }
  return [best[0], 0.4, best[1]];
}

function Lights({ phase }: { phase: DayPhase }) {
  const sun = useRef<THREE.DirectionalLight>(null);
  const small = typeof window !== 'undefined' && window.innerWidth < 700;
  const l = LIGHT[phase];
  const dir = useMemo(() => new THREE.Vector3(...l.dir).normalize(), [l]);
  useFrame((state) => {
    const t = (state.controls as unknown as MapControlsImpl | null)?.target;
    if (!sun.current || !t) return;
    sun.current.position.copy(t).addScaledVector(dir, 140);
    sun.current.target.position.copy(t);
    sun.current.target.updateMatrixWorld();
  });
  return (
    <>
      <hemisphereLight args={['#bfe0ff', phase === 'night' ? '#2a3040' : '#6d5a42', l.hemi]} />
      <directionalLight
        ref={sun}
        color={l.sunColour}
        intensity={l.sun}
        castShadow
        shadow-mapSize={[small ? 1024 : 2048, small ? 1024 : 2048]}
        shadow-camera-left={-70}
        shadow-camera-right={70}
        shadow-camera-top={70}
        shadow-camera-bottom={-70}
        shadow-bias={-0.0006}
        shadow-normalBias={0.04}
      />
    </>
  );
}

/** Keeps the camera inside the map and flies to a requested spot (Map places, Home). */
function CameraRig() {
  const focus = useMapData((s) => s.focus);
  const goal = useRef<THREE.Vector3 | null>(null);
  useEffect(() => {
    if (focus) goal.current = new THREE.Vector3(focus.x, 0, focus.z);
  }, [focus]);
  useFrame((state, dt) => {
    const controls = state.controls as unknown as MapControlsImpl | null;
    if (!controls) return;
    const camera = state.camera;
    const t = controls.target;
    if (goal.current) {
      const step = new THREE.Vector3().subVectors(goal.current, t).multiplyScalar(Math.min(1, dt * 4));
      t.add(step);
      camera.position.add(step);
      if (step.lengthSq() < 0.0004) goal.current = null;
    }
    const cx = Math.max(-PAN_LIMIT, Math.min(PAN_LIMIT, t.x)) - t.x;
    const cz = Math.max(-PAN_LIMIT, Math.min(PAN_LIMIT, t.z)) - t.z;
    if (cx || cz) {
      t.x += cx;
      t.z += cz;
      camera.position.x += cx;
      camera.position.z += cz;
    }
  });
  return null;
}

/** The Fort Era map (requirement.md v2.1 §4, §7.1): the first screen, under the panels. */
export function MapView({ season, phase, onOpenFort, onOpenNotices, onOpenHouse }: MapViewProps) {
  const houses = useMapData((s) => s.houses);
  const signposts = useMapData((s) => s.signposts);
  const yards = useMapData((s) => s.yards);
  const favouriteKeys = useFavourites((s) => s.keys);
  const favourites = useMemo(() => new Set(favouriteKeys), [favouriteKeys]);
  const latest = useMapData((s) => s.latest);
  const newCount = useMapData((s) => s.newCount);
  const l = LIGHT[phase];
  const snow = season === 'winter' ? 1 : 0;
  const portrait = typeof window !== 'undefined' && window.innerWidth < window.innerHeight;
  const k = portrait ? 1.25 : 1;
  const labelRefs = useRef<LabelRefs>(new Map());

  const placed = useMemo(
    () => layoutSettlement(houses.map((h) => ({ id: h.id, communityCode: h.communityCode, slotSeed: h.slotSeed }))),
    [houses],
  );
  const spots = useMemo(() => signpostSpots(signposts), [signposts]);

  const labels = useMemo<MapLabel[]>(() => {
    const out: MapLabel[] = [
      {
        id: 'fort',
        at: [0, 8, 0],
        interactive: true,
        content: (
          <button type="button" onClick={onOpenFort} className="flex max-w-[220px] items-center gap-1.5 rounded-2xl border border-line bg-panel px-2.5 py-1 text-left text-xs shadow-md">
            {newCount > 0 && (
              <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-on-accent" aria-label={`${newCount} new posts`}>
                {newCount > 99 ? '99+' : newCount}
              </span>
            )}
            <span className="min-w-0">
              <b className="block">Fort Calgary</b>
              {latest && <span className="block truncate text-muted">“{bubbleLine(latest.body, 30)}”</span>}
            </span>
          </button>
        ),
      },
      { id: 'notice', at: [NOTICE_BOARD[0], 3.3, NOTICE_BOARD[1]], content: <span className={pill}>Notice board</span> },
      { id: 'market', at: [MARKET_LOT[0], 3.4, MARKET_LOT[1]], content: <span className={`${pill} font-normal text-muted`}>Market · opens with the railway</span> },
      { id: 'bow', at: riverLabelSpot('Bow River'), content: <span className={waterText}>Bow River</span> },
      { id: 'elbow', at: riverLabelSpot('Elbow River'), content: <span className={waterText}>Elbow River</span> },
    ];
    const mine = houses.find((h) => h.mine);
    const minePlaced = mine && placed.find((p) => p.id === mine.id);
    if (minePlaced) {
      out.push({
        id: 'me',
        at: [minePlaced.x, terrainHeight(minePlaced.x, minePlaced.z) + houseTop(mine.level) + 0.6, minePlaced.z],
        content: <span className="whitespace-nowrap rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent shadow">You</span>,
      });
    }
    for (const s of spots) {
      out.push({
        id: `sign-${s.communityCode}-${s.placeName}`,
        at: [s.x, terrainHeight(s.x, s.z) + 1.5, s.z],
        content: <span className="whitespace-nowrap rounded bg-panel px-1.5 py-0.5 text-[11px] font-semibold text-ink shadow">{s.placeName}</span>,
      });
    }
    return out;
  }, [houses, placed, spots, latest, newCount, onOpenFort]);

  useEffect(() => {
    document.body.style.background = `linear-gradient(${l.sky[0]}, ${l.sky[1]})`;
    return () => {
      document.body.style.background = '';
    };
  }, [l]);

  return (
    <div className="fixed inset-0" aria-label="Map of the settlement around Fort Calgary">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: portrait ? 50 : 38, near: 0.5, far: 600, position: [CAMERA_OFFSET.x * k, CAMERA_OFFSET.y * k, 4 + CAMERA_OFFSET.z * k] }}
        gl={{ antialias: true, alpha: true }}
      >
        <fog attach="fog" args={[l.sky[1], 120, 340]} />
        <MapControls makeDefault target={[0, 0, 4]} enableRotate={false} enableDamping dampingFactor={0.08} screenSpacePanning={false} minDistance={12} maxDistance={130} />
        <CameraRig />
        <Lights phase={phase} />
        <Terrain season={season} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, WATER_Y, 0]} receiveShadow>
          <planeGeometry args={[TERRAIN_SIZE, TERRAIN_SIZE]} />
          <meshStandardMaterial color={WATER[season]} roughness={0.35} metalness={0.1} transparent opacity={0.9} />
        </mesh>
        <Trees season={season} />
        <group onClick={tapOnly(onOpenFort)}>
          <FortModel snow={snow} glow={l.glow} />
          <mesh position={[0, 2.5, 0]} visible={false}>
            <boxGeometry args={[10, 5, 10]} />
          </mesh>
        </group>
        <group position={[NOTICE_BOARD[0], terrainHeight(NOTICE_BOARD[0], NOTICE_BOARD[1]), NOTICE_BOARD[1]]} onClick={tapOnly(onOpenNotices)}>
          <NoticeBoardModel />
          <mesh position={[0, 1, 0]} visible={false}>
            <boxGeometry args={[2.4, 2.2, 1.6]} />
          </mesh>
        </group>
        <group position={[MARKET_LOT[0], terrainHeight(MARKET_LOT[0], MARKET_LOT[1]), MARKET_LOT[1]]}>
          <MarketLotModel half={MARKET_HALF} />
        </group>
        <Houses houses={houses} placed={placed} yards={yards} favourites={favourites} glow={l.glow} snow={snow} onOpen={onOpenHouse} />
        <group>
          {spots.map((s) => (
            <group key={`${s.communityCode}-${s.placeName}`} position={[s.x, terrainHeight(s.x, s.z), s.z]}>
              <SignpostModel />
            </group>
          ))}
        </group>
        <LabelProjector labels={labels} refs={labelRefs} />
      </Canvas>
      <LabelLayer labels={labels} refs={labelRefs} />
    </div>
  );
}
