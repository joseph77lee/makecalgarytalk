import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { MapControls, useProgress } from '@react-three/drei';
import * as THREE from 'three';
import { MapLoadingOverlay, mapLoadStage, type DayPart, type DayPhase } from '../common';
import { BuildingModel, ScaffoldModel } from './buildings';
import { Compass, CompassRig } from './compass';
import { LabelLayer, LabelProjector, type LabelRefs, type MapLabel } from './labels';
import { flagColour, HOUSE_COLOURS, houseSize, tapOnly } from './modelKit';
import { houseKey, houseVariant, houseWidth, modelSink } from './houseAssets';
import { buildingModelKey } from './buildingSpecs';
import { HouseInstances, type HouseInstance } from './houseInstances';
import { FortModelV2 } from './upgradedLandmarks';
import { Trees } from './trees';
import { crownRadius } from './treePick';
import { GroundDressing } from './groundDressing';
import { HIDDEN_REACH, PAINTER_FOOTPRINT, PLACE_SPOTS, treehouseWoods } from './hiddenPlaces';
import { HiddenPlaces } from './hiddenPlacesView';
import { houseDressing, treeDressing } from './dressing';
import {
  CommunityFlag,
  FavouriteStar,
  HouseExtras,
  SignpostModel,
  SmallHallModel,
  VillageHallModel,
  WreathModel,
  YardItemModel,
} from './models';
import { useMapData, type MapHouse, type Signpost, type Yard } from './mapStore';
import type { MapBuilding } from '../construction';
import { useFavourites } from '../social';
import { CORRIDOR_HALF, LINES, SegmentIndex } from './cityData';
import { layoutMap, villageLots, villagePlan, VILLAGE_SQUARE, type PlacedHouse, type RoadKey, type SmallHall, type StageInfo, type Village, type VillagePlan } from './layout';
import { Crossings, Plaza, RoadNetwork, VillageLand } from './roads';
import { useWaterMask } from './waterMask';
import { eraRoadKey, WATER_LAYER } from './roadAssets';
import type { WetTest } from './roadMesh';
import { buildTerrainGeometry, buildWaterGeometry } from './terrainMesh';
import waterMaskUrl from './terrain/water.png';
import { WaterClock, WeatherEffects } from './weatherFx';
import { lifeLink } from './lifeLink';
import { Life, type LifeBubble } from './lifeView';
import { ALLEY_DISTANCE } from './zoom';
import { Boardwalks, Railway, type SceneRef } from './railway';
import { CutsceneDirector } from './cutsceneView';
import { MarketPlace } from './marketPlace';
import type { MapStall } from './marketLayout';
import { railwayFootprints, railwaySpots } from './railwayLine';
import { NpcHomes } from './npcHomes';
import { fireLit } from './npcLife';
import { CABIN_HALF, CABIN_TOP, CABINS, COMMON_PLACES, COOP, SCHOOL, snowmen, STABLE } from './npcPlaces';
import { boatStarts, buildAnimalWorld, buildNpcWorld, buildObstacles, catSpot as catSpotFor, nearbyTrails, type LifeHouse } from './lifeWorld';
import { bankDistance } from './scene';
import type { HiddenPlace, Job } from '../discovery';
import { PLAZA } from './cityData';
import { addWaterWaves, ICE, OVERCAST, riverFrozen, WATER_UNIFORMS, WEATHER_LOOK, type MapWeather } from './weatherLook';
import {
  bubbleLine,
  CITY_HALF,
  COMMUNITY_PLACES,
  groundColours,
  LOT_HALF,
  MARKET_LOT,
  NOTICE_BOARD,
  SETTLEMENT_LOTS,
  onRailwayLot,
  RIVERS,
  terrainHeight,
  treeSpots,
  cityTreeSpots,
  WATER,
  type MapSeason,
} from './scene';

export interface MapViewProps {
  season: MapSeason;
  phase: DayPhase;
  /** The part of the NPCs' day (dawn to night); `phase` is only the light. */
  part: DayPart;
  onOpenFort: () => void;
  onOpenNotices: () => void;
  /** The marketplace (requirement §13): open or not, and the stalls of the busiest traders. */
  market?: { open: boolean; stalls: MapStall[] };
  onOpenMarket?: () => void;
  onOpenHouse: (houseId: string) => void;
  /** A small hall or a village hall: the board of its community. */
  onOpenHall: (codes: string[], name: string) => void;
  /** Real Calgary weather and snow cover (server, requirement.md v2.3 §15.2). */
  weather: MapWeather;
  /** The server's Calgary date (the cat hides somewhere new each day). */
  calgaryDay: string | null;
  /** The December festival (lights, snowmen, carollers). */
  festival: boolean;
  /** A resident tapped an NPC of this job (the journal records it). */
  onMeetNpc: (job: Job) => void;
  onFindCat: () => void;
  /** A hidden place was tapped (§16), and the ones this resident has not found yet (people hint at them). */
  onFindPlace: (place: HiddenPlace) => void;
  rumours: readonly HiddenPlace[];
  /** A sheet or dialog covers the map: stop drawing frames (saves the phone's battery) until it closes. */
  paused?: boolean;
  /** The city's era (houses, roads, crossings and the railway follow it). */
  era?: string;
  /** The next era's teaser shows (its landmarks as silhouettes). */
  eraTeaser?: boolean;
  /** Play the Railway Era's arrival cutscene (a new number plays it again), or null. */
  cutscene?: number | null;
  onCutsceneEnd?: () => void;
}

