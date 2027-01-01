/**
 * Development only (`?bench=1`): the animals and people candidates as the map would draw them,
 * each walking up and down its own lane at the speed the life simulation gives it. "Match feet"
 * plays Walk/Run at moving speed ÷ the clip's measured ground speed (no sliding); turning it off
 * plays the clips at normal speed, as before. People can also be shown in any pose the map uses
 * (work, sitting, reactions, chatting, umbrella, lantern) and dressed for winter or a chinook gust,
 * with their props, through the same code as the map (personPose, posePerson, personProps).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MapControls } from '@react-three/drei';
import { addReins, contactPoint, footContacts, hasWinterLook, loadLifeModel, WAGON_HITCH, makeActor, posePerson, seatAt, sitDrop, type Actor, type LifeModel } from './lifeModels';
import { chatPose, drivePose, idlePose, loadPose, reactionPose, REST, ridePose, scenePose, seated, sitPose, withUmbrella, workPose, type BodyPose } from './personPose';
import type { Load } from './npcLife';
import { LOAD_PROPS, newPersonProps, PERSON_SCALE, placeProps, workTool } from './personProps';
import type { SceneAct } from './npcScenes';
import { REACTIONS, type Reaction, type Work } from './npcSim';

interface Lane {
  key: string;
  label: string;
  /** Walking and running speeds the simulation uses (scene units a second). */
  walk: number;
  run: number;
}

// The speeds lifeSim.ts / npcSim.ts use.
const LANES: Lane[] = [
  { key: 'animal.horse', label: 'Horse', walk: 0.3, run: 1.6 },
  { key: 'animal.ridinghorse', label: 'Riding horse + RCMP rider', walk: 0.3, run: 1.9 },
  { key: 'animal.drafthorse', label: 'Draft horse + wagon + driver', walk: 0.35, run: 1.6 },
  { key: 'animal.dog', label: 'Dog', walk: 0.2, run: 0.9 },
  { key: 'animal.deer', label: 'Deer', walk: 0.45, run: 2.2 },
  { key: 'animal.bison', label: 'Bison (tinted buffalo)', walk: 0.3, run: 1.8 },
  { key: 'animal.cat', label: 'Cat', walk: 0.15, run: 0.5 },
  { key: 'animal.chicken', label: 'Chicken', walk: 0.3, run: 0.6 },
  { key: 'person.farmer', label: 'Farmer', walk: 0.85, run: 2.4 },
  { key: 'person.farmer.f', label: 'Farmer (woman)', walk: 0.85, run: 2.4 },
  { key: 'person.settler', label: 'Settler (cowboy)', walk: 0.85, run: 2.4 },
  { key: 'person.settler.f', label: 'Settler (woman)', walk: 0.85, run: 2.4 },
  { key: 'person.townwoman', label: 'Town woman (coat)', walk: 0.85, run: 2.4 },
  { key: 'person.youngwoman', label: 'Young woman', walk: 0.85, run: 2.4 },
  { key: 'person.man', label: 'Man', walk: 0.85, run: 2.4 },
  { key: 'person.woman', label: 'Woman (basket)', walk: 0.85, run: 2.4 },
  { key: 'person.elder', label: 'Elder with stick', walk: 0.5, run: 1.2 },
  { key: 'person.elder.f', label: 'Elder (woman)', walk: 0.5, run: 1.2 },
  { key: 'person.child', label: 'Child (boy)', walk: 0.6, run: 2.4 },
  { key: 'person.child.f', label: 'Child (girl)', walk: 0.6, run: 2.4 },
  { key: 'person.officer', label: 'RCMP officer (red serge)', walk: 0.85, run: 2.4 },
  { key: 'person.railway.official', label: 'Railway: station master / porter (cap)', walk: 0.85, run: 2.4 },
  { key: 'person.railway.clerk', label: 'Railway: telegraph clerk', walk: 0.85, run: 2.4 },
  { key: 'person.railway.man', label: 'Railway: townsman', walk: 0.85, run: 2.4 },
  { key: 'person.railway.woman', label: 'Railway: townswoman', walk: 0.85, run: 2.4 },
  { key: 'person.railway.shopkeeper', label: 'Railway: shopkeeper', walk: 0.85, run: 2.4 },
];
const LANE_GAP = 2.4;
const HALF = 6;

