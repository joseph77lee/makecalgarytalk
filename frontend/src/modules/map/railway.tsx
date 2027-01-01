/**
 * The Railway Era on the map (requirement v2.5 §4.5, §5.1): the CPR main line (ballast, ties, rails,
 * timber trestle bridges over the rivers), the station south of the plaza (custom landmark, inspired
 * by the 1880s CPR frame stations: board-and-batten walls in the railway's dark red, a deep hipped
 * roof over the platform), the general store and the post office (Polyfork, the operator's picks)
 * and a steam train that comes in, stands at the station and goes on. Before the railway arrives,
 * once its teaser shows, the station and the stores stand as faint silhouettes with survey stakes
 * along the line.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { loadLifeModel, makeActor, type Actor, type LifeModel } from './lifeModels';
import { HouseInstances, type HouseInstance } from './houseInstances';

/** The station in its group's space. */
const STATION_ITEM: HouseInstance[] = [{ id: 'station', key: 'landmark.station', x: 0, y: 0, z: 0, rotation: 0, colour: null }];
import { PLATFORM_OFF, sampleTrack, STATION_OFF, stationSpot, trackAt, trainFront, type TrackPoint } from './railwayLine';
import { cutsceneAt } from './cutscene';
import { groundHeight, RAILWAY_LOTS, bankDistance, type Vec2 } from './scene';
import type { DrawnRoad } from './layout';
import { PLAZA } from './cityData';
import { ALLEY_DISTANCE } from './zoom';

type Controls = { target: THREE.Vector3 } | null;

/** Only this stretch of the line is drawn in detail (ties, rails); the rest is ballast. */
const DETAIL_HALF = 140;

function ribbon(points: TrackPoint[], offset: number, width: number, lift: number, colour: string): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color(colour);
  const idx: number[] = [];
  points.forEach((p, i) => {
    const nx = -p.dz;
    const nz = p.dx;
    for (const side of [-1, 1]) {
      const o = offset + (side * width) / 2;
      pos.push(p.x + nx * o, p.y + lift, p.z + nz * o);
      col.push(c.r, c.g, c.b);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      const b = i * 2;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Splits the track into runs of consecutive points that pass `keep`. */
function runs(track: TrackPoint[], keep: (p: TrackPoint) => boolean): TrackPoint[][] {
  const out: TrackPoint[][] = [];
  let cur: TrackPoint[] = [];
  for (const p of track) {
    if (keep(p)) cur.push(p);
    else if (cur.length) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

const near = (p: TrackPoint) => Math.max(Math.abs(p.x), Math.abs(p.z)) < DETAIL_HALF;

/** The arrival cutscene's clock (seconds in), or null when it is not playing. */
export type SceneRef = { current: number | null };

function Track({ track, snow, sceneRef, stationS }: { track: TrackPoint[]; snow: number; sceneRef?: SceneRef; stationS: number }) {
  const geos = useMemo(() => {
    const ballast = runs(track, (p) => !p.bridge).map((r) => ribbon(r, 0, 0.95, -0.02, snow > 0.5 ? '#cfcac0' : '#8c8378'));
    const deck = runs(track, (p) => p.bridge).map((r) => ribbon(r, 0, 1.0, -0.03, '#6b4e32'));
    const rails = runs(track, near).flatMap((r) => [ribbon(r, -0.24, 0.07, 0.085, '#2e2c2a'), ribbon(r, 0.24, 0.07, 0.085, '#2e2c2a')]);
    return { ballast, deck, rails };
  }, [track, snow]);
  const ties = useMemo(() => track.filter(near), [track]);
  const bents = useMemo(() => track.filter((p, i) => p.bridge && i % 3 === 0), [track]);
  const tieRef = useRef<THREE.InstancedMesh>(null);
  const bentRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    ties.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, p.y + 0.035, p.z), q.setFromAxisAngle(up, Math.atan2(p.dx, p.dz)), new THREE.Vector3(1, 1, 1));
      tieRef.current?.setMatrixAt(i, m);
    });
    if (tieRef.current) tieRef.current.instanceMatrix.needsUpdate = true;
    bents.forEach((p, i) => {
      const h = Math.max(0.2, p.y - p.under + 0.4);
      m.compose(new THREE.Vector3(p.x, p.y - h / 2, p.z), q.setFromAxisAngle(up, Math.atan2(p.dx, p.dz)), new THREE.Vector3(1, h, 1));
      bentRef.current?.setMatrixAt(i, m);
    });
    if (bentRef.current) bentRef.current.instanceMatrix.needsUpdate = true;
  }, [ties, bents]);
  // The cutscene lays the track from the station outward: ties appear, then ballast and rails.
  const laid = useRef<THREE.Group>(null);
  const wasPlaying = useRef(false);
  useFrame(() => {
    const t = sceneRef?.current ?? null;
    const mesh = tieRef.current;
    if (!mesh || (t === null && !wasPlaying.current)) return;
    const reach = t === null ? Infinity : cutsceneAt(t).track * DETAIL_HALF;
    wasPlaying.current = t !== null;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    ties.forEach((p, i) => {
      const on = Math.abs(p.s - stationS) <= reach;
      m.compose(new THREE.Vector3(p.x, p.y + 0.035, p.z), q.setFromAxisAngle(up, Math.atan2(p.dx, p.dz)), new THREE.Vector3(on ? 1 : 0, on ? 1 : 0, on ? 1 : 0));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (laid.current) laid.current.visible = t === null || cutsceneAt(t).track >= 0.98;
  });
  return (
    <group>
      <group ref={laid}>
      {[...geos.ballast, ...geos.deck, ...geos.rails].map((g, i) => (
        <mesh key={i} geometry={g} receiveShadow>
          <meshStandardMaterial vertexColors flatShading roughness={0.95} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-6} />
        </mesh>
      ))}
      </group>
      <instancedMesh key={`t${ties.length}`} ref={tieRef} args={[undefined, undefined, ties.length]} receiveShadow>
        <boxGeometry args={[0.78, 0.04, 0.11]} />
        <meshStandardMaterial color="#4a3726" flatShading />
      </instancedMesh>
      {bents.length > 0 && (
        <instancedMesh key={`b${bents.length}`} ref={bentRef} args={[undefined, undefined, bents.length]} castShadow>
          {/* A trestle bent: two posts and a cross brace, one unit tall (scaled to the drop). */}
          <boxGeometry args={[0.86, 1, 0.09]} />
          <meshStandardMaterial color="#5a4230" flatShading />
        </instancedMesh>
      )}
    </group>
  );
}

