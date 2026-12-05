import { OrbitControls, OrthographicCamera, PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Box3, Vector3, type Group, type HemisphereLight, type OrthographicCamera as OrthoCam, type Ray } from 'three';
import type { ItemsProps } from '../assets/BoxAsset';
import { ASSET_REGISTRY, BuildingAsset } from '../assets/registry';
import { FIXED_ASSET_KEYS, buildIslandLayout, tileKey, type BuildingObject, type IslandLayout, type PlacedObject, type Tile } from '../layout';
import { MOOD_PALETTES, scenePalette, type MoodPalette } from '../mood';
import { stageMap, type IslandPlan } from '../plan/islandPlan';
import type { CommunityViewState, IslandEnvironment } from '../types';
import { useLiveWeather, WeatherChip, isSnowing, type LiveWeather } from '../../weather';
import { Precipitation } from './Precipitation';
import { precipitation, skyBackground, skyLook, STARS, STARS_TILE, windVector, futureLandOpacity, type SkyLook } from './sky';
import { setWind } from './wind';
import { MeterProbe, MeterReadout } from '../dev/RenderMeter';
import { METER_ON } from '../dev/meterFlag';
import { initialSnowMemo, nextSnowMemo, snowVisible } from './snowCover';
import { ambienceMix, musicFor, playSound, setAmbience, setMusic } from '../../sound';
import { seededRandom, villagerCount, villagersOutside } from './villagers';
import { BUBBLE_FIRST_MS, BUBBLE_REST_MS, BUBBLE_SHOW_MS, bubbleTurn } from './bubbleQueue';
import { FirstFrame } from './FirstFrame';
import { PetalConfetti } from './PetalConfetti';
import { RISE_S, placeKey, placeKeys, risingPlaces, sameKeys } from './risingPlaces';
import { BoxBatch } from './BoxBatch';
import { ISLAND_AZIMUTH, landExtent, northScreenAngle, viewFrame, zoomForFrame, type ViewFrame } from './camera';
import { cameraFocus, clampToBounds, followStrength, landBounds, lookRequest, requestViewReset, startManualView, viewReset, type ViewBounds } from './cameraFocus';
import { opaqueBox, setIslandCapturer } from './capture';
import { IslandContext, useSceneFx, type IslandCtx, pokeWalker, walkerSound } from './islandContext';
import { IslandLabels } from './Labels';
import { futureLandParts, terrainParts } from './terrainParts';
import { Trains } from './Trains';
import { IslandLife } from './IslandLife';
import { Crowd, walkerOnRay } from './crowd';
import { featuresFor } from '../plan/features';

const GROWTH_SECONDS = 1.4;
/** Water tiles from which gulls may fly over (lakes and the rivers: 59 of 223 islands). */
const BIG_WATER_TILES = 30;
/** A tapped house's bubble closes by itself after this. */
const HOUSE_INFO_MS = 5000;
const NO_HINTS: string[] = [];
const CHEER_MS = 2500;
/** Max pointer travel (px) for a press to count as a tap rather than a camera drag. */
const TAP_MAX_DRAG_PX = 8;
const CAMERA_HEIGHT = 40;
const CAMERA_FLAT = 40 * Math.SQRT2;
/** Camera distance from what it looks at (fog is measured from the camera). */
const CAMERA_DISTANCE = Math.hypot(CAMERA_HEIGHT, CAMERA_FLAT);
/** When it starts snowing while the island is open, the snow lies after this long (§10.4). */
const SNOW_SETTLE_MS = 45_000;
const NO_POSTS: { id: string; text: string }[] = [];

interface IslandViewProps {
  /** The community's stored island plan (real shape, lots). */
  plan: IslandPlan;
  state: CommunityViewState;
  /** Called when the player taps/clicks a tile of the current land (not when dragging). */
  onTileTap?: (tile: Tile) => void;
  /** Called when the player taps a building (built, under construction or locked), by key. */
  onBuildingTap?: (buildingKey: string) => void;
  /** Buildings that hold the newspaper; the first one shown gets a "📰 News" chip that opens it. */
  newsBuildingKeys?: string[];
  /** A tappable chip over one building ("✋ Check in" on the Welcome sign, v1.59). */
  callout?: { buildingKey: string; label: string; onTap: () => void } | null;
  /** Extra scene content (e.g. the avatar), rendered inside the island scene. */
  children?: ReactNode;
  /** Fixed sun and weather (previews); by default the island shows Calgary's live weather and sun. */
  environment?: IslandEnvironment;
  /** Today's local posts carried by walking mini villagers (§7.3), already filtered and credited. */
  postBubbles?: { id: string; text: string }[];
  /** Tapping a post bubble (opens Community News). */
  onPostTap?: (postId: string) => void;
  /** Hint bubbles (v1.55 §7.3): one plain sentence about the player's next step, now and then. */
  hints?: string[];
  /** Rinks frozen (`iceSeason` of the server's Calgary day, v1.55 §7.6c); unset shows the winter look. */
  ice?: boolean;
  /** Spring or fall migration (`migrationSeason` of the server's Calgary day): geese may fly over (v1.58 §7.3). */
  migration?: boolean;
}

function liveEnvironment(live: LiveWeather): IslandEnvironment {
  const w = live.weather;
  return { sun: live.sun, weather: w.state, wind: w.wind, windFromDeg: w.windFromDeg, snowCover: w.snowCover };
}