type Mode = 'walk' | 'run' | 'idle';

const WORKS: Work[] = ['hammer', 'chop', 'stir', 'carry', 'fish', 'feed', 'hang', 'teach', 'fill', 'wash', 'stack', 'eat', 'shovel', 'splash'];
/** What people carry (npcWork.ts), held as on the map. */
const LOADS = Object.keys(LOAD_PROPS) as Load[];
const loadOf = (p: PoseName): Load | null => (p.startsWith('load:') ? (p.slice(5) as Load) : null);
/** What the actors of a small scene do (npcScenes.ts). */
const ACTS: SceneAct[] = ['call', 'listen', 'ready', 'pant', 'tell', 'ponder', 'move', 'offer', 'salute', 'hoof', 'nail', 'watch', 'signal', 'read', 'scoop', 'throw', 'grab'];
const SITTING = new Set<SceneAct>(['tell', 'ponder', 'move']);
type PoseName = 'none' | 'stand' | Work | Reaction | 'sit' | 'chat' | 'umbrella' | 'lantern' | `load:${Load}` | `scene:${SceneAct}`;
/** `stand`: everyone in one row, standing and facing the camera (the line-up). */
const POSES: PoseName[] = ['stand', 'none', ...WORKS, 'sit', 'chat', ...REACTIONS, 'umbrella', 'lantern', ...LOADS.map((l): PoseName => `load:${l}`), ...ACTS.map((x): PoseName => `scene:${x}`)];

function bodyFor(pose: PoseName, t: number): BodyPose {
  if (pose === 'none' || pose === 'stand') return idlePose(t, 0);
  if (pose === 'sit') return sitPose(t, 0);
  if (pose === 'chat') return chatPose(t, 0.3);
  if (pose === 'umbrella') return withUmbrella(REST);
  if (pose === 'lantern') return REST;
  if (pose.startsWith('scene:')) {
    const act = pose.slice(6) as SceneAct;
    const body = scenePose(act, t % 4, 0.3);
    return SITTING.has(act) ? seated(body) : body;
  }
  const load = loadOf(pose);
  if (load) return loadPose(load);
  if ((REACTIONS as string[]).includes(pose)) return reactionPose(pose as Reaction, t % 2.6);
  return workPose(pose as Work, t);
}

/** Planted-foot slip per lane (units a second the foot moves while on the ground), for checks. */
const slip: Record<string, { sum: number; n: number }> = {};
if (typeof window !== 'undefined') (window as unknown as { __benchReset: () => void }).__benchReset = () => {
  for (const v of Object.values(slip)) Object.assign(v, { sum: 0, n: 0 });
};
if (typeof window !== 'undefined') (window as unknown as { __benchSlip: () => Record<string, number> }).__benchSlip = () => Object.fromEntries(Object.entries(slip).map(([k, v]) => [k, +(v.sum / Math.max(1, v.n)).toFixed(3)]));

interface Dress {
  pose: PoseName;
  winter: boolean;
  chinook: boolean;
}

/** Posed people stand side by side in a row in front of the lanes, facing the camera. */
const POSE_ROW_Z = (LANES.length / 2) * LANE_GAP + 3;
const PEOPLE = LANES.filter((l) => l.key.startsWith('person.'));
/** Space between people in the posed row. */
const POSE_GAP = 0.95;

