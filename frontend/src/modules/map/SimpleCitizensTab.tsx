/**
 * Showcase tab: the simple citizens (code-built, real proportions, small faces) in a row, with
 * actions, expressions and three viewing distances, to judge them near and as they read on the map.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  buildSimpleCitizen,
  gaitOf,
  poseSimpleCitizen,
  setCitizenExpression,
  type CitizenAction,
  type CitizenExpression,
} from './simpleCitizen';
import { FORT_JOB_CITIZENS, FORT_SUMMER_CITIZENS } from './simpleCitizenRoster';

const SPACING = 0.78;
/** Walkers cross the stage and come round again from the other side. */
const LANE_HALF = 4.2;

export function SimpleCitizensTab({
  action,
  expression,
  onStats,
}: {
  action: CitizenAction;
  expression: CitizenExpression;
  onStats: (k: string, tris: number) => void;
}) {
  const people = useMemo(() => {
    const specs = [...FORT_SUMMER_CITIZENS, ...FORT_JOB_CITIZENS];
    return specs.map((spec, i) => {
      const c = buildSimpleCitizen(spec);
      const home = new THREE.Vector3((i - (specs.length - 1) / 2) * SPACING, 0, 0);
      c.root.position.copy(home);
      return { spec, c, home, phase: i * 0.37 };
    });
  }, []);
  const state = useRef({ action, expression, walked: 0 });

  useEffect(() => {
    state.current.action = action;
    state.current.walked = 0;
  }, [action]);
  useEffect(() => {
    state.current.expression = expression;
  }, [expression]);

  useEffect(() => {
    const total = people.reduce((s, p) => s + p.c.triangles, 0);
    onStats('simple.citizen (avg)', Math.round(total / people.length));
    return () => people.forEach((p) => p.c.dispose());
  }, [people, onStats]);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const { action: act, expression: expr } = state.current;
    state.current.walked += dt;
    for (const p of people) {
      const c = p.c;
      poseSimpleCitizen(c, act, t + p.phase);
      // Blink every few seconds, each person on their own beat.
      const cycle = (t + p.phase * 3) % 4.2;
      setCitizenExpression(c, expr, cycle < 0.13 ? Math.sin((cycle / 0.13) * Math.PI) : 0);
      if (act === 'walk' || act === 'run') {
        // Walk across to +X at the gait's own speed (no foot slide), wrapping round the lane.
        const { speed } = gaitOf(c.dims, act);
        const x = p.home.x + state.current.walked * speed * c.scale;
        const span = LANE_HALF * 2;
        c.root.position.set((((x + LANE_HALF) % span) + span) % span - LANE_HALF, 0, p.home.z);
        c.root.rotation.set(0, Math.PI / 2, 0);
      } else {
        c.root.position.copy(p.home);
        c.root.rotation.set(0, 0, 0);
      }
    }
  });

  return (
    <group>
      {people.map((p) => (
        <primitive key={p.spec.id} object={p.c.root} />
      ))}
      {/* Seats for the Sit action. */}
      {action === 'sit' &&
        people.map((p) => {
          const seat = (p.c.dims.ankle + p.c.dims.shin) * p.c.scale;
          return (
            <mesh key={`seat-${p.spec.id}`} position={[p.home.x, seat / 2, -0.06]} castShadow receiveShadow>
              <boxGeometry args={[0.32, seat, 0.24]} />
              <meshStandardMaterial color="#8a6a48" roughness={0.9} flatShading />
            </mesh>
          );
        })}
      <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[4.4, 40]} />
        <meshStandardMaterial color="#d9d2c4" roughness={0.95} />
      </mesh>
    </group>
  );
}