/** The station: a long one-storey frame building with a hipped roof whose eaves shelter the platform. */
export function StationModel({ ghost = false, glow = 0 }: { ghost?: boolean; glow?: number }) {
  const m = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    ghost ? <meshStandardMaterial color="#ffffff" transparent opacity={0.22} depthWrite={false} /> : <meshStandardMaterial color={color} flatShading roughness={0.9} {...extra} />;
  const roof = useMemo(() => {
    // A hipped roof: a squashed four-sided pyramid stretched along the building.
    const g = new THREE.ConeGeometry(1, 0.55, 4, 1);
    g.rotateY(Math.PI / 4);
    g.scale(2.9 / Math.SQRT2 * 1.0, 1, 1.35 / Math.SQRT2);
    return g;
  }, []);
  return (
    <group>
      {/* Platform (planks), along the track side. */}
      <mesh position={[0, 0.06, 0.55]} receiveShadow>
        <boxGeometry args={[5.4, 0.12, 0.9]} />
        {m('#8a6a46')}
      </mesh>
      {/* Walls: CPR dark red board-and-batten over a stone footing. */}
      <mesh position={[0, 0.08, -0.25]}>
        <boxGeometry args={[3.7, 0.16, 1.15]} />
        {m('#8c857a')}
      </mesh>
      <mesh position={[0, 0.55, -0.25]} castShadow receiveShadow>
        <boxGeometry args={[3.5, 0.8, 1.0]} />
        {m('#7a2e22')}
      </mesh>
      {/* Cream trim, doors and windows on the track side. */}
      <mesh position={[0, 0.96, -0.25]}>
        <boxGeometry args={[3.56, 0.05, 1.06]} />
        {m('#e8dcc0')}
      </mesh>
      {[-1.25, -0.45, 0.45, 1.25].map((x, i) => (
        <mesh key={x} position={[x, i === 1 || i === 2 ? 0.45 : 0.6, 0.255]}>
          <boxGeometry args={[i === 1 || i === 2 ? 0.32 : 0.36, i === 1 || i === 2 ? 0.62 : 0.32, 0.03]} />
          {m(i === 1 || i === 2 ? '#3b2618' : '#f2d98a', i === 1 || i === 2 ? {} : { emissive: new THREE.Color('#ffb347'), emissiveIntensity: glow * 1.2 })}
        </mesh>
      ))}
      {/* Hipped roof with deep eaves out over the platform. */}
      <mesh geometry={roof} position={[0, 1.2, 0.05]} castShadow>
        {m('#4a3b33')}
      </mesh>
      {/* Brackets under the eaves. */}
      {[-1.6, -0.55, 0.55, 1.6].map((x) => (
        <mesh key={x} position={[x, 0.82, 0.38]} rotation={[0.6, 0, 0]}>
          <boxGeometry args={[0.05, 0.05, 0.42]} />
          {m('#e8dcc0')}
        </mesh>
      ))}
      {/* Chimney and the name board on the end. */}
      <mesh position={[0.9, 1.5, -0.35]} castShadow>
        <boxGeometry args={[0.16, 0.42, 0.16]} />
        {m('#6a5446')}
      </mesh>
      <mesh position={[1.86, 0.85, -0.25]}>
        <boxGeometry args={[0.04, 0.16, 0.7]} />
        {m('#efe6d3')}
      </mesh>
    </group>
  );
}