function Walker({ lane, model, z, mode, match, dress, world, rider, wagon }: { lane: Lane; model: LifeModel; z: number; mode: Mode; match: boolean; dress: Dress; world: { current: THREE.Group | null }; rider?: LifeModel | null; wagon?: LifeModel | null }) {
  const actor = useMemo<Actor>(() => makeActor(model), [model]);
  const riderActor = useMemo<Actor | null>(() => (rider ? makeActor(rider) : null), [rider]);
  const wagonActor = useMemo<Actor | null>(() => {
    if (!wagon) return null;
    const w = makeActor(wagon);
    addReins(w);
    return w;
  }, [wagon]);
  const props = useMemo(() => newPersonProps(), []);
  // For checks from the browser console: bone rotations per lane (`__benchActors['person.man'].bones`).
  useEffect(() => {
    const w = window as unknown as { __benchActors?: Record<string, Actor> };
    (w.__benchActors ??= {})[lane.key] = actor;
  }, [actor, lane.key]);
  const clock = useRef(0);
  const feet = useMemo(() => footContacts(actor.root), [actor]);
  const state = useRef({ x: -HALF, dir: 1, last: [] as (THREE.Vector3 | null)[], lo: Infinity, hi: -Infinity });
  useEffect(() => {
    slip[lane.key] = { sum: 0, n: 0 };
  }, [lane.key, mode, match]);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const person = model.person;
    if (person && dress.pose !== 'none') {
      // Posed in place, facing the camera.
      clock.current += dt;
      const t = clock.current;
      const body = bodyFor(dress.pose, t);
      const officer = lane.key === 'person.officer';
      // A model with its own winter look comes dressed; others get the coat colour and a beanie.
      const wintered = dress.winter && hasWinterLook(lane.key);
      const toque = dress.winter && !officer && !wintered;
      const slot = PEOPLE.indexOf(lane);
      actor.root.position.set((slot - (PEOPLE.length - 1) / 2) * POSE_GAP, body.lift * PERSON_SCALE - (body.sit ? sitDrop(person) : 0), POSE_ROW_Z);
      actor.root.rotation.set(0, 0, 0);
      actor.play('Idle');
      actor.update(dt);
      posePerson(actor, body);
      actor.dress(dress.winter && !officer && !wintered ? '#5a3a2a' : null, (dress.chinook || toque) && person.hasHat, 0);
      if (world.current)
        placeProps(
          actor,
          { heading: 0, scale: lane.key.startsWith('person.child') ? 0.7 : 1, tool: (WORKS as string[]).includes(dress.pose) ? workTool(dress.pose as Work) : null, load: LOAD_PROPS[loadOf(dress.pose)!], umbrella: dress.pose === 'umbrella', lantern: dress.pose === 'lantern', beanie: toque, hair: dress.chinook && !toque && person.hasHat, cap: lane.key === 'person.railway.official' && !toque && !(dress.winter && !wintered) },
          props,
          world.current,
        );
      return;
    }
    if (world.current && model.person) placeProps(actor, { heading: 0, scale: 1, tool: null, umbrella: false, lantern: false, beanie: false, hair: false, cap: lane.key === 'person.railway.official' }, props, world.current);
    actor.dress(null, false, 0);
    const v = mode === 'idle' ? 0 : mode === 'run' ? lane.run : lane.walk;
    const s = state.current;
    if (mode === 'idle') s.x = 0;
    s.x += s.dir * v * dt;
    if (s.x > HALF || s.x < -HALF) {
      s.dir = s.x > HALF ? -1 : 1;
      s.x = Math.max(-HALF, Math.min(HALF, s.x));
      s.last = [];
    }
    actor.root.position.set(s.x, 0, z);
    actor.root.rotation.set(0, s.dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
    if (match) actor.move(v);
    else actor.play(mode === 'idle' ? 'Idle' : mode === 'run' ? 'Run' : 'Walk', 1);
    actor.update(dt);
    // A rider in the saddle, or a wagon behind the horse with its driver (the same code as the map).
    if (wagonActor) {
      const back = s.dir > 0 ? -WAGON_HITCH : WAGON_HITCH;
      wagonActor.root.position.set(s.x + back, 0, z);
      wagonActor.root.rotation.copy(actor.root.rotation);
      if (riderActor?.model.person) seatAt(wagonActor, riderActor, drivePose(clock.current, 0.4), dt);
    } else if (riderActor?.model.person) seatAt(actor, riderActor, ridePose(clock.current, 0.4), dt);
    // Measure how fast a planted foot slides over the ground.
    actor.root.updateMatrixWorld(true);
    feet.forEach((f, i) => {
      const p = contactPoint(f, new THREE.Vector3());
      s.lo = Math.min(s.lo, p.y);
      s.hi = Math.max(s.hi, p.y);
      const prev = s.last[i];
      if (prev && dt > 0 && p.y <= s.lo + (s.hi - s.lo) * 0.15) {
        const e = slip[lane.key];
        if (e) {
          e.sum += Math.hypot(p.x - prev.x, p.z - prev.z) / dt;
          e.n++;
        }
      }
      s.last[i] = p;
    });
  });
  return (
    <>
      <primitive object={actor.root} />
      {riderActor && <primitive object={riderActor.root} />}
      {wagonActor && <primitive object={wagonActor.root} />}
    </>
  );
}