/**
 * Snow cover as shown: it appears at once when the island opens, but when it starts snowing while
 * the island is open, the ground turns white only after a while of falling snow.
 */
function useShownSnow(cover: boolean, snowing: boolean): boolean {
  // the first answer after opening counts as "already there"
  const [justOpened, setJustOpened] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setJustOpened(false), 10_000);
    return () => clearTimeout(t);
  }, []);
  const [memo, setMemo] = useState(() => initialSnowMemo(cover));
  const next = nextSnowMemo(memo, cover, snowing, justOpened);
  if (next !== memo) setMemo(next); // remembered from the previous render (React's recommended pattern)
  const [settledEpisode, setSettledEpisode] = useState(0);
  const waiting = next.late && settledEpisode !== next.episode;
  useEffect(() => {
    if (!waiting) return;
    const episode = next.episode;
    const t = setTimeout(() => setSettledEpisode(episode), SNOW_SETTLE_MS);
    return () => clearTimeout(t);
  }, [waiting, next.episode]);
  return snowVisible(next, settledEpisode);
}

/** The 3D voxel island for one community, rendered purely from its plan and `state`. */
export function IslandView({ plan, state, onTileTap, onBuildingTap, newsBuildingKeys = [], callout = null, children, environment, postBubbles = NO_POSTS, onPostTap, hints = NO_HINTS, ice, migration = false }: IslandViewProps) {
  // Mini villagers: a random number for this visit, by island size (§7.3); one at least when
  // there is something real to replay.
  const [villagerSeed] = useState(() => Math.random());
  // one villager per real story: today's action replay, today's posts
  const storyVillagers = ((state.replay?.length ?? 0) > 0 ? 1 : 0) + (postBubbles.length > 0 ? 1 : 0) + (hints.length > 0 ? 1 : 0);
  const layout = useMemo(
    () => buildIslandLayout(plan, state, undefined, (w) => villagerCount(w, seededRandom(villagerSeed), storyVillagers)),
    [plan, state, villagerSeed, storyVillagers],
  );
  const live = useLiveWeather();
  const env = environment ?? liveEnvironment(live);
  const snow = useShownSnow(env.snowCover, isSnowing(env.weather));
  const palette = scenePalette(snow);
  const { azimuthDeg, elevationDeg } = env.sun;
  const look = useMemo(
    () => skyLook({ sun: { azimuthDeg, elevationDeg }, weather: env.weather, wind: env.wind, windFromDeg: env.windFromDeg, snowCover: snow }),
    [azimuthDeg, elevationDeg, env.weather, env.wind, env.windFromDeg, snow],
  );
  const flash = useMemo(() => createAngleChannel(), []);
  const north = useMemo(() => createAngleChannel(), []);
  // Low-end phones (§20.3a): if the frame rate stays low, drop to 1x pixel ratio and no shadows.
  // One way only (no flip-flopping between qualities while playing).
  const [lowQuality, setLowQuality] = useState(false);

  return (
    <div className="absolute inset-0" style={{ background: skyBackground(look) }}>
      {look.starsOpacity > 0 && <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: STARS, backgroundSize: STARS_TILE, opacity: look.starsOpacity, maskImage: 'linear-gradient(to bottom, #000 0%, #000 45%, transparent 85%)' }} />}
      <Canvas flat shadows={!lowQuality} dpr={lowQuality ? 1 : [1, 2]} gl={{ antialias: true, alpha: true }}>
        <PerformanceMonitor flipflops={2} onDecline={() => setLowQuality(true)} onFallback={() => setLowQuality(true)} />
        <FirstFrame />
        {/* A new community (plan) starts a fresh scene: camera angle, growth state. */}
        <IslandScene
          key={plan.code}
          plan={plan}
          layout={layout}
          palette={palette}
          snow={snow}
          ice={ice}
          migration={migration}
          look={look}
          env={env}
          lowQuality={lowQuality}
          flash={flash}
          state={state}
          postBubbles={postBubbles}
          onPostTap={onPostTap}
          hints={hints}
          onTileTap={onTileTap}
          onBuildingTap={onBuildingTap}
          newsBuildingKeys={newsBuildingKeys}
          callout={callout}
        >
          {children}
        </IslandScene>
        <CompassTracker channel={north} />
        {METER_ON && <MeterProbe />}
      </Canvas>
      <FlashOverlay channel={flash} />
      <NorthArrow channel={north} />
      {METER_ON && <MeterReadout lowQuality={lowQuality} />}
      {!environment && <WeatherChip weather={live.weather} night={look.nightness > 0.5} className="absolute bottom-[13.25rem] left-3 z-20" />}
    </div>
  );
}

