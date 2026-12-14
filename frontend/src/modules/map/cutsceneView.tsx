/**
 * Plays the Railway Era's arrival cutscene in the map's own scene (requirement v2.5 §5.3): runs the
 * cutscene clock (`sceneRef`, read by railway.tsx to lay the track, raise the landmarks and bring
 * in the first train), moves the camera from the town to the train and back, and sets off fireworks
 * over the plaza at the end. The player's camera controls are off while it plays.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CUTSCENE_SECONDS, cutsceneAt } from './cutscene';
import { sampleTrack, stationSpot, trackAt } from './railwayLine';
import type { SceneRef } from './railway';
import { PLAZA } from './cityData';

type Controls = { target: THREE.Vector3; enabled: boolean; update?: () => void } | null;

const BURSTS = [14, 14.5, 15.1, 15.6, 16.2, 16.8, 17.3];
const PER_BURST = 36;
const COLOURS = ['#ffd36b', '#ff7a59', '#8fd3ff', '#f4f4f4', '#b6ff8a', '#ff9be0', '#ffd36b'];

const setEnabled = (c: Controls, on: boolean) => {
  if (c) c.enabled = on;
};

export function CutsceneDirector({ sceneRef, onEnd }: { sceneRef: SceneRef; onEnd: () => void }) {
  const { camera, controls } = useThree();
  const track = useMemo(() => sampleTrack(), []);
  const station = useMemo(() => stationSpot(track), [track]);
  const clock = useRef(0);
  const ended = useRef(false);
  const fireworks = useRef<THREE.InstancedMesh>(null);
  // Each burst: where it opens and its particles' directions (fixed, so every replay looks the same).
  const bursts = useMemo(
    () =>
      BURSTS.map((t, b) => ({
        t,
        at: new THREE.Vector3(PLAZA[0] + Math.sin(b * 2.1) * 5, 9 + (b % 3) * 1.2, PLAZA[1] - 2 + Math.cos(b * 1.7) * 4),
        dirs: Array.from({ length: PER_BURST }, (_, i) => {
          const a = (i / PER_BURST) * Math.PI * 2;
          const up = Math.sin(i * 1.7 + b) * 0.8;
          return new THREE.Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up)).multiplyScalar(3.2);
        }),
        colour: new THREE.Color(COLOURS[b % COLOURS.length]),
      })),
    [],
  );
  useEffect(() => {
    const c = controls as unknown as Controls;
    setEnabled(c, false);
    sceneRef.current = 0;
    return () => {
      setEnabled(c, true);
      sceneRef.current = null;
    };
  }, [controls, sceneRef]);
  useEffect(() => {
    // Colours per particle (set once).
    const mesh = fireworks.current;
    if (!mesh) return;
    bursts.forEach((b, j) => b.dirs.forEach((_, i) => mesh.setColorAt(j * PER_BURST + i, b.colour)));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [bursts]);
  const want = useMemo(() => ({ target: new THREE.Vector3(), eye: new THREE.Vector3() }), []);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    if (ended.current || !station) return;
    clock.current += dt;
    const t = clock.current;
    sceneRef.current = t;
    const f = cutsceneAt(t);
    // Camera: over the town (slowly circling), then alongside the arriving train.
    if (f.focus === 'train' && f.trainBehind !== null) {
      const p = trackAt(track, station.s + 5.5 - f.trainBehind);
      want.target.set(p.x, p.y, p.z);
      want.eye.set(p.x + Math.sin(p.heading + 1.9) * 16, p.y + 9, p.z + Math.cos(p.heading + 1.9) * 16);
    } else {
      const cx = (station.x + PLAZA[0]) / 2 + 2;
      const cz = (station.z + PLAZA[1]) / 2;
      const a = 0.75 + t * 0.045;
      want.target.set(cx, 0.5, cz);
      want.eye.set(cx + Math.sin(a) * 30, 20, cz + Math.cos(a) * 30);
    }
    const c = controls as unknown as Controls;
    const k = Math.min(1, dt * (t < 1 ? 4 : 1.6));
    if (c) c.target.lerp(want.target, k);
    camera.position.lerp(want.eye, k);
    camera.lookAt(c ? c.target : want.target);
    // Fireworks.
    const mesh = fireworks.current;
    if (mesh) {
      const m = new THREE.Matrix4();
      const v = new THREE.Vector3();
      bursts.forEach((b, j) => {
        const age = t - b.t;
        const live = age > 0 && age < 1.8;
        b.dirs.forEach((d, i) => {
          const s = live ? 0.3 * (1 - age / 1.8) + 0.08 : 0;
          v.copy(b.at).addScaledVector(d, age).add(new THREE.Vector3(0, -1.6 * age * age, 0));
          m.compose(v, new THREE.Quaternion(), new THREE.Vector3(s, s, s));
          mesh.setMatrixAt(j * PER_BURST + i, m);
        });
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (t >= CUTSCENE_SECONDS) {
      ended.current = true;
      sceneRef.current = null;
      onEnd();
    }
  });
  return (
    <instancedMesh ref={fireworks} args={[undefined, undefined, BURSTS.length * PER_BURST]} frustumCulled={false}>
      <icosahedronGeometry args={[1, 0]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}