/** Moves the camera to one lane (side view) or back to the overview. */
function Focus({ z, posing, lineup, slot }: { z: number | null; posing: boolean; lineup: boolean; slot: number | null }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const c = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (!c) return;
    if (lineup && slot !== null) {
      // One person in the line-up, close and from the front.
      const x = (slot - (PEOPLE.length - 1) / 2) * POSE_GAP;
      camera.position.set(x + 0.5, 1.0, POSE_ROW_Z + 2.1);
      c.target.set(x, 0.55, POSE_ROW_Z);
    } else if (lineup) {
      // The whole line-up, from the front (shifted so the row clears the panel on the right).
      camera.position.set(3.2, 4.2, POSE_ROW_Z + 19);
      c.target.set(3.2, 0.4, POSE_ROW_Z);
    } else if (posing) {
      // The row of posed people, from the front.
      // Shifted so the row clears the panel on the right.
      camera.position.set(5.5, 1.7, POSE_ROW_Z + 6.5);
      c.target.set(1.2, 0.55, POSE_ROW_Z);
    } else if (z === null) {
      camera.position.set(0, 14, 26);
      c.target.set(0, 0, 0);
    } else {
      // Close, from the front and a little to the side (lanes are 2.4 apart).
      camera.position.set(1.4, 1.2, z + 2);
      c.target.set(0, 0.55, z);
    }
    c.update();
  }, [z, posing, lineup, slot, camera, controls]);
  return null;
}