function IslandScene({
  plan,
  layout,
  palette,
  snow,
  ice,
  migration,
  look,
  env,
  lowQuality,
  flash,
  state,
  postBubbles,
  onPostTap,
  hints,
  onTileTap,
  onBuildingTap,
  newsBuildingKeys,
  callout,
  children,
}: {
  plan: IslandPlan;
  layout: IslandLayout;
  palette: MoodPalette;
  snow: boolean;
  ice?: boolean;
  migration: boolean;
  look: SkyLook;
  env: IslandEnvironment;
  lowQuality: boolean;
  flash: AngleChannel;
  postBubbles: { id: string; text: string }[];
  onPostTap?: (postId: string) => void;
  hints: string[];
  state: CommunityViewState;
  onTileTap?: (tile: Tile) => void;
  onBuildingTap?: (buildingKey: string) => void;
  newsBuildingKeys: string[];
  callout: IslandViewProps['callout'];
  children?: ReactNode;
}) {
  // Land stage whose tiles are fully shown. When the land grows, the new tiles rise first.
  const [settled, setSettled] = useState<number>(layout.landStage);
  if (layout.landStage < settled) setSettled(layout.landStage); // shrinking only happens in dev tools
  const growing = layout.landStage > settled;
  const stages = useMemo(() => stageMap(plan), [plan]);
  const stageOf = (t: Tile) => stages.get(tileKey(t)) ?? 99;

  // new land rises with a sparkle (§10.5)
  useEffect(() => {
    if (growing) playSound('land-rise');
  }, [growing]);

  // Action replay: today's real actions, one at a time, over the villagers (§7.3).
  const replay = state.replay ?? [];
  // fewer villagers outside at night and in rain or snow (§7.3)
  const villagersTotal = layout.objects.filter((o) => o.assetKey === 'mini-villager').length;
  const outside = villagersOutside(villagersTotal, { weather: env.weather, nightness: look.nightness }, (replay.length > 0 ? 1 : 0) + (postBubbles.length > 0 ? 1 : 0) + (hints.length > 0 ? 1 : 0));
  const villagerCount = outside;
  // One bubble at a time on the whole island (v1.58 §7.3): posts, today's helps, hints and what
  // villagers or houses say take turns, each up for a few seconds with a quiet gap before the next.
  const [bubbleTurnNo, setBubbleTurnNo] = useState(0);
  const [bubbleUp, setBubbleUp] = useState(false);
  const says = state.speechBubbles;
  const hasBubbles = (replay.length + postBubbles.length + hints.length > 0 && villagerCount > 0) || says.length > 0;
  useEffect(() => {
    if (!hasBubbles) return;
    let t = setTimeout(function show() {
      setBubbleUp(true);
      t = setTimeout(() => {
        setBubbleUp(false);
        t = setTimeout(() => {
          setBubbleTurnNo((n) => n + 1);
          show();
        }, BUBBLE_REST_MS);
      }, BUBBLE_SHOW_MS);
    }, BUBBLE_FIRST_MS);
    return () => clearTimeout(t);
  }, [hasBubbles]);
  const bubble = bubbleUp ? bubbleTurn(bubbleTurnNo, { posts: villagerCount > 0 ? postBubbles.length : 0, replays: villagerCount > 0 ? replay.length : 0, hints: villagerCount > 0 ? hints.length : 0, says: says.length }) : null;
  // a villager's or a house's own line, when it is its turn
  const say = bubble?.kind === 'say' ? (says[bubble.index] ?? null) : null;
  // the villager who says it changes every turn
  const bubbleVillager = villagerCount > 0 ? (bubbleTurnNo * 3) % villagerCount : -1;
  const bubbleText =
    !bubble ? null
    : bubble.kind === 'post' ? (postBubbles[bubble.index]?.text ?? null)
    : bubble.kind === 'replay' ? (replay[bubble.index] ? `${replay[bubble.index].nickname} helped the ${replay[bubble.index].title}` : null)
    : bubble.kind === 'hint' ? (hints[bubble.index] ?? null)
    : null; // 'say' lines stand at their own villager or house
  const bubblePostId = bubble?.kind === 'post' ? (postBubbles[bubble.index]?.id ?? null) : null;

  // Tapping a house shows whose it is (§7.2).
  const [selectedHouse, setSelectedHouse] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedHouse) return;
    const t = setTimeout(() => setSelectedHouse(null), HOUSE_INFO_MS);
    return () => clearTimeout(t);
  }, [selectedHouse]);

  // Villagers rest at night and keep an ordinary pace in bad weather (time and weather, not
  // Vitality, requirement.md v1.41 §7.3).
  const wet = env.weather === 'rain' || env.weather === 'snow' || env.weather === 'mix' || env.weather === 'thunderstorm';
  const villagerMood = look.nightness > 0.5 ? 'sleepy' : wet ? 'normal' : 'lively';

  // a soft pop the first time each of today's posts appears on a villager (§10.5)
  const poppedPosts = useRef(new Set<string>());
  useEffect(() => {
    if (!bubblePostId || poppedPosts.current.has(bubblePostId)) return;
    poppedPosts.current.add(bubblePostId);
    playSound('bubble-pop');
  }, [bubblePostId]);

  // one crowd per island view: walkers claim tiles in it every frame
  const [crowd] = useState(() => new Crowd());
  const ctx: IslandCtx = useMemo(() => {
    const villagerBubbles = new Map<number, string>();
    if (say?.anchor.kind === 'villager') villagerBubbles.set(say.anchor.index, say.text);
    const villagerBubbleTaps = new Map<number, () => void>();
    if (bubbleText && bubbleVillager >= 0 && !villagerBubbles.has(bubbleVillager)) {
      villagerBubbles.set(bubbleVillager, bubbleText);
      if (bubblePostId && onPostTap) villagerBubbleTaps.set(bubbleVillager, () => onPostTap(bubblePostId));
    }
    const walkable = layout.walkable.filter((t) => (stages.get(tileKey(t)) ?? 99) <= settled);
    return {
      palette,
      snow,
      ice,
      lightsOn: look.lightsOn,
      mood: villagerMood,
      villagerSpeed: MOOD_PALETTES[villagerMood].villagerSpeed,
      walkable,
      walkableKeys: new Set(walkable.map(tileKey)),
      landStage: settled,
      villagerBubbles,
      villagerBubbleTaps,
      crowd,
    };
  }, [palette, snow, ice, look.lightsOn, villagerMood, layout, say, settled, stages, crowd, bubbleText, bubbleVillager, bubblePostId, onPostTap]);

  const houseBubbles = useMemo(() => {
    const m = new Map<string, string>();
    if (say?.anchor.kind === 'house') m.set(say.anchor.id, say.text);
    return m;
  }, [say]);

  const shown = useMemo(
    () => layout.objects.filter((o) => o.stage <= settled && (o.assetKey !== 'mini-villager' || o.index < outside)),
    [layout, settled, outside],
  );
  // Places that appear while the island is open rise from the ground one after another (v1.60
  // §7.6d: the neighbours' places after the Welcome sign tutorial); not on the first draw or when
  // another community opens.
  const shownKeys = useMemo(() => placeKeys(shown), [shown]);
  const [seenPlaces, setSeenPlaces] = useState(() => ({ code: plan.code, keys: shownKeys, n: 0 }));
  const [rising, setRising] = useState<{ n: number; delays: Map<string, number> } | null>(null);
  if (seenPlaces.code !== plan.code) {
    setSeenPlaces({ code: plan.code, keys: shownKeys, n: seenPlaces.n });
    setRising(null);
  } else if (!sameKeys(seenPlaces.keys, shownKeys)) {
    const sign = shown.find((o) => placeKey(o) === 'welcome-sign') ?? { x: 0, z: 0 };
    const fresh = risingPlaces(seenPlaces.keys, shown, sign);
    const n = seenPlaces.n + 1;
    setSeenPlaces({ code: plan.code, keys: shownKeys, n });
    if (fresh.size > 0) setRising({ n, delays: fresh });
  }
  const steady = useMemo(() => (rising ? shown.filter((o) => !rising.delays.has(o.id)) : shown), [shown, rising]);
  const risers = useMemo(() => (rising ? shown.filter((o) => rising.delays.has(o.id)) : []), [shown, rising]);
  // labels wait until their place has risen
  const [risen, setRisen] = useState<{ n: number; ids: Set<string> }>({ n: 0, ids: new Set() });
  const labelled = useMemo(
    () => (rising ? shown.filter((o) => !rising.delays.has(o.id) || (risen.n === rising.n && risen.ids.has(o.id))) : shown),
    [shown, rising, risen],
  );
  useEffect(() => {
    if (rising) playSound('land-rise');
  }, [rising]);
  const placeRisen = (n: number, id: string) => setRisen((prev) => ({ n, ids: new Set(prev.n === n ? prev.ids : []).add(id) }));
  // all up: draw them with the rest again
  if (rising && risen.n === rising.n && [...rising.delays.keys()].every((k) => risen.ids.has(k))) setRising(null);
  // Houses are tapped on their body, not on the ground behind them: test the tap ray against
  // each house's box and take the nearest hit.
  // Buildings (by footprint) can be tapped the same way.
  const houseBoxes = useMemo(
    () =>
      shown.flatMap((o): { kind: 'house' | 'building'; id: string; box: Box3 }[] => {
        if (o.assetKey === 'house' && o.nickname)
          return [{ kind: 'house', id: o.houseId, box: new Box3(new Vector3(o.x - 0.45, 0, o.z - 0.45), new Vector3(o.x + 0.45, o.height, o.z + 0.45)) }];
        if (onBuildingTap && 'buildingKey' in o && 'w' in o)
          return [{ kind: 'building', id: o.buildingKey, box: new Box3(new Vector3(o.x - o.w / 2, 0, o.z - o.d / 2), new Vector3(o.x + o.w / 2, 1.6, o.z + o.d / 2)) }];
        return [];
      }),
    [shown, onBuildingTap],
  );
  const tap = (tile: Tile, ray: Ray, onLand: boolean) => {
    // A villager or an animal under the tap hops and makes its sound (§10.5).
    const who = walkerOnRay(ray.origin, ray.direction, crowd.entries(), (id) => walkerSound(id) !== null);
    if (who) {
      pokeWalker(who);
      playSound(walkerSound(who)!);
      return;
    }
    let target: (typeof houseBoxes)[number] | null = null;
    let best = Infinity;
    const hit = new Vector3();
    for (const h of houseBoxes) {
      if (ray.intersectBox(h.box, hit)) {
        const d = hit.distanceTo(ray.origin);
        if (d < best) {
          best = d;
          target = h;
        }
      }
    }
    const house = target?.kind === 'house' ? target.id : null;
    setSelectedHouse(house && house !== selectedHouse ? house : null);
    if (house && house !== selectedHouse) playSound('house-knock');
    if (target?.kind === 'building') onBuildingTap?.(target.id);
    else if (!house && onLand) onTileTap?.(tile);
  };
  const settledTerrain = useMemo(() => {
    const tiles = layout.tiles.filter((t) => t.stage <= settled);
    return terrainParts(tiles, new Set(tiles.map(tileKey)), palette);
  }, [layout, settled, palette]);
  const risingTerrain = useMemo(() => {
    const tiles = layout.tiles.filter((t) => t.stage > settled);
    return terrainParts(tiles, null, palette);
  }, [layout, settled, palette]);
  const future = useMemo(() => futureLandParts(layout.futureTiles), [layout.futureTiles]);
  const outlineRadius = useMemo(() => Math.max(4, ...plan.tiles.map((t) => Math.hypot(t.x + 0.5, t.z + 0.5))), [plan]);
  // Same angle for every community and screen, so the island matches the World Map's orientation.
  const az = ISLAND_AZIMUTH;
  const landFrame = useMemo(() => viewFrame(layout.tiles, az), [layout.tiles, az]);
  const wholeFrame = useMemo(() => viewFrame(plan.tiles, az), [plan, az]);
  const extent = useMemo(() => landExtent(layout.tiles, az), [layout.tiles, az]);
  const bounds = useMemo(() => landBounds(layout.tiles), [layout.tiles]);
  const findPlace = useCallback(
    (key: string): [number, number] | null => {
      const o = layout.objects.find((x) => ('buildingKey' in x && x.buildingKey === key) || x.id === `lot:${key}`);
      return o ? [o.x, o.z] : null;
    },
    [layout],
  );

  const wind = useMemo(() => windVector({ wind: env.wind, windFromDeg: env.windFromDeg }), [env.wind, env.windFromDeg]);
  const precip = precipitation(env.weather, lowQuality);
  // Fog from the front edge of the land: thick fog hides the back of the island a little.
  const R = layout.landRadius + 2;
  const fogNear = CAMERA_DISTANCE - R + R * (1.4 - 1.9 * look.fog);
  const fogFar = CAMERA_DISTANCE + R + R * (7 - 5.5 * look.fog);

  const finishGrowth = () => {
    playSound('crowd-cheer');
    setSettled(layout.landStage);
    useSceneFx.setState({ celebrateUntil: performance.now() + CHEER_MS });
  };

  return (
    <IslandContext.Provider value={ctx}>
      <OrthographicCamera
        makeDefault
        position={[landFrame.cx + CAMERA_FLAT * Math.sin(az), CAMERA_HEIGHT, landFrame.cz + CAMERA_FLAT * Math.cos(az)]}
        near={0.1}
        far={300}
      />
      <CameraRig frame={landFrame} whole={wholeFrame} azimuth={az} bounds={bounds} findPlace={findPlace} />
      <CaptureRegistrar />
      <Lights look={look} radius={layout.landRadius} storm={env.weather === 'thunderstorm' && !lowQuality} flash={flash} />
      {look.fog > 0 && <fog attach="fog" args={[look.bg[2], fogNear, fogFar]} />}
      <WindDriver wind={wind} />
      <IslandSound env={env} look={look} layout={layout} hasWater={plan.water.length > 0} />
      {precip && <Precipitation kind={precip.kind} count={precip.count} radius={layout.landRadius + 5} wind={wind} />}

      <BoxBatch parts={future} castShadow={false} receiveShadow={false} mistOpacity={futureLandOpacity(look)} />
      <BoxBatch parts={settledTerrain} castShadow={false} />
      {growing && (
        <RisingGroup key={layout.landStage} onDone={finishGrowth}>
          <BoxBatch parts={risingTerrain} castShadow={false} />
        </RisingGroup>
      )}

      {(onTileTap || houseBoxes.length > 0) && <TapPlane radius={outlineRadius} isLand={(t) => stageOf(t) <= settled} onTileTap={tap} />}
      <ObjectsLayer objects={steady} />
      {rising &&
        risers.map((o) => (
          <RisingPlace key={`${rising.n}:${o.id}`} delay={rising.delays.get(o.id) ?? 0} onDone={() => placeRisen(rising.n, o.id)}>
            <ObjectsLayer objects={[o]} />
          </RisingPlace>
        ))}
      <Trains routes={layout.railRoutes} landStage={settled} />
      <IslandLife
        code={plan.code}
        features={featuresFor(plan.code).map((f) => f.key)}
        hasWater={plan.water.length > 0}
        sky={{ bigWater: plan.water.length >= BIG_WATER_TILES, migration }}
        landTiles={layout.walkable.length}
        radius={layout.landRadius}
        extent={extent}
        azimuth={az}
        cloudSpeed={env.wind === 'windy' ? 3 : env.wind === 'breezy' ? 1.8 : 1}
        cloudGrey={look.cloudiness}
        quiet={look.nightness > 0.5 || look.cloudiness >= 0.75}
        night={look.nightness > 0.5}
      />
      <PetalConfetti radius={layout.landRadius} lowQuality={lowQuality} />
      <IslandLabels
        objects={labelled}
        houseBubbles={houseBubbles}
        communityName={state.communityName}
        selectedHouseId={selectedHouse}
        newsBuildingKeys={newsBuildingKeys}
        onNewsTap={onBuildingTap && newsBuildingKeys.length > 0 ? () => onBuildingTap(newsBuildingKeys[0]) : undefined}
        callout={callout}
      />
      {children}
    </IslandContext.Provider>
  );
}

