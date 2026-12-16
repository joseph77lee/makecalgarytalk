/**
 * Showcase tab: the map's people models and the voxel citizens side by side at the sizes they are
 * drawn on the map, a height ruler, and the map's animals, wagon and canoe gathered in one row.
 */
import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { loadLifeModel, makeActor, type Actor, type LifeModel } from './lifeModels';
import { SCALE_CHECK_ANIMALS, SCALE_CHECK_ANIMALS_X, SCALE_CHECK_PEOPLE } from './scaleCheckShowcase';
import { VOXEL_AGE_SCALE, buildVoxelCitizen, poseVoxelCitizen, setVoxelExpression } from './voxelCitizen';
import { VOXEL_MAP_HEIGHT } from './voxelPeople';
import { FORT_JOB_VOXELS, FORT_SUMMER_VOXELS } from './voxelCitizenRoster';

/** A child's body scale on the map (npcSim: 0.62–0.70); adults and elders are about 1. */
const MAP_CHILD_SCALE = 0.66;
const PERSON_GAP = 0.62;
const ROW_VOXEL = 0.9;
const ROW_MODELS = 0;

function idleClip(model: LifeModel): string | null {
  const names = model.clips.map((c) => c.name);
  return names.find((n) => /idle/i.test(n)) ?? names.find((n) => /walk/i.test(n)) ?? names[0] ?? null;
}

/** Ruler: a post with a band every 0.25 units (alternating dark and light), 1.5 units tall. */
function Ruler({ x }: { x: number }) {
  const bands = Array.from({ length: 6 }, (_, i) => i);
  return (
    <group position={[x, 0, 0.5]}>
      {bands.map((i) => (
        <mesh key={i} position={[0, 0.125 + i * 0.25, 0]} castShadow>
          <boxGeometry args={[0.05, 0.25, 0.05]} />
          <meshStandardMaterial color={i % 2 ? '#f2ede4' : '#2a2d36'} />
        </mesh>
      ))}
      {/* A tick at each whole unit. */}
      <mesh position={[0.06, 1.0, 0]}>
        <boxGeometry args={[0.12, 0.012, 0.012]} />
        <meshStandardMaterial color="#c0392b" />
      </mesh>
    </group>
  );
}

export function ScaleCheckTab({ onStats }: { onStats: (k: string, tris: number) => void }) {
  // Voxel citizens at the map's size: adults and elders VOXEL_MAP_HEIGHT, children by the map's child scale.
  const voxels = useMemo(() => {
    const specs = [...FORT_SUMMER_VOXELS, ...FORT_JOB_VOXELS];
    return specs.map((spec, i) => {
      const target = VOXEL_MAP_HEIGHT * (spec.age === 'child' ? MAP_CHILD_SCALE : 1);
      const c = buildVoxelCitizen(spec, target / VOXEL_AGE_SCALE[spec.age]);
      // Half a gap off the row behind, so each map model shows between two voxel citizens.
      c.root.position.set((i - (specs.length - 1) / 2) * PERSON_GAP + PERSON_GAP / 2, 0, ROW_VOXEL);
      return c;
    });
  }, []);
  useEffect(() => () => voxels.forEach((c) => c.dispose()), [voxels]);

  const [models, setModels] = useState<Record<string, LifeModel | null>>({});
  useEffect(() => {
    let alive = true;
    for (const k of [...SCALE_CHECK_PEOPLE, ...SCALE_CHECK_ANIMALS]) void loadLifeModel(k).then((m) => alive && setModels((p) => ({ ...p, [k]: m })));
    return () => {
      alive = false;
    };
  }, []);

  // One actor per model, placed in its row; animals spaced by their own widths.
  const actors = useMemo(() => {
    const out: { key: string; actor: Actor }[] = [];
    SCALE_CHECK_PEOPLE.forEach((k, i) => {
      const m = models[k];
      if (!m) return;
      const a = makeActor(m);
      a.root.position.set((i - (SCALE_CHECK_PEOPLE.length - 1) / 2) * PERSON_GAP, 0, ROW_MODELS);
      const clip = idleClip(m);
      if (clip) a.play(clip);
      out.push({ key: k, actor: a });
    });
    const sizes = SCALE_CHECK_ANIMALS.map((k) => {
      const m = models[k];
      return m ? new THREE.Box3().setFromObject(m.scene).getSize(new THREE.Vector3()).x : 0;
    });
    const total = sizes.reduce((s, w) => s + w + 0.35, 0);
    let x = SCALE_CHECK_ANIMALS_X - total / 2;
    SCALE_CHECK_ANIMALS.forEach((k, i) => {
      const m = models[k];
      x += (sizes[i] + 0.35) / 2;
      if (m) {
        const a = makeActor(m);
        a.root.position.set(x, 0, 0);
        const clip = idleClip(m);
        if (clip) a.play(clip);
        out.push({ key: k, actor: a });
      }
      x += (sizes[i] + 0.35) / 2;
    });
    return out;
  }, [models]);

  useEffect(() => {
    onStats('voxel.citizen (avg)', Math.round(voxels.reduce((s, c) => s + c.triangles, 0) / voxels.length));
  }, [voxels, onStats]);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    voxels.forEach((c, i) => {
      poseVoxelCitizen(c, 'idle', t + i * 0.4);
      setVoxelExpression(c, 'neutral', 0);
    });
    for (const { actor } of actors) actor.update(dt);
  });

  return (
    <group>
      {voxels.map((c) => (
        <primitive key={c.spec.id} object={c.root} />
      ))}
      {actors.map(({ key, actor }) => (
        <primitive key={key} object={actor.root} />
      ))}
      <Ruler x={-((SCALE_CHECK_PEOPLE.length - 1) / 2) * PERSON_GAP - 0.6} />
      <Ruler x={SCALE_CHECK_ANIMALS_X - 5.6} />
      <mesh position={[4.6, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[22, 4.5]} />
        <meshStandardMaterial color="#d9d2c4" roughness={0.95} />
      </mesh>
    </group>
  );
}
