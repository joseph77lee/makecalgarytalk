/**
 * Development only (`?lookbook=1`): every house model as the map draws it (same preparation and
 * material), Lv1 → Lv8 (the second models of Lv5–7 in a row in front), with dials in the URL: `&glow=2` (night windows), `&snow=1`, `&paint=1`
 * (resident colour on roofs from Lv3). The arrow in front of each house marks its front (+z),
 * which faces the fort or the village square on the map.
 */
import { useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { MapControls } from '@react-three/drei';
import { VARIANT_LEVELS, houseKey } from './houseAssets';
import { HouseInstances, type HouseInstance } from './houseInstances';

const GAP = 6.2;

export function Lookbook() {
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const glow = Number(q.get('glow') ?? 0);
  const snow = Number(q.get('snow') ?? 0);
  const paint = q.has('paint');
  const items = useMemo<HouseInstance[]>(
    () =>
      [
        ...Array.from({ length: 8 }, (_, i) => ({
          id: `lv${i + 1}`,
          key: houseKey('fort', i + 1),
          x: (i - 3.5) * GAP,
          y: 0,
          z: 0,
          rotation: 0,
          colour: paint && i >= 2 ? '#b5322a' : null,
        })),
        ...[...VARIANT_LEVELS].map((lv) => ({
          id: `lv${lv}b`,
          key: `${houseKey('fort', lv)}.b`,
          x: (lv - 4.5) * GAP,
          y: 0,
          z: 8,
          rotation: 0,
          colour: paint ? '#b5322a' : null,
        })),
      ],
    [paint],
  );
  const [night] = useState(glow > 0);
  useEffect(() => {
    document.body.style.background = night ? '#0a1530' : '#d8ecf7';
  }, [night]);
  return (
    <div className="fixed inset-0">
      <Canvas shadows camera={{ position: [0, 16, 26], fov: 42 }}>
        <hemisphereLight args={['#bfe0ff', '#6d5a42', night ? 0.5 : 1.15]} />
        <directionalLight position={[20, 40, 30]} intensity={night ? 0.6 : 2.7} castShadow shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[120, 60]} />
          <meshStandardMaterial color={snow ? '#e8eef2' : '#8db35a'} flatShading />
        </mesh>
        {items.map((h) => (
          <mesh key={h.id} position={[h.x, 0.05, 2.6]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.3, 0.6, 3]} />
            <meshBasicMaterial color="#c23b2c" />
          </mesh>
        ))}
        <HouseInstances items={items} glow={glow} snow={snow} />
        <MapControls makeDefault target={[0, 0, 0]} />
      </Canvas>
      <div className="pointer-events-none fixed left-2 top-2 rounded-xl bg-panel/90 p-2 text-xs">
        <p className="font-bold">Fort Era houses Lv1 → Lv8 (as the map draws them) · front row: second models of Lv5–7</p>
        <p className="text-muted">URL dials: &amp;glow=2 &amp;snow=1 &amp;paint=1 · red arrow = front</p>
      </div>
    </div>
  );
}