function ObjectsLayer({ objects }: { objects: PlacedObject[] }) {
  const groups = useMemo(() => {
    const m = new Map<string, PlacedObject[]>();
    for (const o of objects) {
      const k = o.assetKey.startsWith('building.') ? 'building' : o.assetKey;
      m.set(k, [...(m.get(k) ?? []), o]);
    }
    return m;
  }, [objects]);
  const buildings = groups.get('building') as BuildingObject[] | undefined;
  return (
    <>
      {FIXED_ASSET_KEYS.map((key) => {
        const items = groups.get(key);
        if (!items) return null;
        const Asset = ASSET_REGISTRY[key] as ComponentType<ItemsProps<PlacedObject>>;
        return <Asset key={key} items={items} />;
      })}
      {buildings && <BuildingAsset items={buildings} />}
    </>
  );
}

/** Invisible ground plane that turns taps on the current land into tile coordinates. */
function TapPlane({ radius, isLand, onTileTap }: { radius: number; isLand: (t: Tile) => boolean; onTileTap: (tile: Tile, ray: Ray, onLand: boolean) => void }) {
  const size = radius * 2 + 4;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.001, 0]}
      onClick={(e) => {
        if (e.delta > TAP_MAX_DRAG_PX) return; // it was a camera drag
        e.stopPropagation();
        const tile = { x: Math.floor(e.point.x), z: Math.floor(e.point.z) };
        onTileTap(tile, e.ray, isLand(tile));
      }}
    >
      <planeGeometry args={[size, size]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
    </mesh>
  );
}

