/**
 * Life over and on the island (M19 Art Pass, "busier communities"): drifting clouds, now and then
 * a few birds passing (magpies, gulls over big water, geese in a V in the migration months; at most
 * one kind per visit and often none, v1.58 §7.3), planes (more often over NE communities, near the airport),
 * sometimes a hot-air balloon, and wildlife that sometimes visits: jackrabbits anywhere, deer where
 * there is a park, hill, creek or water, rarely a cougar near parks and hills, geese by the water.
 * Pure decoration; positions change in useFrame through refs only.
 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Group } from 'three';
import type { BoxPart } from '../assets/boxes';
import { VoxelAnimal, type AnimalMotion } from '../assets/VoxelAnimal';
import { ANIMAL_STYLE } from '../assets/voxel/gaits';
import type { AnimalKind } from '../assets/voxel/rigs';
import { airplane, cloud, gooseFlyingBody, gooseWing, gullBody, gullWing, hotAirBalloon, magpieBody, magpieWing } from '../assets/voxel/samples';
import type { FeatureKey } from '../plan/features';
import type { LandExtent } from './camera';
import { lifePlan, SKY_BIRDS_EVERY, type SkyBirds, type SkyContext } from './lifePlan';
import { skyPathAt, skyPathPlan } from './skyPath';
import { claimedTiles, freeSteps } from './steps';
import { BoxBatch } from './BoxBatch';
import { mixHex } from './sky';
import { playSound } from '../../sound';
import { pokeHop, useIslandCtx } from './islandContext';

/** Peak cloud drift speed in tiles per second (slow, but visibly moving). */
const CLOUD_SPEED = 0.3;

function Batch({ parts, shadow = true }: { parts: BoxPart[]; shadow?: boolean }) {
  return <BoxBatch parts={parts} castShadow={shadow} receiveShadow={false} />;
}

function Mover({ move, children }: { move: (t: number, g: Group) => void; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) move(clock.elapsedTime, ref.current);
  });
  return <group ref={ref}>{children}</group>;
}

/**
 * An animal wandering on walkable tiles of the risen land (model faces +x). Each step it may
 * break into a run if its kind does (deer bound, cougars dash); its legs follow its gait.
 */
function Wanderer({ kind, speed, seed }: { kind: AnimalKind; speed: number; seed: number }) {
  const { walkable, walkableKeys, crowd } = useIslandCtx();
  const meId = `animal:${kind}:${seed}`;
  useEffect(() => () => crowd.release(meId), [crowd, meId]);
  const start = walkable[Math.floor(((seed * 9301 + 49297) % 233280) / 233280 * walkable.length)] ?? { x: 0, z: 0 };
  const sim = useRef({ from: start, to: start, t: 1, pause: 1 + (seed % 3), rng: seed * 16807, running: false });
  const motion = useRef<AnimalMotion>({ speed: 0, running: false });
  const style = ANIMAL_STYLE[kind];
  const ref = useRef<Group>(null);
  useFrame((_, rawDt) => {
    const g = ref.current;
    if (!g) return;
    const dt = Math.min(rawDt, 0.1);
    const s = sim.current;
    const rnd = () => {
      s.rng = (s.rng * 16807) % 2147483647;
      return s.rng / 2147483647;
    };
    if (s.t >= 1) {
      if (s.pause > 0) s.pause -= dt;
      else {
        const opts = freeSteps(s.to, walkableKeys, crowd, meId);
        if (opts.length > 0) {
          s.from = s.to;
          s.to = opts[Math.floor(rnd() * opts.length)];
          s.t = 0;
          // a run lasts a few tiles: keep running with a good chance, else maybe start one
          s.running = style.run !== undefined && rnd() < (s.running ? 0.7 : style.run.chance);
        }
        if (!s.running && rnd() < 0.35) s.pause = 1 + rnd() * 4;
      }
    }
    const pace = s.running && style.run ? speed * style.run.speedUp : speed;
    const moving = s.t < 1;
    if (moving) s.t = Math.min(1, s.t + dt * pace);
    crowd.claim(meId, claimedTiles(s.from, s.to, moving));
    const x = s.from.x + (s.to.x - s.from.x) * s.t + 0.5;
    const z = s.from.z + (s.to.z - s.from.z) * s.t + 0.5;
    g.position.set(x, pokeHop(meId), z);
    if (moving) g.rotation.y = Math.atan2(s.to.x - s.from.x, s.to.z - s.from.z) - Math.PI / 2;
    motion.current.speed = moving ? pace : 0;
    motion.current.running = moving && s.running;
  });
  return (
    <group ref={ref}>
      <group scale={0.85}>
        <VoxelAnimal kind={kind} motion={motion} seed={seed} />
      </group>
    </group>
  );
}