/** A static Polyfork building (the general store, the post office) by asset key. */
function ModelAt({ assetKey, at, ghost, sceneRef, part }: { assetKey: string; at: Vec2; ghost: boolean; sceneRef?: SceneRef; part: 'store' | 'office' }) {
  const [model, setModel] = useState<LifeModel | null>(null);
  useEffect(() => {
    let alive = true;
    void loadLifeModel(assetKey).then((m) => alive && setModel(m));
    return () => {
      alive = false;
    };
  }, [assetKey]);
  const root = useMemo(() => {
    if (!model) return null;
    const r = makeActor(model).root;
    if (ghost)
      r.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.material = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false });
          mesh.castShadow = false;
        }
      });
    return r;
  }, [model, ghost]);
  if (!root) return null;
  // Facing the plaza.
  const rotation = Math.atan2(0 - at[0], 13.5 - at[1]);
  return (
    <group position={[at[0], groundHeight(at[0], at[1]) - 0.04, at[1]]} rotation={[0, rotation, 0]}>
      <Rising sceneRef={sceneRef} part={part}>
        <primitive object={root} />
      </Rising>
    </group>
  );
}

const show = (o: THREE.Object3D, on: boolean) => {
  o.visible = on;
};

/** The steam train: locomotive, tender and two carriages following the track, with smoke. */
function Train({ track, stationS, sceneRef }: { track: TrackPoint[]; stationS: number; sceneRef?: SceneRef }) {
  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  useEffect(() => {
    let alive = true;
    for (const k of ['train.loco', 'train.tender', 'train.carriage']) void loadLifeModel(k).then((m) => alive && setModels((p) => ({ ...p, [k]: m })));
    return () => {
      alive = false;
    };
  }, []);
  const cars = useMemo(() => {
    const keys = ['train.loco', 'train.tender', 'train.carriage', 'train.carriage'];
    // Half-lengths along the track (the manifest widths), front to back.
    const half = [1.7, 1.05, 2.3, 2.3];
    if (keys.some((k) => !models[k])) return [];
    let back = 0;
    return keys.map((k, i) => {
      const centre = back + half[i];
      back += half[i] * 2 + 0.12;
      return { actor: makeActor(models[k]!) as Actor, offset: centre };
    });
  }, [models]);
  const smoke = useRef<THREE.InstancedMesh>(null);
  const puffs = useRef(Array.from({ length: 14 }, (_, i) => ({ age: i * 0.35, x: 0, y: 0, z: 0 })));
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    if (!cars.length) return;
    const t = (state.controls as unknown as Controls)?.target;
    const close = !!t && state.camera.position.distanceTo(t) < ALLEY_DISTANCE * 1.6;
    // In the cutscene the first train rolls in on the cutscene's clock; otherwise the timetable.
    const scene = sceneRef?.current ?? null;
    const behind = scene === null ? 0 : cutsceneAt(scene).trainBehind;
    const front = scene === null ? trainFront(stationS, state.clock.elapsedTime) : { s: stationS - (behind ?? 0), moving: (behind ?? 0) > 0.01, speed: 0 };
    const hidden = scene !== null && behind === null;
    // Development only: where the train is relative to the station (screen checks time their shots).
    if (import.meta.env.DEV) (window as unknown as { __train?: { ds: number; moving: boolean } }).__train = { ds: front.s - stationS, moving: front.moving };
    let headX = 0;
    let headY = 0;
    let headZ = 0;
    let headH = 0;
    cars.forEach((c, i) => {
      const p = trackAt(track, front.s - c.offset);
      show(c.actor.root, close && !hidden);
      c.actor.root.position.set(p.x, p.y + 0.06, p.z);
      c.actor.root.rotation.set(0, p.heading, 0);
      if (i === 0) {
        headX = p.x;
        headY = p.y;
        headZ = p.z;
        headH = p.heading;
      }
    });
    // Smoke from the stack: puffs rise and drift, more of them while moving.
    if (!smoke.current) return;
    const m = new THREE.Matrix4();
    const stackX = headX + Math.sin(headH) * 1.1;
    const stackZ = headZ + Math.cos(headH) * 1.1;
    puffs.current.forEach((p, i) => {
      p.age += dt * (front.moving ? 1 : 0.55);
      if (p.age > 4.9) {
        p.age -= 4.9;
        p.x = stackX;
        p.y = headY + 1.35;
        p.z = stackZ;
      }
      const k = p.age / 4.9;
      const s = close && !hidden ? 0.14 + k * 0.42 : 0;
      m.compose(new THREE.Vector3(p.x + k * 0.8, p.y + k * 2.2, p.z + k * 0.4), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
      smoke.current!.setMatrixAt(i, m);
    });
    smoke.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      {cars.map((c, i) => (
        <primitive key={i} object={c.actor.root} />
      ))}
      <instancedMesh ref={smoke} args={[undefined, undefined, 14]}>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#cfcbc4" transparent opacity={0.55} depthWrite={false} flatShading />
      </instancedMesh>
    </group>
  );
}