/**
 * A place rising from the ground (requirement.md v1.60 §7.6d): hidden until its turn, then up
 * from below the land with a soft overshoot. The land's own blocks hide it while it is below.
 */
function RisingPlace({ delay, onDone, children }: { delay: number; onDone: () => void; children: React.ReactNode }) {
  const ref = useRef<Group>(null);
  const t = useRef(0);
  const done = useRef(false);
  const latestDone = useRef(onDone);
  useEffect(() => {
    latestDone.current = onDone;
  });
  useFrame((_, dt) => {
    const g = ref.current;
    if (done.current || !g) return;
    t.current += Math.min(dt, 0.1);
    const k = Math.min(1, Math.max(0, (t.current - delay) / RISE_S));
    g.visible = k > 0;
    const c1 = 1.7;
    const ease = k === 0 ? 0 : 1 + (c1 + 1) * (k - 1) ** 3 + c1 * (k - 1) ** 2; // easeOutBack
    g.position.y = -RISE_DEPTH * (1 - ease);
    if (k >= 1) {
      done.current = true;
      latestDone.current();
    }
  });
  return (
    <group ref={ref} position={[0, -RISE_DEPTH, 0]} visible={false}>
      {children}
    </group>
  );
}

/** How far below the land a rising place starts. */
const RISE_DEPTH = 3;