/**
 * Sounds of island life (§10.5), in step with the movers below: geese honk as their V starts to
 * cross (only on visits with geese), a plane hums as it comes over, and at night an owl hoots every 40–90 s.
 */
function LifeSounds({ planeEvery, planeShift, geese, night }: { planeEvery: number; planeShift: number; geese: boolean; night: boolean }) {
  const last = useRef({ geese: -1, plane: -1, owlAt: 30 + Math.floor(planeEvery % 7) * 5 });
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const l = last.current;
    // in step with SkyPass: the first pass comes 8 s after opening, then every SKY_BIRDS_EVERY.geese
    const g = Math.floor((t + SKY_BIRDS_EVERY.geese - 8) / SKY_BIRDS_EVERY.geese);
    if (g !== l.geese) {
      if (l.geese >= 0 && geese) playSound('geese-honk');
      l.geese = g;
    }
    const p = Math.floor((t + planeShift - 2) / planeEvery);
    if (p !== l.plane) {
      if (l.plane >= 0) playSound('plane-flyby');
      l.plane = p;
    }
    if (t > l.owlAt) {
      if (night) playSound('owl');
      l.owlAt = t + 40 + ((Math.floor(t) * 7919) % 50);
    }
  });
  return null;
}

interface Props {
  code: string;
  features: FeatureKey[];
  hasWater: boolean;
  /** Walkable land tiles (island size for wildlife, §7.3). */
  landTiles: number;
  radius: number;
  /** Where the land ends in each screen direction, and the camera orbit angle it was measured for. */
  extent: LandExtent;
  azimuth: number;
  /** Cloud drift speed multiplier (wind, §10.4). */
  cloudSpeed?: number;
  /** 0 = white clouds … 1 = grey storm clouds. */
  cloudGrey?: number;
  /** Night or bad weather: birds, flying geese and the balloon stay away (planes still fly). */
  quiet?: boolean;
  /** Night: an owl hoots now and then (§10.5). */
  night?: boolean;
  /** What the sky can hold here today (big water, migration months). */
  sky?: SkyContext;
}

