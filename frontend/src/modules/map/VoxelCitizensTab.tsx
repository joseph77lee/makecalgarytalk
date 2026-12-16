/**
 * Showcase tab: voxel citizens (the v1 style, with faces and 1875 clothes) in a row, with actions,
 * expressions and three viewing distances.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { buildVoxelCitizen, poseVoxelCitizen, setVoxelExpression, voxelGait, type VoxelAction, type VoxelExpression } from './voxelCitizen';
import { FORT_JOB_VOXELS, FORT_SUMMER_VOXELS } from './voxelCitizenRoster';

const SPACING = 0.72;
/** Walkers cross the stage and come round again from the other side. */
const LANE_HALF = 4.0;

export function VoxelCitizensTab({
  action,
  expression,
  onStats,
}: {
  action: VoxelAction;
  expression: VoxelExpression;
  onStats: (k: string, tris: number) => void;
}) {
  const people = useMemo(() => {
    const specs = [...FORT_SUMMER_VOXELS, ...FORT_JOB_VOXELS];
    return specs.map((spec, i) => {
      const c = buildVoxelCitizen(spec);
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
    onStats('voxel.citizen (avg)', Math.round(total / people.length));
    return () => people.forEach((p) => p.c.dispose());
  }, [people, onStats]);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const { action: act, expression: expr } = state.current;
    state.current.walked += dt;
    for (const p of people) {
      const c = p.c;
      poseVoxelCitizen(c, act, t + p.phase);
      const cycle = (t + p.phase * 3) % 4.2;
      setVoxelExpression(c, expr, cycle < 0.13 ? Math.sin((cycle / 0.13) * Math.PI) : 0);
      if (act === 'walk' || act === 'run') {
        // Across to +X at the gait's own pace (the feet keep up), wrapping round the lane.
        const x = p.home.x + state.current.walked * voxelGait(act).speed * c.voxel;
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
      {action === 'sit' &&
        people.map((p) => {
          const seat = 1.75 * p.c.voxel;
          return (
            <mesh key={`seat-${p.spec.id}`} position={[p.home.x, seat / 2, -0.5 * p.c.voxel]} castShadow receiveShadow>
              <boxGeometry args={[3.6 * p.c.voxel, seat, 2.4 * p.c.voxel]} />
              <meshStandardMaterial color="#8a6a48" roughness={0.9} flatShading />
            </mesh>
          );
        })}
      <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[4.2, 40]} />
        <meshStandardMaterial color="#d9d2c4" roughness={0.95} />
      </mesh>
    </group>
  );
}