/** New land rises from below with a soft overshoot (requirement.md §7.8, §19.3). */
function RisingGroup({ onDone, children }: { onDone: () => void; children: React.ReactNode }) {
  const ref = useRef<Group>(null);
  const t = useRef(0);
  const done = useRef(false);
  useFrame((_, dt) => {
    if (done.current || !ref.current) return;
    t.current = Math.min(1, t.current + dt / GROWTH_SECONDS);
    const k = t.current;
    const c1 = 1.4;
    const ease = 1 + (c1 + 1) * (k - 1) ** 3 + c1 * (k - 1) ** 2; // easeOutBack
    ref.current.position.y = -6 * (1 - ease);
    if (k >= 1) {
      done.current = true;
      onDone();
    }
  });
  return (
    <group ref={ref} position={[0, -6, 0]}>
      {children}
    </group>
  );
}

/** The part of drei's OrbitControls the follow logic needs (avoids importing three-stdlib directly). */
interface OrbitLike {
  target: Vector3;
  update: () => void;
}

const desired = new Vector3();
const step = new Vector3();
const offset = new Vector3();
const homeOffset = new Vector3();
/** Seconds the compass reset takes to turn the view back. */
const RESET_TIME = 0.6;

/**
 * Fits the current land on screen (zoom out to see the whole outline), aims at its centre,
 * eases the zoom when the land or viewport changes, and gently follows the focus (avatar).
 * Free camera (requirement v1.48 §10.1): players turn all the way round, zoom in close and pan
 * (two fingers, or right-drag) within the risen land; a pan pauses following until the avatar
 * moves; the compass brings the start view back.
 */
