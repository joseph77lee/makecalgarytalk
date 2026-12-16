/**
 * Showcase tab: the map's people models at the sizes they are drawn on the map, a height ruler,
 * and the map's animals, wagon and canoe gathered in one row.
 */
import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { loadLifeModel, makeActor, type Actor, type LifeModel } from './lifeModels';
import { SCALE_CHECK_ANIMALS, SCALE_CHECK_ANIMALS_X, SCALE_CHECK_PEOPLE } from './scaleCheckShowcase';

const PERSON_GAP = 0.62;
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

export function ScaleCheckTab() {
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

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    for (const { actor } of actors) actor.update(dt);
  });

  return (
    <group>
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