/** The part of drei's MapControls this file uses. */
type MapControlsImpl = { target: THREE.Vector3; enabled: boolean };

const NO_MARKET: { open: boolean; stalls: MapStall[] } = { open: false, stalls: [] };

/** Default camera offset from its target (oblique, no rotation); closer than the prototype so people can be tapped. */
const CAMERA_OFFSET = new THREE.Vector3(24, 34, 42);
/** The fixed tilt (angle from straight down) kept while rotating. */
const CAMERA_POLAR = (() => {
  // Development only: `?tilt=0.05` looks almost straight down (to check the whole map's layout).
  const tilt = import.meta.env.DEV && typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('tilt')) : 0;
  return tilt > 0 ? tilt : CAMERA_OFFSET.angleTo(new THREE.Vector3(0, 1, 0));
})();

const LIGHT: Record<DayPhase, { sun: number; sunColour: string; hemi: number; dir: [number, number, number]; glow: number; sky: [string, string] }> = {
  day: { sun: 2.7, sunColour: '#fff1dc', hemi: 1.15, dir: [0.45, 1, 0.55], glow: 0, sky: ['#6fb3e6', '#d8ecf7'] },
  sunset: { sun: 2, sunColour: '#ffac64', hemi: 0.8, dir: [-1, 0.3, 0.2], glow: 0.8, sky: ['#56679e', '#f4ad78'] },
  night: { sun: 0.75, sunColour: '#9fb4ff', hemi: 0.6, dir: [0.35, 0.9, -0.4], glow: 1.9, sky: ['#0a1530', '#24365a'] },
};

/** Settlement details (notice board, market, signposts, small halls) hide beyond this camera distance. */
const DETAIL_DISTANCE = 140;

const pill = 'whitespace-nowrap rounded-full border border-line bg-panel px-2.5 py-0.5 text-[12px] font-semibold text-ink shadow';
const waterText = 'whitespace-nowrap text-[13px] font-semibold italic text-white [text-shadow:0_1px_3px_rgba(0,30,60,.7)]';

/** Reports once the first WebGL frame renders (ref-guarded, zero extra work per frame). */
function FirstFrameReporter({ onReady }: { onReady: () => void }) {
  const fired = useRef(false);
  useFrame(() => {
    if (fired.current) return;
    fired.current = true;
    onReady();
  });
  return null;
}

/** Tracks initial 3D asset + first-frame loading once per session, then unmounts cleanly. */
function InitialMapLoader({ sceneReady }: { sceneReady: boolean }) {
  const { active, progress } = useProgress();
  const [settled, setSettled] = useState(false);
  const [unmounted, setUnmounted] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!sceneReady || settled) return;
    const t = window.setTimeout(() => setTimedOut(true), 4500);
    return () => window.clearTimeout(t);
  }, [sceneReady, settled]);

  const rawStage = mapLoadStage(true, sceneReady, progress, active && !timedOut);

  useEffect(() => {
    if (!rawStage.done || settled) return;
    const fade = window.setTimeout(() => setSettled(true), 120);
    return () => window.clearTimeout(fade);
  }, [rawStage.done, settled]);

  useEffect(() => {
    if (!settled) return;
    const done = window.setTimeout(() => setUnmounted(true), 340);
    return () => window.clearTimeout(done);
  }, [settled]);

  if (unmounted) return null;
  return <MapLoadingOverlay pct={rawStage.pct} label={rawStage.label} fading={settled} />;
}

/** The ground: one mesh over the whole map from Calgary's real elevation (terrainMesh.ts). */
function Terrain({ season, snow }: { season: MapSeason; snow: number }) {
  const built = useMemo(() => buildTerrainGeometry(), []);

  // Colours are painted on a fresh copy per season and snow cover (no mutation after render).
  const geometry = useMemo(() => {
    const g = built.geometry.clone();
    const colours = groundColours(season, snow);
    const attr = g.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let f = 0; f < built.kind.length; f++) {
      c.copy(colours[built.kind[f]]).multiplyScalar(built.jitter[f]);
      for (let k = 0; k < 3; k++) attr.setXYZ(f * 3 + k, c.r, c.g, c.b);
    }
    return g;
  }, [built, season, snow]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors flatShading roughness={1} />
    </mesh>
  );
}

/**
 * The water: one surface over the whole map (rivers and lakes), shown only where the water mask
 * (water.png, built offline from the unsimplified shapes) is wet, so rivers stay continuous.
 */