function CameraRig({
  frame,
  whole,
  azimuth,
  bounds,
  findPlace,
}: {
  frame: ViewFrame;
  whole: ViewFrame;
  azimuth: number;
  bounds: ViewBounds;
  /** World centre of a place's lot by key (for "See it on the island"), or null. */
  findPlace: (key: string) => [number, number] | null;
}) {
  const get = useThree((s) => s.get);
  const viewport = useThree((s) => s.size);
  const fit = zoomForFrame(frame, viewport.width, viewport.height);
  const wholeZoom = zoomForFrame(whole, viewport.width, viewport.height);
  const target = useRef(fit);
  const first = useRef(true);
  const gestureStart = useRef(new Vector3());
  const resetLeft = useRef(0);
  /** Where "See it on the island" is gliding to (null when not gliding). */
  const glide = useRef<[number, number] | null>(null);
  const base = useMemo<[number, number, number]>(() => [frame.cx, -0.6, frame.cz], [frame.cx, frame.cz]);

  useEffect(() => {
    target.current = fit;
    if (first.current) {
      first.current = false;
      const camera = get().camera as OrthoCam;
      camera.zoom = fit;
      camera.updateProjectionMatrix();
    }
  }, [fit, get]);

  useFrame(({ camera: cam, controls }, dt) => {
    const camera = cam as OrthoCam;
    const orbit = controls as unknown as OrbitLike | null;
    if (viewReset.requested) {
      viewReset.requested = false;
      resetLeft.current = RESET_TIME;
      target.current = fit;
      glide.current = null;
    }
    if (lookRequest.key !== null) {
      const at = findPlace(lookRequest.key);
      lookRequest.key = null;
      if (at) {
        glide.current = at;
        startManualView();
        target.current = Math.max(camera.zoom, fit * 2.4);
      }
    }
    const diff = target.current - camera.zoom;
    if (Math.abs(diff) >= 0.01) {
      camera.zoom += diff * Math.min(1, dt * 4);
      camera.updateProjectionMatrix();
    }
    if (!orbit) return;
    // Compass reset: turn the camera back round to the start angle (keeping its distance).
    if (resetLeft.current > 0) {
      resetLeft.current = Math.max(0, resetLeft.current - dt);
      offset.copy(camera.position).sub(orbit.target);
      homeOffset.set(CAMERA_FLAT * Math.sin(azimuth), CAMERA_HEIGHT + 0.6, CAMERA_FLAT * Math.cos(azimuth)).setLength(offset.length());
      offset.lerp(homeOffset, resetLeft.current === 0 ? 1 : Math.min(1, dt * 8)).setLength(homeOffset.length());
      camera.position.copy(orbit.target).add(offset);
    }
    if (cameraFocus.manual && glide.current) {
      desired.set(glide.current[0], base[1], glide.current[1]);
    } else if (cameraFocus.manual) {
      desired.copy(orbit.target);
      glide.current = null;
    } else {
      glide.current = null;
      const k = cameraFocus.active ? followStrength(camera.zoom, fit) : 0;
      // Aim between the land's centre and the focus (stronger when zoomed in).
      desired.set(base[0] + (cameraFocus.x - base[0]) * k, base[1], base[2] + (cameraFocus.z - base[2]) * k);
    }
    const [cx, cz] = clampToBounds(desired.x, desired.z, bounds);
    desired.set(cx, base[1], cz);
    step.copy(desired).sub(orbit.target);
    if (step.lengthSq() < 1e-6) {
      glide.current = null;
      if (resetLeft.current > 0) orbit.update();
      return;
    }
    step.multiplyScalar(cameraFocus.manual && !glide.current ? 1 : Math.min(1, dt * 3));
    orbit.target.add(step);
    camera.position.add(step);
    orbit.update();
  });

  return (
    <OrbitControls
      makeDefault
      target={base}
      enablePan
      screenSpacePanning={false}
      enableDamping
      dampingFactor={0.12}
      rotateSpeed={0.7}
      minPolarAngle={0.65}
      maxPolarAngle={1.15}
      minZoom={Math.min(wholeZoom, fit) * 0.9}
      maxZoom={fit * 6}
      onStart={() => {
        glide.current = null;
        target.current = get().camera.zoom; // the user takes over the zoom
        const orbit = get().controls as unknown as OrbitLike | null;
        if (orbit) gestureStart.current.copy(orbit.target);
      }}
      onEnd={() => {
        target.current = get().camera.zoom;
        // Turning and zooming keep the centre; if it moved, the player panned.
        const orbit = get().controls as unknown as OrbitLike | null;
        if (orbit && orbit.target.distanceTo(gestureStart.current) > 0.05) startManualView();
      }}
    />
  );
}

/**
 * Light from the real sun's direction (requirement.md v1.40 §10.4), a moon light at night, soft
 * sky light, modest shadows (§20.3a). Colours are props (not constructor args) so they follow
 * the sky as it changes.
 * In a thunderstorm (not in low quality) lightning flickers the sky light and a white overlay.
 */
function Lights({ look, radius, storm, flash }: { look: SkyLook; radius: number; storm: boolean; flash: AngleChannel }) {
  const extent = radius * 1.2 + 3;
  const [dx, dy, dz] = look.lightDir;
  const hemi = useRef<HemisphereLight>(null);
  const strike = useRef({ next: 5, last: 0 });
  useFrame(({ clock }) => {
    const s = strike.current;
    const f = storm ? lightningFlash(clock.elapsedTime, s) : 0;
    if (hemi.current) hemi.current.intensity = look.ambientIntensity + f * 2.2;
    // thunder follows the flash after a moment (the storm is a little way off)
    if (f > 0.9 && s.last < 0.5) playSound('thunder', { delay: 0.8 + Math.random() * 1.2 });
    if (f !== s.last) flash.emit(f);
    s.last = f;
  });
  return (
    <>
      <hemisphereLight ref={hemi} color={look.hemiSky} groundColor={look.hemiGround} intensity={look.ambientIntensity} />
      <directionalLight
        position={[dx * 40, dy * 40, dz * 40]}
        color={look.sunColor}
        intensity={look.sunIntensity}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-camera-near={1}
        shadow-camera-far={120}
      />
    </>
  );
}

/** Lightning brightness 0..1 at time t: a double flicker every 6–16 seconds. */
function lightningFlash(t: number, s: { next: number }): number {
  if (t > s.next + 0.5) s.next = t + 6 + Math.random() * 10;
  const d = t - s.next;
  return d < 0 ? 0 : d < 0.08 ? 1 : d < 0.16 ? 0.2 : d < 0.26 ? 0.8 : d < 0.5 ? (0.5 - d) * 2 : 0;
}