export function IslandLife({ code, features, hasWater, landTiles, radius, extent, azimuth, cloudSpeed = 1, cloudGrey = 0, quiet = false, night = false, sky }: Props) {
  // screen right and towards-the-camera directions on the ground
  const rx = Math.cos(azimuth);
  const rz = -Math.sin(azimuth);
  const fx = Math.sin(azimuth);
  const fz = Math.cos(azimuth);
  // Visitors are picked once per visit (a new chance every time the island is opened).
  const [plan] = useState(() => {
    const p = lifePlan(code, features, hasWater, landTiles, Math.random, sky);
    // dev builds: `?sky=magpies|gulls|geese|none` fixes this visit's birds for screen checks
    const forced = import.meta.env.DEV && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('sky') : null;
    return forced && ['none', 'magpies', 'gulls', 'geese'].includes(forced) ? { ...p, skyBirds: forced as SkyBirds } : p;
  });
  const clouds = useMemo(
    () => [cloud(1), cloud(2), cloud(3)].map((parts) => (cloudGrey > 0 ? parts.map((b) => ({ ...b, c: mixHex(b.c, '#aeb5c3', cloudGrey * 0.75) })) : parts)),
    [cloudGrey],
  );
  const plane = useMemo(() => airplane(), []);
  // the first plane comes at a random moment of its period, not as the island opens
  const [planeShift] = useState(() => Math.random() * plan.planeEvery);
  const balloon = useMemo(() => hotAirBalloon(code.charCodeAt(0)), [code]);
  const span = radius * 2 + 16;

  return (
    <>
      <LifeSounds planeEvery={plan.planeEvery} planeShift={planeShift} geese={!quiet && plan.skyBirds === 'geese'} night={night} />
      {clouds.map((c, i) => (
        // Clouds hug the island like it floats on them: tucked against the real left and right
        // edges just below the ground, and one under the front cliff. They drift a little along
        // the edge but never over the land, so they never hide houses or labels.
        <Mover
          key={`c${i}`}
          move={(t, g) => {
            // Each cloud glides back and forth over its own stretch at about CLOUD_SPEED tiles a
            // second (the period follows the stretch length) and bobs gently.
            // a = across the screen, b = towards the camera; clouds stay wide on screen (long side across).
            const reach = i === 0 ? extent.front * 0.35 : i === 1 ? extent.back * 0.35 : 1.6;
            const sway = Math.sin((t * CLOUD_SPEED * cloudSpeed) / Math.max(reach, 1) + i * 2.1);
            const bob = Math.sin(t * 0.45 + i * 1.7) * 0.12;
            const [a, b, y] =
              i === 0 ? [-(extent.left + 2.2), sway * reach, -1.2]
              : i === 1 ? [extent.right + 2.2, sway * reach, -0.4]
              : [-extent.left * 0.55 - (1 + sway) * reach, extent.front * 0.75 + 1.5, -2.6]; // only away from the land
            g.position.set(a * rx + b * fx, y + bob, a * rz + b * fz);
            g.rotation.y = azimuth;
          }}
        >
          <group scale={1.4}>
            <Batch parts={c} />
          </group>
        </Mover>
      ))}

      {!quiet && plan.skyBirds !== 'none' && <SkyPass kind={plan.skyBirds} span={span} radius={radius} />}

      {/* A plane high up; NE communities (near the airport) see one far more often */}
      <Mover
        move={(t, g) => {
          const period = plan.planeEvery;
          const tt = t + planeShift;
          const k = (tt % period) / period;
          const flying = k < 16 / period;
          g.visible = flying;
          const p = (tt % period) / 16;
          g.position.set(-span + p * span * 2, 15, span * 0.5 - p * span);
          g.rotation.y = Math.atan2(span, span * 2);
        }}
      >
        <group scale={2.2}>
          <Batch parts={plane} shadow={false} />
        </group>
      </Mover>

      {plan.balloon && !quiet && (
        <Mover move={(t, g) => g.position.set(Math.sin(t * 0.03) * radius * 0.8, 8 + Math.sin(t * 0.5) * 0.4, -radius * 0.7 + Math.cos(t * 0.04) * 2)}>
          <group scale={1.3}>
            <Batch parts={balloon} />
          </group>
        </Mover>
      )}

      {Array.from({ length: plan.rabbits }, (_, i) => (
        <Wanderer key={`r${i}`} kind="jackrabbit" speed={0.9} seed={11 + i} />
      ))}
      {Array.from({ length: plan.deer }, (_, i) => (
        <Wanderer key={`d${i}`} kind={i === 0 ? 'buck' : 'deer'} speed={0.35} seed={23 + i} />
      ))}
      {plan.cougar && <Wanderer kind="cougar" speed={0.3} seed={37} />}
      {Array.from({ length: plan.geeseOnGround }, (_, i) => (
        <Wanderer key={`gs${i}`} kind="goose" speed={0.3} seed={41 + i} />
      ))}
    </>
  );
}

