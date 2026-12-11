/**
 * Code-built community buildings by catalogue key (asset keys `building.<key>`, requirement.md
 * v2.1 §19.5), and the scaffold of a building under construction. Polyfork or landmark models can
 * replace any key later without touching game logic.
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { isBuildingKey, SPECS, STONE, WHITE, RED } from './buildingSpecs';
import { PALETTE, prismGeometry } from './modelKit';

function Mat({ color, emissive, intensity = 0 }: { color: string; emissive?: string; intensity?: number }) {
  return <meshStandardMaterial color={color} flatShading roughness={0.9} emissive={emissive ?? '#000000'} emissiveIntensity={intensity} />;
}

/** A finished building (asset key `building.<key>`). */
export function BuildingModel({ buildingKey, glow, snow }: { buildingKey: string; glow: number; snow: number }) {
  const spec = isBuildingKey(buildingKey) ? SPECS[buildingKey] : SPECS.general_store;
  const { w, d, h, wall, extra } = spec;
  const roofColour = useMemo(() => new THREE.Color(spec.roof).lerp(new THREE.Color('#eef3f7'), snow * 0.9).getStyle(), [spec.roof, snow]);
  const roof = useMemo(() => prismGeometry(w + 0.3, d + 0.3, Math.max(0.6, d * 0.45)), [w, d]);

  if (extra === 'gazebo' || extra === 'rink') {
    return (
      <group>
        <mesh position={[0, h / 2, 0]} receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <Mat color={wall} />
        </mesh>
        {extra === 'gazebo' ? (
          <group position={[0, h, 0]}>
            {[[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]].map(([x, z]) => (
              <mesh key={`${x}${z}`} position={[x, 0.8, z]}>
                <cylinderGeometry args={[0.07, 0.07, 1.6, 5]} />
                <Mat color={WHITE} />
              </mesh>
            ))}
            <mesh position={[0, 1.9, 0]} castShadow>
              <coneGeometry args={[1.5, 0.9, 8]} />
              <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
            </mesh>
          </group>
        ) : (
          [-1, 1].map((s) => (
            <mesh key={s} position={[0, h + 0.15, (s * d) / 2]}>
              <boxGeometry args={[w, 0.3, 0.08]} />
              <Mat color={WHITE} />
            </mesh>
          ))
        )}
      </group>
    );
  }
  if (extra === 'well') {
    return (
      <group>
        <mesh position={[0, 0.35, 0]} castShadow>
          <cylinderGeometry args={[0.7, 0.75, 0.7, 8]} />
          <Mat color={wall} />
        </mesh>
        <mesh position={[0, 1.5, 0]} castShadow>
          <coneGeometry args={[1, 0.6, 4]} />
          <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
        </mesh>
        {[-0.6, 0.6].map((x) => (
          <mesh key={x} position={[x, 0.9, 0]}>
            <boxGeometry args={[0.1, 1.1, 0.1]} />
            <Mat color={PALETTE.dark} />
          </mesh>
        ))}
      </group>
    );
  }
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <Mat color={wall} />
      </mesh>
      {extra !== 'tower' && (
        <mesh geometry={roof} position={[0, h, 0]} castShadow>
          <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
        </mesh>
      )}
      <mesh position={[0, 0.5, d / 2 + 0.03]}>
        <boxGeometry args={[0.6, 1, 0.05]} />
        <Mat color={PALETTE.dark} />
      </mesh>
      {h > 1.2 &&
        [-w * 0.3, w * 0.3].map((x) => (
          <mesh key={x} position={[x, Math.min(h - 0.5, 1.3), d / 2 + 0.03]}>
            <boxGeometry args={[0.45, 0.4, 0.05]} />
            <Mat color={PALETTE.window} emissive="#ffc46b" intensity={glow} />
          </mesh>
        ))}
      {extra === 'chimney' && (
        <mesh position={[w * 0.3, h + d * 0.4, 0]} castShadow>
          <boxGeometry args={[0.4, 1, 0.4]} />
          <Mat color={STONE} />
        </mesh>
      )}
      {extra === 'false_front' && (
        <mesh position={[0, h + 0.35, d / 2 + 0.05]} castShadow>
          <boxGeometry args={[w, 0.9, 0.1]} />
          <Mat color={wall} />
        </mesh>
      )}
      {extra === 'awning' && (
        <mesh position={[0, 1.2, d / 2 + 0.45]} rotation={[0.35, 0, 0]}>
          <boxGeometry args={[w * 0.9, 0.06, 0.9]} />
          <Mat color={RED} />
        </mesh>
      )}
      {extra === 'bell' && (
        <group position={[0, h + d * 0.45, 0]}>
          <mesh position={[0, 0.4, 0]}>
            <boxGeometry args={[0.7, 0.8, 0.7]} />
            <Mat color={WHITE} />
          </mesh>
          <mesh position={[0, 1, 0]}>
            <coneGeometry args={[0.6, 0.6, 4]} />
            <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
          </mesh>
        </group>
      )}
      {extra === 'tower' && (
        <mesh position={[0, h + 0.5, 0]} castShadow>
          <coneGeometry args={[w * 0.8, 1.2, 4]} />
          <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
        </mesh>
      )}
      {extra === 'pier' && (
        <mesh position={[0, 0.15, d / 2 + 1]}>
          <boxGeometry args={[1, 0.15, 2]} />
          <Mat color={PALETTE.log} />
        </mesh>
      )}
    </group>
  );
}

/** A building under construction: a frame that rises with progress (0–1). */
export function ScaffoldModel({ progress }: { progress: number }) {
  const h = 0.4 + Math.max(0, Math.min(1, progress)) * 2.2;
  const posts: [number, number][] = [[-1.3, -1.1], [1.3, -1.1], [-1.3, 1.1], [1.3, 1.1]];
  return (
    <group>
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <boxGeometry args={[3.2, 0.12, 2.8]} />
        <Mat color={STONE} />
      </mesh>
      {posts.map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x, h / 2, z]}>
          <boxGeometry args={[0.12, h, 0.12]} />
          <Mat color={PALETTE.log} />
        </mesh>
      ))}
      {[-1.1, 1.1].map((z) => (
        <mesh key={z} position={[0, h, z]}>
          <boxGeometry args={[2.7, 0.1, 0.1]} />
          <Mat color={PALETTE.log} />
        </mesh>
      ))}
      <mesh position={[0.9, 0.3, 0.2]}>
        <boxGeometry args={[0.8, 0.5, 0.6]} />
        <Mat color={PALETTE.canvas} />
      </mesh>
    </group>
  );
}