/** White sky flash for lightning, driven through the channel (no React state per frame). */
function FlashOverlay({ channel }: { channel: AngleChannel }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      channel.listen((f) => {
        if (el.current) el.current.style.opacity = String(f * 0.55);
      }),
    [channel],
  );
  return <div ref={el} className="pointer-events-none absolute inset-0 bg-white" style={{ opacity: 0 }} />;
}

/**
 * What the island sounds like (§10.5): ambience loops and the music track from the weather, the
 * time of day and what is on the island. Ambience stops when the island closes; music carries on.
 */
function IslandSound({ env, look, layout, hasWater }: { env: IslandEnvironment; look: SkyLook; layout: IslandLayout; hasWater: boolean }) {
  const campfire = layout.objects.some((o) => o.assetKey === 'building.fire-pit' || o.assetKey.startsWith('building.fire-pit@'));
  const construction = layout.objects.some((o) => o.assetKey === 'construction-site');
  const night = look.nightness > 0.5 ? 1 : 0;
  useEffect(() => {
    const scene = { weather: env.weather, wind: env.wind, nightness: night, hasWater, campfire, construction };
    setAmbience(ambienceMix(scene));
    setMusic(musicFor(scene));
  }, [env.weather, env.wind, night, hasWater, campfire, construction]);
  useEffect(() => () => setAmbience({}), []);
  return null;
}

/** Writes time and wind into the shared sway uniforms once per frame (no re-render). */
function WindDriver({ wind }: { wind: { x: number; z: number; strength: number } }) {
  useFrame(({ clock }) => setWind(clock.elapsedTime, wind.x, wind.z, wind.strength));
  return null;
}

const forward = new Vector3();

/** Hands the camera's north angle from the 3D scene to the DOM arrow without React state. */
interface AngleChannel {
  emit: (angle: number) => void;
  listen: (fn: (angle: number) => void) => () => void;
}

function createAngleChannel(): AngleChannel {
  const listeners = new Set<(angle: number) => void>();
  return {
    emit: (angle) => listeners.forEach((fn) => fn(angle)),
    listen: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** Reports where north is on screen whenever the camera turns. */
function CompassTracker({ channel }: { channel: AngleChannel }) {
  const last = useRef<number | null>(null);
  useFrame(({ camera }) => {
    camera.getWorldDirection(forward);
    const a = northScreenAngle(forward.x, forward.z);
    if (last.current !== null && Math.abs(a - last.current) < 0.002) return;
    last.current = a;
    channel.emit(a);
  });
  return null;
}

/** Small compass in the lower-left corner: the red needle points north (as on the World Map). */
function NorthArrow({ channel }: { channel: AngleChannel }) {
  const needle = useRef<SVGGElement>(null);
  const letter = useRef<SVGTextElement>(null);
  const start = (ISLAND_AZIMUTH * 180) / Math.PI;
  useEffect(
    () =>
      channel.listen((a) => {
        const deg = (a * 180) / Math.PI;
        needle.current?.setAttribute('transform', `rotate(${deg})`);
        letter.current?.setAttribute('transform', `rotate(${-deg} 0 -10)`);
      }),
    [channel],
  );
  return (
    <button
      type="button"
      onClick={requestViewReset}
      className="absolute bottom-40 left-3 z-20 h-11 w-11 rounded-full bg-white/85 shadow active:scale-95"
      aria-label="Compass: the red needle points north. Tap to turn the view back to the start"
      title="Back to the start view"
    >
      <svg viewBox="-22 -22 44 44" className="h-full w-full">
        <g ref={needle} transform={`rotate(${start})`}>
          <path d="M0 -5 L4 3 L0 1 L-4 3 Z" transform="translate(0 4)" fill="#94a3b8" />
          <path d="M0 -4 L3.5 4 L-3.5 4 Z" transform="translate(0 0)" fill="#f43f5e" />
          <text ref={letter} x="0" y="-10" textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight="700" fill="#f43f5e" transform={`rotate(${-start} 0 -10)`}>
            N
          </text>
        </g>
      </svg>
    </button>
  );
}

/** Lets share cards take a picture of the island: render once, copy the canvas, crop to the island. */
function CaptureRegistrar() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    setIslandCapturer(() => {
      gl.render(scene, camera);
      const src = gl.domElement;
      const full = document.createElement('canvas');
      full.width = src.width;
      full.height = src.height;
      const fctx = full.getContext('2d', { willReadFrequently: true });
      if (!fctx || !full.width || !full.height) return null;
      fctx.drawImage(src, 0, 0); // same task as the render, so the drawing buffer is still there
      const box = opaqueBox(fctx.getImageData(0, 0, full.width, full.height).data, full.width, full.height);
      if (!box) return null;
      const pad = Math.round(Math.max(box.w, box.h) * 0.03);
      const out = document.createElement('canvas');
      out.width = box.w + pad * 2;
      out.height = box.h + pad * 2;
      out.getContext('2d')?.drawImage(full, box.x, box.y, box.w, box.h, pad, pad, box.w, box.h);
      return out;
    });
    return () => setIslandCapturer(null);
  }, [gl, scene, camera]);
  return null;
}