export function ModelBench() {
  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  const [mode, setMode] = useState<Mode>('walk');
  const [match, setMatch] = useState(true);
  const [focus, setFocus] = useState<number | null>(null);
  const [pose, setPose] = useState<PoseName>('stand');
  const [winter, setWinter] = useState(false);
  const [chinook, setChinook] = useState(false);
  const dress = useMemo<Dress>(() => ({ pose, winter, chinook }), [pose, winter, chinook]);
  const world = useRef<THREE.Group>(null);
  const laneZ = (i: number) => (i - (LANES.length - 1) / 2) * LANE_GAP;
  useEffect(() => {
    let alive = true;
    for (const k of [...LANES.map((l) => l.key), 'cart.fort']) void loadLifeModel(k).then((m) => alive && setModels((p) => ({ ...p, [k]: m })));
    for (const l of LANES) if (hasWinterLook(l.key)) void loadLifeModel(l.key, 'winter').then((m) => alive && setModels((p) => ({ ...p, [`${l.key}|winter`]: m })));
    document.body.style.background = '#d8ecf7';
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="fixed inset-0">
      <Canvas shadows camera={{ position: [0, 14, 26], fov: 40 }}>
        <hemisphereLight args={['#bfe0ff', '#6d5a42', 1.15]} />
        <directionalLight position={[10, 30, 20]} intensity={2.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-30} shadow-camera-right={30} shadow-camera-top={30} shadow-camera-bottom={-30} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[60, 110]} />
          <meshStandardMaterial color="#8db35a" />
        </mesh>
        {/* A grid so sliding feet are easy to see. */}
        <gridHelper args={[40, 80, '#6f9446', '#7ea552']} position={[0, 0.01, 0]} />
        <group ref={world} />
        {LANES.map((l, i) => {
          const m = (winter ? models[`${l.key}|winter`] : undefined) ?? models[l.key];
          const z = laneZ(i);
          return m ? <Walker key={`${l.key}-${match}`} lane={l} model={m} z={z} mode={mode} match={match} dress={dress} world={world} rider={l.key === 'animal.ridinghorse' ? models['person.officer'] : l.key === 'animal.drafthorse' ? models['person.man'] : undefined} wagon={l.key === 'animal.drafthorse' ? models['cart.fort'] : undefined} /> : null;
        })}
        <MapControls makeDefault target={[0, 0, 0]} />
        <Focus z={focus === null ? null : laneZ(focus)} posing={pose !== 'none'} lineup={pose === 'stand'} slot={focus === null || pose !== 'stand' ? null : PEOPLE.indexOf(LANES[focus]) >= 0 ? PEOPLE.indexOf(LANES[focus]) : null} />
      </Canvas>
      <div className="fixed right-2 top-2 max-w-[340px] space-y-2 rounded-xl bg-panel/95 p-2 text-xs">
        <p className="font-bold">Model bench (development)</p>
        <div className="flex gap-1">
          {(['idle', 'walk', 'run'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-full px-2.5 py-1 font-semibold ${mode === m ? 'bg-ink text-on-ink' : 'bg-chip'}`}>
              {m}
            </button>
          ))}
          <button type="button" onClick={() => setMatch(!match)} className={`rounded-full px-2.5 py-1 font-semibold ${match ? 'bg-accent text-on-accent' : 'bg-chip'}`}>
            match feet {match ? 'on' : 'off'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {POSES.map((p) => (
            <button key={p} type="button" onClick={() => setPose(p)} className={`rounded-full px-2 py-0.5 ${pose === p ? 'bg-ink text-on-ink' : 'bg-chip'}`}>
              {p === 'none' ? 'no pose' : p === 'stand' ? 'line up' : p}
            </button>
          ))}
          <button type="button" onClick={() => setWinter(!winter)} className={`rounded-full px-2 py-0.5 ${winter ? 'bg-accent text-on-accent' : 'bg-chip'}`}>
            winter
          </button>
          <button type="button" onClick={() => setChinook(!chinook)} className={`rounded-full px-2 py-0.5 ${chinook ? 'bg-accent text-on-accent' : 'bg-chip'}`}>
            chinook (hat off)
          </button>
        </div>
        <ol className="space-y-0.5">
          {LANES.map((l, i) => {
            const m = models[l.key];
            return (
              <li key={l.key}>
                <button type="button" onClick={() => setFocus(focus === i ? null : i)} className={`font-semibold underline ${focus === i ? 'text-accent' : ''}`}>
                  {l.label}
                </button>{' '}
                <span className="text-muted">
                  {m === undefined ? 'loading…' : m === null ? 'missing' : `walk ${m.gait.Walk?.toFixed(2) ?? '–'} · run ${m.gait.Run?.toFixed(2) ?? '–'} u/s (clip)`}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="text-muted">Line up: everyone in one row facing you; tap a name to look at that person up close. Walk, idle or run with “no pose” for the lanes.</p>
      </div>
    </div>
  );
}