function Water({ season, wet, frozen }: { season: MapSeason; wet: WetTest | null; frozen: boolean }) {
  const geometry = useMemo(() => buildWaterGeometry(wet ?? undefined), [wet]);
  const material = useMemo(() => {
    const mask = new THREE.TextureLoader().load(waterMaskUrl);
    mask.colorSpace = THREE.NoColorSpace;
    // No mipmaps: far away at a low angle they average thin rivers below the alpha test.
    mask.generateMipmaps = false;
    mask.minFilter = THREE.LinearFilter;
    // Drawn in front of the ground layers (village land, roads: polygon offset up to 3), which pull
    // themselves toward the camera more the farther it is; without this, village land covered
    // Mahogany's lake when zoomed out. Water only shows where the mask is wet, so nothing else is hidden.
    const m = new THREE.MeshStandardMaterial({
      roughness: 0.35,
      metalness: 0.1,
      alphaMap: mask,
      alphaTest: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -WATER_LAYER,
      polygonOffsetUnits: -WATER_LAYER * 2,
    });
    // Moving ripples on the GPU (stopped under ice, WaterClock).
    m.onBeforeCompile = (shader) => addWaterWaves(shader, WATER_UNIFORMS);
    return m;
  }, []);
  useEffect(() => {
    material.setValues({ color: frozen ? ICE : WATER[season], roughness: frozen ? 0.7 : 0.35 });
  }, [material, season, frozen]);
  useEffect(
    () => () => {
      material.alphaMap?.dispose();
      material.dispose();
      geometry.dispose();
    },
    [material, geometry],
  );
  // Tapping the water sends out a ripple (§4a) — only where the drawn water really is.
  const onTap = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || !wet || !wet(e.point.x, e.point.z)) return;
    e.stopPropagation();
    lifeLink.waterTapped(e.point.x, e.point.y, e.point.z);
  };
  return <mesh geometry={geometry} material={material} receiveShadow onClick={onTap} />;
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
  villageCodes,
  era,
  glow,
  snow,
  onOpen,
}: {
  era: string;
  houses: MapHouse[];
  placed: PlacedHouse[];
  yards: Record<string, Yard>;
  favourites: Set<string>;
  /** Communities that moved out to a village (their houses fly no settlement flag). */
  villageCodes: Set<string>;
  glow: number;
  snow: number;
  onOpen: (id: string) => void;
}) {
  const byId = useMemo(() => new Map(houses.map((h) => [h.id, h])), [houses]);
  const instances = useMemo<HouseInstance[]>(
    () =>
      placed.flatMap((p) => {
        const h = byId.get(p.id);
        // A banned resident's house is gone after 30 days (its lot stays reserved).
        if (!h || h.fade >= 1) return [];
        return [{
          id: h.id,
          // Houses follow the city's era (the Railway Era's Lv3 is a frame cottage, §9).
          key: houseKey(era, h.level, h.id),
          x: p.x,
          y: terrainHeight(p.x, p.z) - 0.05,
          z: p.z,
          rotation: p.rotation,
          colour: h.level >= 3 && h.colour ? (HOUSE_COLOURS[h.colour] ?? null) : null,
          // Fading: shrinks and sinks under its vines.
          ...(h.fade > 0 ? { scale: 1 - 0.6 * h.fade, y: terrainHeight(p.x, p.z) - 0.05 - 0.4 * h.fade } : {}),
        }];
      }),
    [placed, byId, era],
  );
  return (
    <group>
      <HouseInstances items={instances} glow={glow} snow={snow} />
      {placed.map((p) => {
        const h = byId.get(p.id);
        if (!h || h.fade >= 1) return null;
        const yard = yards[h.id];
        const size = houseSize(h.level);
        // The wreath hangs above the door; the star floats over the roof ridge.
        const top = houseTop(h.level) + 0.5;
        return (
          <group key={p.id} position={[p.x, terrainHeight(p.x, p.z) - 0.05, p.z]} rotation={[0, p.rotation, 0]} onClick={tapOnly(() => {
            lifeLink.houseTapped(h.id);
            onOpen(h.id);
          })}>
            <HouseExtras level={h.level} dormant={h.dormant || h.fade > 0} lanterns={h.fade > 0 ? 0 : h.lanterns} glow={glow} />
            {yard?.items.map((y) => {
              const spot = YARD_SPOTS[y.slot];
              return spot ? (
                <group key={y.slot} position={[spot[0], 0, spot[1]]}>
                  <YardItemModel item={y.item} glow={glow} />
                </group>
              ) : null;
            })}
            {/* Flag stage: the community's flag on each house in the settlement (requirement.md v2.1 §10.1). */}
            {!villageCodes.has(h.communityCode) && (
              <group position={[size.w / 2 + 0.45, 0, size.d / 2 - 0.2]}>
                <CommunityFlag colour={flagColour(h.communityCode)} />
              </group>
            )}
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

function Halls({ halls, villages, glow, snow, onOpen }: { halls: SmallHall[]; villages: Village[]; glow: number; snow: number; onOpen: (codes: string[], name: string) => void }) {
  return (
    <group>
      {halls.map((h) => (
        <group
          key={h.code}
          position={[h.x, terrainHeight(h.x, h.z) - 0.05, h.z]}
          rotation={[0, h.rotation, 0]}
          onClick={tapOnly(() => onOpen([h.code], h.name))}
        >
          <SmallHallModel colour={flagColour(h.code)} glow={glow} snow={snow} />
          <mesh position={[0, 1.5, 0]} visible={false}>
            <boxGeometry args={[5, 3.4, 4]} />
          </mesh>
        </group>
      ))}
      {villages.map((v) => (
        <group key={v.id} position={[v.x, terrainHeight(v.x, v.z) - 0.05, v.z]} rotation={[0, Math.atan2(-v.x, -v.z), 0]} onClick={tapOnly(() => onOpen(v.codes, v.name))}>
          <VillageHallModel colour={flagColour(v.id)} glow={glow} snow={snow} />
          <mesh position={[0, 2.5, -1.5]} visible={false}>
            <boxGeometry args={[7, 6, 6]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

interface PlacedBuilding {
  building: MapBuilding;
  x: number;
  z: number;
  /** Faces the fort (settlement) or the village square. */
  rotation: number;
  /** Opens this polity's board. */
  open: () => void;
}

/** The fort ground's height at the fort (the old fort model was built on it). */
const FORT_GROUND = 1.15;
/** The notice board (Polyfork, showcase tab 2) in its group's space. */
const NOTICE_BOARD_ITEM: HouseInstance[] = [{ id: 'notice-board', key: 'prop.notice_board', x: 0, y: 0, z: 0, rotation: 0, colour: null }];

/** Where each community building stands: settlement lots around the fort, village lots around its square. */
/** Where each building stands: on its settlement lot facing the fort, or on its village lot facing the square. */
function buildingSpots(buildings: MapBuilding[], villages: Village[]): { building: MapBuilding; x: number; z: number; rotation: number; village: Village | null }[] {
  const out: { building: MapBuilding; x: number; z: number; rotation: number; village: Village | null }[] = [];
  for (const b of buildings) {
    if (b.polity === 'settlement') {
      const lot = SETTLEMENT_LOTS[b.lot];
      if (lot) out.push({ building: b, x: lot[0], z: lot[1], rotation: Math.atan2(-lot[0], -lot[1]), village: null });
      continue;
    }
    const id = b.polity.slice(2);
    const v = villages.find((x) => x.id === id);
    const lot = v && villageLots(v)[b.lot];
    if (v && lot) out.push({ building: b, x: lot[0], z: lot[1], rotation: Math.atan2(v.x - lot[0], v.z - lot[1]), village: v });
  }
  return out;
}

function placeBuildings(spots: ReturnType<typeof buildingSpots>, onOpenFort: () => void, onOpenHall: (codes: string[], name: string) => void): PlacedBuilding[] {
  return spots.map(({ building, x, z, rotation, village: v }) => ({ building, x, z, rotation, open: v ? () => onOpenHall(v.codes, v.name) : onOpenFort }));
}

function Buildings({ placed, glow, snow }: { placed: PlacedBuilding[]; glow: number; snow: number }) {
  // Finished buildings with a Polyfork model are drawn like houses (instanced, same snow and window glow).
  const modelOf = useMemo(() => new Map(placed.map((p) => [p.building.id, p.building.done ? buildingModelKey(p.building.key, p.building.id, houseVariant) : null])), [placed]);
  const items = useMemo<HouseInstance[]>(
    () =>
      placed.flatMap((p) => {
        const key = modelOf.get(p.building.id);
        return key ? [{ id: p.building.id, key, x: p.x, y: terrainHeight(p.x, p.z) - 0.05 - modelSink(key), z: p.z, rotation: p.rotation, colour: null }] : [];
      }),
    [placed, modelOf],
  );
  return (
    <group>
      <HouseInstances items={items} glow={glow} snow={snow} />
      {placed.map((p) => (
        <group key={p.building.id} position={[p.x, terrainHeight(p.x, p.z) - 0.05, p.z]} rotation={[0, p.rotation, 0]} onClick={tapOnly(p.open)}>
          {p.building.done ? (
            modelOf.get(p.building.id) ? null : <BuildingModel buildingKey={p.building.key} glow={glow} snow={snow} />
          ) : (
            <ScaffoldModel progress={p.building.earned / Math.max(1, p.building.goal)} />
          )}
          <mesh position={[0, 1.4, 0]} visible={false}>
            <boxGeometry args={[4, 2.8, 3.4]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** How far the camera may pan and zoom out: the settlement, or every village once there are some (city zoom). */
interface Extent {
  pan: number;
  maxDistance: number;
}
function extentFor(villages: Village[]): Extent {
  const far = villages.reduce((m, v) => Math.max(m, Math.abs(v.x), Math.abs(v.z)), 0);
  // Always reach the full Calgary terrain and the hidden places (§16), even before villages become independent.
  const pan = Math.min(CITY_HALF - 30, Math.max(HIDDEN_REACH, far > 0 ? far + 40 : 0));
  const maxDistance = Math.min(900, Math.max(720, far * 1.3));
  return { pan, maxDistance };
}

/** Fog follows the zoom: close up it hides the far edge, zoomed out to the city it pulls back. */
function FogRig({ colour, factor }: { colour: string; factor: number }) {
  useFrame((state) => {
    const t = (state.controls as unknown as MapControlsImpl | null)?.target;
    const fog = state.scene.fog as THREE.Fog | null;
    if (!t || !fog) return;
    const d = state.camera.position.distanceTo(t);
    fog.color.set(colour);
    // Fog days bring it close (factor < 1).
    fog.near = Math.max(120 * factor, d * 2.2 * factor);
    fog.far = Math.max(340 * factor, d * 6 * factor);
  });
  return null;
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

function Lights({ phase, sunFactor }: { phase: DayPhase; sunFactor: number }) {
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
      <hemisphereLight args={['#bfe0ff', phase === 'night' ? '#2a3040' : '#6d5a42', l.hemi * (0.7 + 0.3 * sunFactor)]} />
      <directionalLight
        ref={sun}
        color={l.sunColour}
        intensity={l.sun * sunFactor}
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
/** The ground's height averaged round a point, so the view does not bob over river banks. */
function groundAround(x: number, z: number): number {
  let sum = terrainHeight(x, z);
  for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) sum += terrainHeight(x + dx, z + dz);
  return Math.max(0, sum / 5);
}

function CameraRig({ pan }: { pan: number }) {
  const focus = useMapData((s) => s.focus);
  const goal = useRef<{ at: THREE.Vector3; distance?: number } | null>(null);
  useEffect(() => {
    if (focus) goal.current = { at: new THREE.Vector3(focus.x, 0, focus.z), distance: focus.distance };
  }, [focus]);
  useFrame((state, dt) => {
    const controls = state.controls as unknown as MapControlsImpl | null;
    if (!controls) return;
    const camera = state.camera;
    const t = controls.target;
    if (goal.current) {
      const k = Math.min(1, dt * 4);
      const step = new THREE.Vector3().subVectors(goal.current.at, t).setY(0).multiplyScalar(k);
      t.add(step);
      camera.position.add(step);
      let settled = step.lengthSq() < 0.0004;
      const want = goal.current.distance;
      if (want !== undefined) {
        // Zoom along the fixed viewing direction (no rotation).
        const offset = new THREE.Vector3().subVectors(camera.position, t);
        const d = offset.length();
        const next = d + (Math.min(d, want) - d) * k;
        camera.position.copy(t).addScaledVector(offset.normalize(), next);
        if (Math.abs(next - Math.min(d, want)) > 0.5) settled = false;
      }
      if (settled) goal.current = null;
    }
    // The view centre rides on the ground: up on the hills (Nose Hill is 14 units high) a centre at the
    // fort's height would be underground, and so would the camera when zoomed in. Off in the cutscene.
    if (controls.enabled) {
      const rise = (groundAround(t.x, t.z) - t.y) * Math.min(1, dt * 5);
      t.y += rise;
      camera.position.y += rise;
    }
    const cx = Math.max(-pan, Math.min(pan, t.x)) - t.x;
    const cz = Math.max(-pan, Math.min(pan, t.z)) - t.z;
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
/** The CPR line's corridor (trees there are cleared when the railway arrives). */
const RAIL_CLEAR = new SegmentIndex(6, 4);
for (const l of LINES) if (l.kind === 'rail') RAIL_CLEAR.add(l.points, CORRIDOR_HALF.rail);

export function MapView({ season, phase, part, weather, calgaryDay, festival, onMeetNpc, onFindCat, onFindPlace, rumours, onOpenFort, onOpenNotices, onOpenHouse, onOpenHall, paused = false, era = 'fort', eraTeaser = false, cutscene = null, onCutsceneEnd, market = NO_MARKET, onOpenMarket }: MapViewProps) {
  const railway = era !== 'fort';
  // The cutscene's clock, shared by the director and the railway (null when not playing).
  const sceneRef = useMemo<SceneRef>(() => ({ current: null }), []);
  useEffect(() => {
    // Development only: the cutscene clock, for screen checks.
    if (import.meta.env.DEV) (window as unknown as { __scene?: SceneRef }).__scene = sceneRef;
  }, [sceneRef]);
  const houses = useMapData((s) => s.houses);
  const stages = useMapData((s) => s.stages);
  const buildings = useMapData((s) => s.buildings);
  const signposts = useMapData((s) => s.signposts);
  const yards = useMapData((s) => s.yards);
  const favouriteKeys = useFavourites((s) => s.keys);
  const favourites = useMemo(() => new Set(favouriteKeys), [favouriteKeys]);
  const latest = useMapData((s) => s.latest);
  const newCount = useMapData((s) => s.newCount);
  const l = LIGHT[phase];
  // Snow cover from the server, in steps so the ground is repainted only when it really changes.
  const snow = Math.round(weather.snow * 20) / 20;
  const look = WEATHER_LOOK[weather.state];
  const frozen = riverFrozen(season, weather);
  const sky = useMemo<[string, string]>(
    () => [new THREE.Color(l.sky[0]).lerp(new THREE.Color(OVERCAST), look.sky * (phase === 'night' ? 0.3 : 1)).getStyle(), new THREE.Color(l.sky[1]).lerp(new THREE.Color(OVERCAST), look.sky).getStyle()],
    [l, look.sky, phase],
  );
  const portrait = typeof window !== 'undefined' && window.innerWidth < window.innerHeight;
  const k = portrait ? 1.25 : 1;
  const labelRefs = useRef<LabelRefs>(new Map());
  const waterMask = useWaterMask();

  const stageInfo = useMemo<StageInfo[]>(() => stages.map((s) => ({ code: s.code, name: s.name, stage: s.stage })), [stages]);
  const layout = useMemo(
    () => layoutMap(houses.map((h) => ({ id: h.id, communityCode: h.communityCode, slotSeed: h.slotSeed })), stageInfo),
    [houses, stageInfo],
  );
  const placed = layout.houses;
  // The same routes drawn in the city's era (the Railway Era grades the trails into streets).
  const eraRoads = useMemo(() => layout.roads.map((r) => ({ ...r, key: eraRoadKey(r.key, railway ? 'railway' : 'fort') as RoadKey })), [layout.roads, railway]);
  const villageCodes = useMemo(() => new Set(layout.villages.flatMap((v) => v.codes)), [layout.villages]);
  const extent = useMemo(() => extentFor(layout.villages), [layout.villages]);
  const plans = useMemo(() => layout.villages.map((v) => villagePlan(v.codes)).filter((p): p is VillagePlan => !!p), [layout.villages]);
  // Trees around the fort and across the city view, kept off roads, houses, squares and building lots.
  const trees = useMemo(() => {
    const clear = new SegmentIndex(6, 4);
    for (const r of layout.roads) clear.add(r.points, r.width / 2);
    const homes = [...Object.values(CABINS).map((c) => ({ at: c.at, room: CABIN_HALF + 0.4 })), ...[STABLE, COOP, ...(railway ? [SCHOOL] : [])].map((b) => ({ at: b.at, room: Math.max(b.hx, b.hz) + 0.4 }))];
    const lots = [...SETTLEMENT_LOTS, ...layout.villages.flatMap((v) => villageLots(v))];
    return [...treeSpots(), ...cityTreeSpots(), ...treehouseWoods()].filter((t) => {
      const crown = crownRadius(t);
      // Room for the house itself, its yard and the crown, so no tree hides the house beside it.
      const fromHouse = 3.2 + crown;
      return (
        // A conifer's skirt reaches the ground, so it stands back from the road; people walk under the others.
        clear.clearance(t.x, t.z) > (t.conifer ? crown : 0.5) &&
        !placed.some((p) => Math.abs(p.x - t.x) < fromHouse && Math.abs(p.z - t.z) < fromHouse) &&
        !layout.villages.some((v) => Math.hypot(v.x - t.x, v.z - t.z) < VILLAGE_SQUARE + 3) &&
        !Object.values(PLACE_SPOTS).some((p) => Math.hypot(p.x - t.x, p.z - t.z) < p.room + crown) &&
        !homes.some((h) => Math.hypot(h.at[0] - t.x, h.at[1] - t.z) < h.room + crown) &&
        !lots.some(([x, z]) => Math.abs(x - t.x) < LOT_HALF + crown && Math.abs(z - t.z) < LOT_HALF + crown) &&
        // The railway cleared its line and its lots.
        !(railway && (RAIL_CLEAR.clearance(t.x, t.z) < Math.max(1.4, crown) || onRailwayLot(t.x, t.z, Math.max(1.5, crown))))
      );
    });
  }, [placed, layout, railway]);
  // Ground dressing (showcase tab 1): rocks, grass and flowers at the foot of some trees, firewood or a barrel by houses.
  const dressing = useMemo(() => {
    const level = new Map(houses.map((h) => [h.id, h.level]));
    const dressed = placed.map((p) => ({ id: p.id, x: p.x, z: p.z, rotation: p.rotation, width: houseWidth(houseKey(era, level.get(p.id) ?? 1, p.id)) }));
    return [...treeDressing(trees), ...houseDressing(dressed)];
  }, [trees, placed, houses, era]);
  // The life layer (§4a): people, animals, travellers, boats, smoke and the cat.
  const lifeHouses = useMemo<LifeHouse[]>(() => {
    const byId = new Map(houses.map((h) => [h.id, h]));
    return placed.flatMap((p) => {
      const h = byId.get(p.id);
      return h && h.fade < 1 ? [{ id: p.id, x: p.x, z: p.z, rotation: p.rotation, communityCode: h.communityCode, dormant: h.dormant || h.fade > 0, top: houseTop(h.level) + 0.15, half: houseWidth(houseKey(era, h.level)) / 2 }] : [];
    });
  }, [houses, placed, era]);
  const bSpots = useMemo(() => buildingSpots(buildings, layout.villages), [buildings, layout.villages]);
  const placedBuildings = useMemo(() => placeBuildings(bSpots, onOpenFort, onOpenHall), [bSpots, onOpenFort, onOpenHall]);
  const spots = useMemo(() => signpostSpots(signposts), [signposts]);
  // What people and animals walk around (houses, buildings, halls, trees...).
  const obstacles = useMemo(
    () =>
      buildObstacles({
        houses: lifeHouses,
        buildings: bSpots,
        halls: layout.halls,
        villages: layout.villages,
        trees,
        signposts: spots.map((s) => [s.x, s.z] as [number, number]),
        extra: [...(railway ? railwayFootprints() : []), PAINTER_FOOTPRINT, ...(festival ? snowmen(PLAZA).map(([x, z]) => ({ x, z, hx: 0.22, hz: 0.22, rotation: 0 })) : [])],
      }),
    [lifeHouses, bSpots, layout, trees, spots, railway, festival],
  );
  const npcWorld = useMemo(() => buildNpcWorld(lifeHouses, layout.villages, PLAZA, obstacles, railway ? railwaySpots() : undefined), [lifeHouses, layout.villages, obstacles, railway]);
  const animalWorld = useMemo(() => buildAnimalWorld(PLAZA, obstacles), [obstacles]);
  const trails = useMemo(() => nearbyTrails(layout.roads), [layout.roads]);
  const starts = useMemo(() => boatStarts(), []);
  const fire = fireLit(part, weather.state);
  const asleep = part === 'night';
  // Smoke: residents' houses, the NPCs' cabins while they are up, and the cook's fire while it burns.
  const chimneys = useMemo(
    () => [
      ...lifeHouses.filter((h) => !h.dormant),
      ...(asleep ? [] : Object.entries(CABINS).map(([k, c]) => ({ id: `npc-${k}`, x: c.at[0], z: c.at[1], top: CABIN_TOP }))),
      ...(fire ? [{ id: 'npc-fire', x: COMMON_PLACES.fire[0], z: COMMON_PLACES.fire[1], top: 0.75 }] : []),
    ],
    [lifeHouses, asleep, fire],
  );
  const villageSet = useMemo(() => new Set(layout.villages.flatMap((v) => v.codes)), [layout.villages]);
  const catAt = useMemo(() => (calgaryDay ? catSpotFor(calgaryDay, lifeHouses.filter((h) => !villageSet.has(h.communityCode))) : null), [calgaryDay, lifeHouses, villageSet]);
  const setSpots = useMapData((s) => s.setSpots);
  useEffect(() => {
    const mine = houses.find((h) => h.mine);
    const spot = mine && placed.find((p) => p.id === mine.id);
    const halls: Record<string, [number, number]> = {};
    for (const h of layout.halls) halls[h.code] = [h.x, h.z];
    for (const v of layout.villages) for (const c of v.codes) halls[c] = [v.x, v.z];
    setSpots({ mine: spot ? [spot.x, spot.z] : null, halls });
  }, [houses, placed, layout, setSpots]);

  const [lifeBubble, setLifeBubble] = useState<LifeBubble | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const showLabels = useMapData((s) => s.showLabels);
  // A stable anchor the life layer moves every frame (the label layer reads it each frame too).
  const bubbleAt = useMemo<{ current: [number, number, number] }>(() => ({ current: [0, 0, 0] }), []);
  const labels = useMemo<MapLabel[]>(() => {
    const out: MapLabel[] = [];
    if (showLabels) {
      out.push(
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
                {latest?.body && <span className="block truncate text-muted">“{bubbleLine(latest.body, 30)}”</span>}
              </span>
            </button>
          ),
        },
        { id: 'notice', at: [NOTICE_BOARD[0], 3.3, NOTICE_BOARD[1]], maxDistance: DETAIL_DISTANCE, content: <span className={pill}>Notice board</span> },
        {
          id: 'market',
          at: [MARKET_LOT[0], 3.4, MARKET_LOT[1]],
          maxDistance: DETAIL_DISTANCE,
          content: market.open ? (
            <button type="button" onClick={onOpenMarket} className={pill}>
              Market
            </button>
          ) : (
            <span className={`${pill} font-normal text-muted`}>{railway ? 'Market · opening soon' : 'Market · opens with the railway'}</span>
          ),
        },
        { id: 'bow', at: riverLabelSpot('Bow River'), content: <span className={waterText}>Bow River</span> },
        { id: 'elbow', at: riverLabelSpot('Elbow River'), content: <span className={waterText}>Elbow River</span> },
      );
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
          maxDistance: DETAIL_DISTANCE,
          at: [s.x, terrainHeight(s.x, s.z) + 1.5, s.z],
          content: <span className="whitespace-nowrap rounded bg-panel px-1.5 py-0.5 text-[11px] font-semibold text-ink shadow">{s.placeName}</span>,
        });
      }
      for (const h of layout.halls) {
        out.push({
          id: `hall-${h.code}`,
          maxDistance: DETAIL_DISTANCE * 1.6,
          at: [h.x, terrainHeight(h.x, h.z) + 4.6, h.z],
          interactive: true,
          content: (
            <button type="button" onClick={() => onOpenHall([h.code], h.name)} className={pill}>
              {h.name} hall
            </button>
          ),
        });
      }
      for (const p of placedBuildings) {
        if (p.building.done) continue;
        out.push({
          id: `build-${p.building.id}`,
          at: [p.x, terrainHeight(p.x, p.z) + 3.4, p.z],
          maxDistance: DETAIL_DISTANCE,
          content: (
            <span className={`${pill} font-normal`}>
              Building: {p.building.name} · {Math.min(100, Math.round((p.building.earned / Math.max(1, p.building.goal)) * 100))}%
            </span>
          ),
        });
      }
      for (const v of layout.villages) {
        out.push({
          id: `village-${v.id}`,
          at: [v.x, terrainHeight(v.x, v.z) + 7.5, v.z],
          interactive: true,
          content: (
            <button type="button" onClick={() => onOpenHall(v.codes, v.name)} className={`${pill} flex items-center gap-1.5`}>
              <i className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: flagColour(v.id) }} aria-hidden="true" />
              {v.name}
            </button>
          ),
        });
      }
    }
    // A tapped NPC's (or animal's) speech bubble; the life layer moves its anchor every frame.
    if (lifeBubble) {
      out.push({
        id: `life-bubble-${lifeBubble.key}`,
        at: bubbleAt.current,
        keepInside: true,
        content: (
          <div className="mb-1 w-max max-w-[230px] rounded-2xl border border-line bg-panel px-2.5 py-1.5 text-[12.5px] leading-snug text-ink shadow-md">
            <span className="mr-1 font-bold text-accent">{lifeBubble.emote}</span>
            {lifeBubble.text}
          </div>
        ),
        maxDistance: ALLEY_DISTANCE,
      });
    }
    // Festival evenings: the carollers at the plaza.
    if (festival && phase !== 'day') {
      out.push({
        id: 'carols',
        at: [PLAZA[0], terrainHeight(PLAZA[0], PLAZA[1]) + 1.7, PLAZA[1]],
        content: <span className="whitespace-nowrap text-[15px] font-bold text-white [text-shadow:0_1px_3px_rgba(0,0,0,.6)]">♪ ♫ ♪</span>,
        maxDistance: ALLEY_DISTANCE,
      });
    }
    return out;
  }, [showLabels, houses, placed, spots, latest, newCount, onOpenFort, onOpenHall, layout, placedBuildings, lifeBubble, festival, phase, bubbleAt, railway, market.open, onOpenMarket]);

  useEffect(() => {
    document.body.style.background = `linear-gradient(${sky[0]}, ${sky[1]})`;
    return () => {
      document.body.style.background = '';
    };
  }, [sky]);

  return (
    <div className="fixed inset-0" aria-label="Map of the settlement around Fort Calgary">
      <Canvas
        shadows
        frameloop={paused ? 'never' : 'always'}
        dpr={[1, 2]}
        camera={{ fov: portrait ? 50 : 38, near: 0.5, far: 2600, position: [CAMERA_OFFSET.x * k, CAMERA_OFFSET.y * k, 4 + CAMERA_OFFSET.z * k] }}
        gl={{ antialias: true, alpha: true }}
        onCreated={() => {
          window.requestAnimationFrame(() => setSceneReady(true));
        }}
      >
        <FirstFrameReporter onReady={() => setSceneReady(true)} />
        <fog attach="fog" args={[sky[1], 120, 340]} />
        <FogRig colour={sky[1]} factor={look.fog} />
        <MapControls
          makeDefault
          target={[0, 0, 4]}
          // Free rotation around the view centre with the tilt fixed (requirement.md v2.2 §4.2):
          // two fingers on a phone, right-drag with a mouse.
          enableRotate
          minPolarAngle={CAMERA_POLAR}
          maxPolarAngle={CAMERA_POLAR}
          enableDamping
          dampingFactor={0.08}
          screenSpacePanning={false}
          minDistance={12}
          maxDistance={extent.maxDistance}
        />
        <CameraRig pan={extent.pan} />
        <CompassRig />
        <Lights phase={phase} sunFactor={look.sun} />
        <WaterClock frozen={frozen} />
        <WeatherEffects weather={weather} night={phase === 'night'} />
        <Terrain season={season} snow={snow} />
        <Water season={season} wet={waterMask} frozen={frozen} />
        <VillageLand plans={plans} season={season} snow={snow} />
        <RoadNetwork roads={eraRoads} season={season} snow={snow} />
        <Crossings roads={eraRoads} wet={waterMask ?? undefined} bridges={railway} snow={snow} />
        <Plaza season={season} snow={snow} era={railway ? 'railway' : 'fort'} />
        {railway && <Boardwalks roads={eraRoads} />}
        <Trees season={season} snow={snow} spots={trees} />
        <GroundDressing items={dressing} season={season} snow={snow} />
        <Life
          npcWorld={npcWorld}
          animalWorld={animalWorld}
          trails={trails}
          boatStarts={starts}
          bank={bankDistance}
          chimneys={chimneys}
          catSpot={catAt}
          phase={phase}
          part={part}
          day={calgaryDay ?? ''}
          season={season}
          weather={weather.state}
          frozen={frozen}
          festival={festival}
          onMeet={onMeetNpc}
          onFindCat={onFindCat}
          rumours={rumours}
          onBubble={setLifeBubble}
          bubbleAtRef={bubbleAt}
          logDrive={railway}
          era={railway ? 'railway' : 'fort'}
        />
        <NpcHomes era={railway ? 'railway' : 'fort'} glow={l.glow} snow={snow} part={part} weather={weather.state} />
        <HiddenPlaces season={season} snow={snow} glow={l.glow} frozen={frozen} onFind={onFindPlace} />
        <group onClick={tapOnly(onOpenFort)}>
          {/* The fort (showcase tab 2), built from y = 0: raised to the fort ground (the old model was built on it). */}
          <group position={[0, FORT_GROUND, 0]}>
            <FortModelV2 snow={snow} glow={l.glow} />
          </group>
          <mesh position={[0, 2.5, 0]} visible={false}>
            <boxGeometry args={[10, 5, 10]} />
          </mesh>
        </group>
        <group position={[NOTICE_BOARD[0], terrainHeight(NOTICE_BOARD[0], NOTICE_BOARD[1]), NOTICE_BOARD[1]]} onClick={tapOnly(onOpenNotices)}>
          <HouseInstances items={NOTICE_BOARD_ITEM} glow={l.glow} snow={snow} />
          <mesh position={[0, 1, 0]} visible={false}>
            <boxGeometry args={[2.4, 2.2, 1.6]} />
          </mesh>
        </group>
        <MarketPlace open={market.open} stalls={market.stalls} onOpen={onOpenMarket} />
        <Houses houses={houses} placed={placed} yards={yards} favourites={favourites} villageCodes={villageCodes} era={era} glow={l.glow} snow={snow} onOpen={onOpenHouse} />
        <Railway arrived={railway || cutscene !== null} teaser={!railway && eraTeaser} snow={snow} glow={l.glow} sceneRef={sceneRef} />
        {cutscene !== null && <CutsceneDirector key={cutscene} sceneRef={sceneRef} onEnd={() => onCutsceneEnd?.()} />}
        <Buildings placed={placedBuildings} glow={l.glow} snow={snow} />
        <Halls halls={layout.halls} villages={layout.villages} glow={l.glow} snow={snow} onOpen={onOpenHall} />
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
      <Compass />
      <InitialMapLoader sceneReady={sceneReady} />
    </div>
  );
}