/** Survey stakes along the line near the fort (the teaser before the railway arrives). */
function Stakes({ track }: { track: TrackPoint[] }) {
  const stakes = useMemo(() => track.filter((p, i) => i % 12 === 0 && Math.hypot(p.x, p.z) < 60 && !p.bridge), [track]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    stakes.forEach((p, i) => {
      m.makeTranslation(p.x, p.y + 0.15, p.z);
      ref.current?.setMatrixAt(i, m);
    });
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, [stakes]);
  return (
    <instancedMesh key={stakes.length} ref={ref} args={[undefined, undefined, stakes.length]}>
      <boxGeometry args={[0.05, 0.36, 0.05]} />
      <meshStandardMaterial color="#d8c08a" />
    </instancedMesh>
  );
}

/**
 * Everything of the Railway Era. `arrived`: the city is in the Railway Era (or later);
 * `teaser`: before that, the next era's silhouettes show.
 */
/** A landmark that rises out of the ground during the cutscene (`part` of cutsceneAt). */
function Rising({ sceneRef, part, children }: { sceneRef?: SceneRef; part: 'station' | 'store' | 'office'; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const t = sceneRef?.current ?? null;
    if (!ref.current) return;
    const k = t === null ? 1 : cutsceneAt(t)[part];
    ref.current.scale.set(1, Math.max(0.001, k), 1);
    ref.current.visible = k > 0.002;
  });
  return <group ref={ref}>{children}</group>;
}

