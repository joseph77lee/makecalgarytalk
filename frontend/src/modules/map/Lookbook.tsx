/**
 * Development only (`?lookbook=1`): the house looks side by side under the map's lighting, so the
 * operator can pick one (PLAN M7A). Row 1: the current models. Row 2: the detailed code-built kit.
 * Row 3: Polyfork free models, loaded straight from the Polyfork CDN for this preview only.
 */
import { Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { MapControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { buildHouse } from './houseKit';
import { HouseModel } from './models';

const LEVEL_NAMES = ['Tent', 'Cabin', 'Painted cabin', 'Cottage', 'Two-storey', 'Farmhouse', 'Brick house', 'Landmark'];
const POLYFORK: string[] = [
  'canvas-wall-tent-de8a04',
  'log-cabin-4fac3b',
  'porch-log-cabin-d2f3ef',
  'gabled-farmhouse-c7534f',
  'farmhouse-0c3d8a',
  'larger-detached-house-006295',
  'stone-farmhouse-billet-2dbbf2',
  'haunted-victorian-house-886931',
];
const GAP = 6.2;
const COLOUR = '#3f6fa0';

function KitHouse({ level }: { level: number }) {
  const g = useMemo(() => buildHouse(level, level >= 3 ? COLOUR : null), [level]);
  return (
    <group>
      <mesh geometry={g.body} castShadow receiveShadow>
        <meshStandardMaterial vertexColors flatShading roughness={0.9} />
      </mesh>
      <mesh geometry={g.roof} castShadow>
        <meshStandardMaterial color="#5a4433" flatShading roughness={0.9} />
      </mesh>
      <mesh geometry={g.windows}>
        <meshStandardMaterial color="#2b2116" emissive="#ffc46b" emissiveIntensity={0.3} flatShading />
      </mesh>
    </group>
  );
}

function PolyforkHouse({ id, width }: { id: string; width: number }) {
  const { scene } = useGLTF(`https://polyfork.dev/cdn/${id}.glb`);
  const fitted = useMemo(() => {
    const s = scene.clone(true);
    const size = new THREE.Box3().setFromObject(s).getSize(new THREE.Vector3());
    s.scale.setScalar(width / Math.max(size.x, size.z));
    s.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    return s;
  }, [scene, width]);
  return <primitive object={fitted} />;
}

export function Lookbook() {
  const widths = useMemo(() => Array.from({ length: 8 }, (_, i) => buildHouse(i + 1, null).size.w * 1.05), []);
  return (
    <div className="fixed inset-0 bg-[#d8ecf7]">
      <Canvas shadows camera={{ position: [0, 34, 40], fov: 42 }}>
        <hemisphereLight args={['#bfe0ff', '#6d5a42', 1.15]} />
        <directionalLight position={[30, 60, 30]} intensity={2.7} color="#fff1dc" castShadow shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[120, 60]} />
          <meshStandardMaterial color="#8db35a" flatShading />
        </mesh>
        {Array.from({ length: 8 }, (_, i) => {
          const x = (i - 3.5) * GAP;
          return (
            <group key={i}>
              <group position={[x, 0, -GAP]}>
                <HouseModel level={i + 1} colour={i >= 2 ? 'blue' : null} dormant={false} lanterns={0} glow={0} snow={0} />
              </group>
              <group position={[x, 0, 0]}>
                <KitHouse level={i + 1} />
              </group>
              <group position={[x, 0, GAP]}>
                <Suspense fallback={null}>
                  <PolyforkHouse id={POLYFORK[i]} width={widths[i]} />
                </Suspense>
              </group>
            </group>
          );
        })}
        <MapControls makeDefault target={[0, 0, 0]} />
      </Canvas>
      <div className="pointer-events-none fixed left-2 top-2 space-y-1 rounded-xl bg-panel/90 p-2 text-xs">
        <p className="font-bold">House looks (Lv1 → Lv8, left to right)</p>
        <p>Back row: current · Middle row: A, detailed code-built · Front row: B, Polyfork free models</p>
        <p className="text-muted">{LEVEL_NAMES.join(' · ')}</p>
      </div>
    </div>
  );
}
