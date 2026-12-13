/**
 * Development only (`?bench=1`): the animals and people candidates as the map would draw them,
 * each walking up and down its own lane at the speed the life simulation gives it. "Match feet"
 * plays Walk/Run at moving speed ÷ the clip's measured ground speed (no sliding); turning it off
 * plays the clips at normal speed, as before. Click a clip to force it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MapControls } from '@react-three/drei';
import { contactPoint, footContacts, loadLifeModel, makeActor, type Actor, type LifeModel } from './lifeModels';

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
  { key: 'animal.ridinghorse', label: 'Riding horse', walk: 0.3, run: 1.9 },
  { key: 'animal.drafthorse', label: 'Draft horse (cart)', walk: 0.35, run: 1.6 },
  { key: 'animal.dog', label: 'Dog', walk: 0.2, run: 0.9 },
  { key: 'animal.deer', label: 'Deer', walk: 0.45, run: 2.2 },
  { key: 'animal.bison', label: 'Bison (tinted buffalo)', walk: 0.3, run: 1.8 },
  { key: 'animal.cat', label: 'Cat', walk: 0.15, run: 0.5 },
  { key: 'animal.chicken', label: 'Chicken', walk: 0.3, run: 0.6 },
  { key: 'person.farmer', label: 'Farmer', walk: 0.85, run: 2.4 },
  { key: 'person.settler', label: 'Settler (cowboy)', walk: 0.85, run: 2.4 },
  { key: 'person.man', label: 'Man', walk: 0.85, run: 2.4 },
  { key: 'person.woman', label: 'Woman', walk: 0.85, run: 2.4 },
  { key: 'person.elder', label: 'Elder with stick', walk: 0.5, run: 1.2 },
  { key: 'person.child', label: 'Child', walk: 0.6, run: 2.4 },
  { key: 'person.officer', label: 'Officer (19th c. coat)', walk: 0.85, run: 2.4 },
];
const LANE_GAP = 2.4;
const HALF = 6;

type Mode = 'walk' | 'run' | 'idle';

/** Planted-foot slip per lane (units a second the foot moves while on the ground), for checks. */
const slip: Record<string, { sum: number; n: number }> = {};
if (typeof window !== 'undefined') (window as unknown as { __benchReset: () => void }).__benchReset = () => {
  for (const v of Object.values(slip)) Object.assign(v, { sum: 0, n: 0 });
};
if (typeof window !== 'undefined') (window as unknown as { __benchSlip: () => Record<string, number> }).__benchSlip = () => Object.fromEntries(Object.entries(slip).map(([k, v]) => [k, +(v.sum / Math.max(1, v.n)).toFixed(3)]));

function Walker({ lane, model, z, mode, match }: { lane: Lane; model: LifeModel; z: number; mode: Mode; match: boolean }) {
  const actor = useMemo<Actor>(() => makeActor(model), [model]);
  const feet = useMemo(() => footContacts(actor.root), [actor]);
  const state = useRef({ x: -HALF, dir: 1, last: [] as (THREE.Vector3 | null)[], lo: Infinity, hi: -Infinity });
  useEffect(() => {
    slip[lane.key] = { sum: 0, n: 0 };
  }, [lane.key, mode, match]);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const v = mode === 'idle' ? 0 : mode === 'run' ? lane.run : lane.walk;
    const s = state.current;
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
    actor.mixer?.update(dt);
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
  return <primitive object={actor.root} />;
}

/** Moves the camera to one lane (side view) or back to the overview. */
function Focus({ z }: { z: number | null }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const c = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (!c) return;
    if (z === null) {
      camera.position.set(0, 14, 26);
      c.target.set(0, 0, 0);
    } else {
      camera.position.set(0, 2.2, z + 7);
      c.target.set(0, 0.5, z);
    }
    c.update();
  }, [z, camera, controls]);
  return null;
}

export function ModelBench() {
  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  const [mode, setMode] = useState<Mode>('walk');
  const [match, setMatch] = useState(true);
  const [focus, setFocus] = useState<number | null>(null);
  const laneZ = (i: number) => (i - (LANES.length - 1) / 2) * LANE_GAP;
  useEffect(() => {
    let alive = true;
    for (const l of LANES) void loadLifeModel(l.key).then((m) => alive && setModels((p) => ({ ...p, [l.key]: m })));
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
          <planeGeometry args={[40, 50]} />
          <meshStandardMaterial color="#8db35a" />
        </mesh>
        {/* A grid so sliding feet are easy to see. */}
        <gridHelper args={[40, 80, '#6f9446', '#7ea552']} position={[0, 0.01, 0]} />
        {LANES.map((l, i) => {
          const m = models[l.key];
          const z = laneZ(i);
          return m ? <Walker key={`${l.key}-${match}`} lane={l} model={m} z={z} mode={mode} match={match} /> : null;
        })}
        <MapControls makeDefault target={[0, 0, 0]} />
        <Focus z={focus === null ? null : laneZ(focus)} />
      </Canvas>
      <div className="fixed right-2 top-2 max-w-[340px] space-y-2 rounded-xl bg-panel/95 p-2 text-xs">
        <p className="font-bold">Model bench (development)</p>
        <div className="flex gap-1">
          {(['idle', 'walk', 'run'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-full px-2.5 py-1 font-semibold ${mode === m ? 'bg-ink text-white' : 'bg-chip'}`}>
              {m}
            </button>
          ))}
          <button type="button" onClick={() => setMatch(!match)} className={`rounded-full px-2.5 py-1 font-semibold ${match ? 'bg-accent text-on-accent' : 'bg-chip'}`}>
            match feet {match ? 'on' : 'off'}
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
        <p className="text-muted">Tap a name for a close side view; tap again for all lanes.</p>
      </div>
    </div>
  );
}