/** The birds of one pass: model, formation and flight (v1.58 §7.3). */
const SKY_PASS: Record<Exclude<SkyBirds, 'none'>, { body: () => BoxPart[]; wing: () => BoxPart[]; count: number; height: number; flap: number; scale: number }> = {
  // a few magpies, low, with quick wingbeats and a bounding flight
  magpies: { body: magpieBody, wing: magpieWing, count: 3, height: 4.5, flap: 11, scale: 1 },
  // a pair of gulls gliding, now and then a slow wingbeat
  gulls: { body: gullBody, wing: gullWing, count: 2, height: 7.5, flap: 2.5, scale: 1.1 },
  // Canada geese in a V, high up
  geese: { body: gooseFlyingBody, wing: gooseWing, count: 7, height: 9, flap: 4, scale: 1 },
};
/** Birds crossing the island now and then: one kind per visit, a pass every SKY_BIRDS_EVERY seconds,
 * each pass on its own random path (straight, curved or circling, skyPath.ts). */
function SkyPass({ kind, span, radius }: { kind: Exclude<SkyBirds, 'none'>; span: number; radius: number }) {
  const look = SKY_PASS[kind];
  const body = useMemo(() => look.body(), [look]);
  const wing = useMemo(() => look.wing(), [look]);
  const every = SKY_BIRDS_EVERY[kind];
  // the first pass comes a little after the island opens; paths differ from visit to visit
  const offset = every - 8;
  const [seed] = useState(() => Math.floor(Math.random() * 1000));
  return (
    <>
      {Array.from({ length: look.count }, (_, i) => {
        // formation: geese in a V, the others in a loose line; followers trail the leader in time
        const rank = kind === 'geese' ? Math.ceil(i / 2) : i;
        const side = kind === 'geese' ? (i === 0 ? 0 : i % 2 ? 1 : -1) * rank * 0.9 : (i % 2 ? 0.6 : -0.4) * (i > 0 ? 1.2 : 0);
        const delay = kind === 'geese' ? rank * 0.45 : rank * (kind === 'gulls' ? 0.9 : 0.6);
        return (
          <Mover
            key={`${kind}${i}`}
            move={(t, g) => {
              const tt = t + offset;
              const path = skyPathPlan(Math.floor(tt / every), seed);
              const k = ((tt % every) - delay) / path.seconds;
              g.visible = k >= 0 && k <= 1;
              if (!g.visible) return;
              const [x, z] = skyPathAt(path, k, span, radius);
              const [x2, z2] = skyPathAt(path, Math.min(1, k + 0.01), span, radius);
              const hx = x2 - x || Math.cos(path.heading);
              const hz = z2 - z || Math.sin(path.heading);
              const hl = Math.hypot(hx, hz);
              // sideways offset in the formation, left of the way it is flying
              const ox = (-hz / hl) * side;
              const oz = (hx / hl) * side;
              const bob = kind === 'magpies' ? Math.abs(Math.sin(t * 3 + i)) * 0.5 : Math.sin(t * 0.8 + i) * 0.2;
              g.position.set(x + ox, look.height + bob + rank * 0.1, z + oz);
              g.rotation.y = Math.atan2(-hz, hx);
              // gulls glide most of the time
              const beating = kind !== 'gulls' || Math.sin(t * 0.7 + i) > 0.4;
              const flap = beating ? Math.sin(t * look.flap + i * 0.6) * 0.6 : 0.12;
              const [l, w] = g.children[1].children as Group[];
              if (l && w) {
                l.rotation.x = flap;
                w.rotation.x = -flap;
              }
            }}
          >
            <group scale={look.scale}>
              <Batch parts={body} shadow={false} />
            </group>
            <group scale={look.scale}>
              <group>
                <Batch parts={wing} shadow={false} />
              </group>
              <group scale={[1, 1, -1]}>
                <Batch parts={wing} shadow={false} />
              </group>
            </group>
          </Mover>
        );
      })}
    </>
  );
}