/** The platform: low planks along the plaza's side of the rails, lying on the ground. */
function Platform({ station, snow }: { station: { x: number; z: number; rotation: number }; snow: number }) {
  const n = 11;
  const w = 8.2 / n;
  const colour = useMemo(() => new THREE.Color('#9a7852').lerp(new THREE.Color('#eef3f7'), snow * 0.45).getStyle(), [snow]);
  const out = STATION_OFF + PLATFORM_OFF;
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const k = (i - (n - 1) / 2) * w;
        const x = station.x + Math.sin(station.rotation) * out + Math.cos(station.rotation) * k;
        const z = station.z + Math.cos(station.rotation) * out - Math.sin(station.rotation) * k;
        return (
          <mesh key={i} position={[x, groundHeight(x, z) + 0.01, z]} rotation={[0, station.rotation, 0]} receiveShadow>
            <boxGeometry args={[w - 0.03, 0.06, 0.84]} />
            <meshStandardMaterial color={colour} flatShading roughness={0.95} />
          </mesh>
        );
      })}
    </group>
  );
}

export function Railway({ arrived, teaser, snow, glow, sceneRef }: { arrived: boolean; teaser: boolean; snow: number; glow: number; sceneRef?: SceneRef }) {
  const track = useMemo(() => sampleTrack(), []);
  const station = useMemo(() => stationSpot(track), [track]);
  if (!station || (!arrived && !teaser)) return null;
  const ghost = !arrived;
  return (
    <group>
      {arrived ? <Track track={track} snow={snow} sceneRef={sceneRef} stationS={station.s} /> : <Stakes track={track} />}
      {arrived && <Platform station={station} snow={snow} />}
      <group position={[station.x, groundHeight(station.x, station.z) - 0.02, station.z]} rotation={[0, station.rotation, 0]}>
        <Rising sceneRef={sceneRef} part="station">
          {/* The station (Polyfork country station, showcase tab 2); before the railway comes, the old one as a ghost. */}
          {ghost ? <StationModel ghost glow={glow} /> : <HouseInstances items={STATION_ITEM} glow={glow} snow={snow} />}
        </Rising>
      </group>
      {RAILWAY_LOTS.map((l, i) => (
        <ModelAt key={l.key} assetKey={l.key} at={l.at} ghost={ghost} sceneRef={sceneRef} part={i === 0 ? 'store' : 'office'} />
      ))}
      {/* The train stops with its carriages at the platform (the engine a little past the station). */}
      {arrived && <Train track={track} stationS={station.s + 5.5} sceneRef={sceneRef} />}
    </group>
  );
}

/**
 * Plank boardwalks along both sides of the town's streets near the plaza (Railway Era, §4.5), broken
 * where the street meets water or the plaza.
 */
export function Boardwalks({ roads }: { roads: DrawnRoad[] }) {
  const geos = useMemo(() => {
    const out: THREE.BufferGeometry[] = [];
    for (const r of roads) {
      if (r.key.endsWith('.path') || r.width < 1) continue;
      // Resample and keep the stretches in town.
      const pts: TrackPoint[] = [];
      for (let i = 1; i < r.points.length; i++) {
        const [ax, az] = r.points[i - 1];
        const [bx, bz] = r.points[i];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const n = Math.ceil(len / 0.5);
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * k) / n;
          const z = az + ((bz - az) * k) / n;
          pts.push({ x, y: groundHeight(x, z), z, dx: (bx - ax) / len, dz: (bz - az) / len, s: 0, bridge: false, under: 0 });
        }
      }
      const inTown = (p: TrackPoint) => {
        const d = Math.hypot(p.x - PLAZA[0], p.z - PLAZA[1]);
        return d > 5.2 && d < 26 && bankDistance(p.x, p.z) > 1;
      };
      for (const run of runs(pts, inTown)) {
        if (run.length < 4) continue;
        for (const side of [-1, 1]) out.push(ribbon(run, side * (r.width / 2 + 0.24), 0.32, 0.1, '#8a6a46'));
      }
    }
    return out;
  }, [roads]);
  return (
    <group>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g} receiveShadow>
          <meshStandardMaterial vertexColors flatShading roughness={0.9} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-8} />
        </mesh>
      ))}
    </group>
  );
}

