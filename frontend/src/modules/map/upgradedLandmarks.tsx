/**
 * Upgraded custom 3D landmarks & low-poly LOD stand-ins for Visual Showcase review (`?showcase=1`).
 * Once approved by the operator, these replace the current code-built versions on the live map.
 *
 * Design goals:
 * - Match the detail density and flat-shaded warmth of the Polyfork models next to them.
 * - Stay strictly within mobile draw-call and triangle budgets (instanced palisades, merged/shared mats).
 * - Support season snow cover and dusk/night window + lantern glow consistently.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { lifeLink } from './lifeLink';
import { PALETTE, prismGeometry } from './modelKit';
import { WavingFlag } from './models';

const SNOW = new THREE.Color('#eef3f7');

function snowMix(hex: string, snow: number, factor = 0.88): string {
  return new THREE.Color(hex).lerp(SNOW, Math.min(1, Math.max(0, snow)) * factor).getStyle();
}

function Mat({
  color,
  emissive,
  intensity = 0,
  roughness = 0.9,
}: {
  color: string;
  emissive?: string;
  intensity?: number;
  roughness?: number;
}) {
  return (
    <meshStandardMaterial
      color={color}
      flatShading
      roughness={roughness}
      emissive={emissive ?? '#000000'}
      emissiveIntensity={intensity}
    />
  );
}

/**
 * Upgraded custom Fort Calgary (1875 NWMP post):
 * - Instanced log palisade with horizontal timber tie-rails and snow-dusted tips
 * - Overhanging frontier blockhouse corner towers with timber framing, brackets, glowing lookout windows & snow hip roofs
 * - Timber gatehouse archway with open double gates and a warm gate lantern
 * - Detailed interior barracks & commandant cabin with porch, chimneys, glowing windows & snow roofs
 * - Central stone-ring courtyard campfire with gentle warm flicker at dusk/night
 */
export function FortModelV2({ snow, glow }: { snow: number; glow: number }) {
  const logs = useRef<THREE.InstancedMesh>(null);
  const tips = useRef<THREE.InstancedMesh>(null);
  const fireRef = useRef<THREE.Mesh>(null);

  const points = useMemo(() => {
    const pts: [number, number][] = [];
    const side = (ax: number, az: number, bx: number, bz: number, gate: boolean) => {
      const n = Math.round(Math.hypot(bx - ax, bz - az) / 0.36);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        if (gate && Math.abs(x) < 1.15) continue;
        // Leave room for corner blockhouses
        if (Math.abs(x + 4.5) < 0.95 && Math.abs(z + 4.5) < 0.95) continue;
        if (Math.abs(x - 4.5) < 0.95 && Math.abs(z - 4.5) < 0.95) continue;
        pts.push([x, z]);
      }
    };
    side(-4.5, -4.5, 4.5, -4.5, false);
    side(4.5, -4.5, 4.5, 4.5, false);
    side(4.5, 4.5, -4.5, 4.5, true);
    side(-4.5, 4.5, -4.5, -4.5, false);
    return pts;
  }, []);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    points.forEach(([x, z], i) => {
      const hh = 2.15 + (Math.abs(Math.sin(x * 12.9 + z * 78.2)) % 1) * 0.28;
      m.compose(pos.set(x, hh / 2, z), q.identity(), sc.set(1, hh / 2.2, 1));
      logs.current?.setMatrixAt(i, m);
      m.compose(pos.set(x, hh + 0.19, z), q.identity(), sc.set(1, 1, 1));
      tips.current?.setMatrixAt(i, m);
    });
    if (logs.current) logs.current.instanceMatrix.needsUpdate = true;
    if (tips.current) tips.current.instanceMatrix.needsUpdate = true;
  }, [points]);

  useFrame(({ clock }) => {
    if (!fireRef.current) return;
    const t = clock.elapsedTime;
    const pulse = 0.92 + Math.sin(t * 7.3) * 0.08 + Math.sin(t * 13.1) * 0.04;
    fireRef.current.scale.set(pulse, 0.85 + Math.sin(t * 9.7) * 0.18, pulse);
  });

  const logCol = useMemo(() => snowMix('#8b623f', snow, 0.14), [snow]);
  const trimCol = useMemo(() => snowMix('#5c3e26', snow, 0.12), [snow]);
  const tipCol = useMemo(() => snowMix('#9a7048', snow, 0.58), [snow]);
  const roofCol = useMemo(() => snowMix('#523a29', snow, 0.88), [snow]);
  const stoneCol = useMemo(() => snowMix('#8c867c', snow, 0.45), [snow]);
  const groundCol = useMemo(() => snowMix('#bca27e', snow, 0.82), [snow]);

  const barracksRoof = useMemo(() => prismGeometry(3.8, 2.3, 1.05), []);
  const cabinRoof = useMemo(() => prismGeometry(2.8, 2.0, 0.9), []);
  const gateRoof = useMemo(() => prismGeometry(2.8, 1.0, 0.55), []);

  return (
    <group>
      {/* Packed dirt parade ground inside the fort */}
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <boxGeometry args={[8.6, 0.06, 8.6]} />
        <Mat color={groundCol} />
      </mesh>

      {/* Instanced palisade logs & snow-dusted tips */}
      <instancedMesh ref={logs} args={[undefined, undefined, points.length]} castShadow receiveShadow>
        <cylinderGeometry args={[0.17, 0.19, 2.2, 6]} />
        <Mat color={logCol} />
      </instancedMesh>
      <instancedMesh ref={tips} args={[undefined, undefined, points.length]} castShadow>
        <coneGeometry args={[0.17, 0.38, 6]} />
        <Mat color={tipCol} />
      </instancedMesh>

      {/* Horizontal timber tie-beams along the palisade walls */}
      {[
        { pos: [0, 1.55, -4.5] as [number, number, number], size: [8.8, 0.16, 0.44] as [number, number, number] },
        { pos: [4.5, 1.55, 0] as [number, number, number], size: [0.44, 0.16, 8.8] as [number, number, number] },
        { pos: [-4.5, 1.55, 0] as [number, number, number], size: [0.44, 0.16, 8.8] as [number, number, number] },
        { pos: [-2.85, 1.55, 4.5] as [number, number, number], size: [3.2, 0.16, 0.44] as [number, number, number] },
        { pos: [2.85, 1.55, 4.5] as [number, number, number], size: [3.2, 0.16, 0.44] as [number, number, number] },
      ].map((b, i) => (
        <mesh key={i} position={b.pos} castShadow>
          <boxGeometry args={b.size} />
          <Mat color={trimCol} />
        </mesh>
      ))}

      {/* South Gatehouse Archway + Open Double Gates + Warm Lantern */}
      <group position={[0, 0, 4.5]}>
        {[-1.15, 1.15].map((x) => (
          <mesh key={x} position={[x, 1.5, 0]} castShadow>
            <boxGeometry args={[0.32, 3.0, 0.38]} />
            <Mat color={trimCol} />
          </mesh>
        ))}
        {/* Overhead lintel & gabled gate cap */}
        <mesh position={[0, 2.88, 0]} castShadow>
          <boxGeometry args={[2.75, 0.28, 0.48]} />
          <Mat color={trimCol} />
        </mesh>
        <mesh geometry={gateRoof} position={[0, 3.02, 0]} castShadow>
          <Mat color={roofCol} />
        </mesh>
        {/* Cream fort nameplate sign */}
        <mesh position={[0, 2.88, 0.26]}>
          <boxGeometry args={[1.6, 0.2, 0.04]} />
          <Mat color="#efe4cc" />
        </mesh>
        {/* Open double timber gates swung inward */}
        <mesh position={[-0.95, 1.0, -0.42]} rotation={[0, 0.85, 0]} castShadow>
          <boxGeometry args={[0.92, 1.9, 0.12]} />
          <Mat color="#6d4a2d" />
        </mesh>
        <mesh position={[0.95, 1.0, -0.42]} rotation={[0, -0.85, 0]} castShadow>
          <boxGeometry args={[0.92, 1.9, 0.12]} />
          <Mat color="#6d4a2d" />
        </mesh>
        {/* Gate lantern */}
        <mesh position={[0, 2.58, 0.25]}>
          <octahedronGeometry args={[0.13, 0]} />
          <Mat color="#ffe29a" emissive="#ffb347" intensity={0.7 + glow * 1.3} />
        </mesh>
      </group>

      {/* Two overhanging frontier blockhouse towers */}
      {[
        [-4.5, -4.5],
        [4.5, 4.5],
      ].map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 0, z]}>
          {/* Stone plinth */}
          <mesh position={[0, 0.15, 0]} receiveShadow>
            <boxGeometry args={[2.15, 0.3, 2.15]} />
            <Mat color={stoneCol} />
          </mesh>
          {/* Lower log storey */}
          <mesh position={[0, 1.2, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.95, 1.8, 1.95]} />
            <Mat color={logCol} />
          </mesh>
          {/* Overhanging upper watchstorey */}
          <mesh position={[0, 2.75, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.35, 1.35, 2.35]} />
            <Mat color="#966c47" />
          </mesh>
          {/* Timber belt trim between storeys */}
          <mesh position={[0, 2.08, 0]}>
            <boxGeometry args={[2.42, 0.14, 2.42]} />
            <Mat color={trimCol} />
          </mesh>
          {/* Corner timber posts on upper storey */}
          {[
            [-1.14, -1.14],
            [1.14, -1.14],
            [-1.14, 1.14],
            [1.14, 1.14],
          ].map(([cx, cz]) => (
            <mesh key={`${cx}${cz}`} position={[cx, 2.75, cz]}>
              <boxGeometry args={[0.14, 1.4, 0.14]} />
              <Mat color={trimCol} />
            </mesh>
          ))}
          {/* Lookout windows on all 4 sides (glow at dusk/night) */}
          {[
            [0, 2.82, 1.19, 0],
            [0, 2.82, -1.19, 0],
            [1.19, 2.82, 0, Math.PI / 2],
            [-1.19, 2.82, 0, Math.PI / 2],
          ].map(([wx, wy, wz, ry], idx) => (
            <group key={idx} position={[wx, wy, wz]} rotation={[0, ry, 0]}>
              <mesh>
                <boxGeometry args={[0.64, 0.44, 0.05]} />
                <Mat color={trimCol} />
              </mesh>
              <mesh position={[0, 0, 0.02]}>
                <boxGeometry args={[0.5, 0.3, 0.04]} />
                <Mat color="#d9c698" emissive="#ffc46b" intensity={0.25 + glow * 1.1} />
              </mesh>
            </group>
          ))}
          {/* Snow-covered pyramidal roof with finial */}
          <mesh position={[0, 4.12, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
            <coneGeometry args={[1.95, 1.4, 4]} />
            <Mat color={roofCol} />
          </mesh>
          <mesh position={[0, 4.9, 0]}>
            <cylinderGeometry args={[0.04, 0.06, 0.35, 5]} />
            <Mat color={trimCol} />
          </mesh>
        </group>
      ))}

      {/* Main NWMP Log Barracks (north side inside palisade) */}
      <group position={[-0.75, 0.05, -2.35]}>
        <mesh position={[0, 0.1, 0]}>
          <boxGeometry args={[3.6, 0.2, 2.0]} />
          <Mat color={stoneCol} />
        </mesh>
        <mesh position={[0, 0.85, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.4, 1.35, 1.85]} />
          <Mat color="#8e6540" />
        </mesh>
        {/* Front porch overhang + posts */}
        <mesh position={[0, 0.08, 1.22]} receiveShadow>
          <boxGeometry args={[3.3, 0.14, 0.65]} />
          <Mat color={trimCol} />
        </mesh>
        <mesh position={[0, 1.38, 1.18]} rotation={[0.22, 0, 0]} castShadow>
          <boxGeometry args={[3.45, 0.08, 0.78]} />
          <Mat color={roofCol} />
        </mesh>
        {[-1.5, -0.5, 0.5, 1.5].map((px) => (
          <mesh key={px} position={[px, 0.72, 1.48]}>
            <boxGeometry args={[0.09, 1.2, 0.09]} />
            <Mat color={trimCol} />
          </mesh>
        ))}
        {/* Pitched roof & brick chimney */}
        <mesh geometry={barracksRoof} position={[0, 1.52, 0]} castShadow>
          <Mat color={roofCol} />
        </mesh>
        <mesh position={[1.05, 2.25, -0.25]} castShadow>
          <boxGeometry args={[0.36, 0.9, 0.36]} />
          <Mat color="#9e533c" />
        </mesh>
        {/* Door + 2 glowing windows */}
        <mesh position={[0, 0.62, 0.94]}>
          <boxGeometry args={[0.48, 0.96, 0.05]} />
          <Mat color={trimCol} />
        </mesh>
        {[-0.95, 0.95].map((wx) => (
          <mesh key={wx} position={[wx, 0.88, 0.94]}>
            <boxGeometry args={[0.52, 0.44, 0.05]} />
            <Mat color="#e5d3a3" emissive="#ffc46b" intensity={0.2 + glow * 1.2} />
          </mesh>
        ))}
      </group>

      {/* East Quarters Cabin */}
      <group position={[2.45, 0.05, 0.35]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.5, 1.3, 1.65]} />
          <Mat color="#855d3b" />
        </mesh>
        <mesh geometry={cabinRoof} position={[0, 1.36, 0]} castShadow>
          <Mat color={roofCol} />
        </mesh>
        <mesh position={[-0.75, 1.98, -0.2]} castShadow>
          <boxGeometry args={[0.3, 0.72, 0.3]} />
          <Mat color={stoneCol} />
        </mesh>
        <mesh position={[-0.45, 0.56, 0.84]}>
          <boxGeometry args={[0.42, 0.88, 0.05]} />
          <Mat color={trimCol} />
        </mesh>
        <mesh position={[0.45, 0.78, 0.84]}>
          <boxGeometry args={[0.46, 0.4, 0.05]} />
          <Mat color="#e5d3a3" emissive="#ffc46b" intensity={0.2 + glow * 1.2} />
        </mesh>
      </group>

      {/* Courtyard Stone-Ring Campfire */}
      <group position={[-1.4, 0.06, 1.25]}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2;
          return (
            <mesh key={i} position={[Math.cos(a) * 0.42, 0.08, Math.sin(a) * 0.42]}>
              <dodecahedronGeometry args={[0.13, 0]} />
              <Mat color={stoneCol} />
            </mesh>
          );
        })}
        <mesh position={[0, 0.08, 0]} rotation={[0, 0.4, Math.PI / 2]}>
          <cylinderGeometry args={[0.05, 0.05, 0.55, 5]} />
          <Mat color="#4e3422" />
        </mesh>
        <mesh position={[0, 0.08, 0]} rotation={[0, -0.5, Math.PI / 2]}>
          <cylinderGeometry args={[0.05, 0.05, 0.55, 5]} />
          <Mat color="#4e3422" />
        </mesh>
        <mesh ref={fireRef} position={[0, 0.28, 0]}>
          <coneGeometry args={[0.2, 0.44, 5]} />
          <Mat color="#ff9d3b" emissive="#ff6a1a" intensity={0.9 + glow * 1.4} />
        </mesh>
      </group>

      {/* Flagpole + Red Banner */}
      <mesh position={[0.55, 2.75, 1.35]} castShadow>
        <cylinderGeometry args={[0.055, 0.08, 5.4, 6]} />
        <Mat color="#3c2b1e" />
      </mesh>
      <mesh position={[0.55, 5.48, 1.35]}>
        <sphereGeometry args={[0.1, 6, 6]} />
        <Mat color="#d9a548" roughness={0.45} />
      </mesh>
      <HoistedFlag />
    </group>
  );
}

/** Top of the pole, where the flag is taken off, and how fast it slides (the officers salute for 7 s). */
const FLAG_TOP = 4.95;
const FLAG_LOW = 1.1;
const HOIST = (FLAG_TOP - FLAG_LOW) / 6;
/** The fort's flag: up by day, slides down at dusk (lifeLink.flagUp) and is put away for the night. */
function HoistedFlag() {
  const ref = useRef<THREE.Group>(null);
  const started = useRef(false);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const want = lifeLink.flagUp ? FLAG_TOP : FLAG_LOW;
    if (!started.current) g.position.y = want;
    started.current = true;
    const step = Math.min(dt, 0.1) * HOIST;
    g.position.y += Math.max(-step, Math.min(step, want - g.position.y));
    g.visible = lifeLink.flagUp || g.position.y > FLAG_LOW + 0.01;
  });
  return (
    <group ref={ref} position={[0.6, FLAG_TOP, 1.35]}>
      <WavingFlag w={1.55} h={0.88} colour={PALETTE.flag} castShadow />
    </group>
  );
}

/**
 * Upgraded custom 1883 CPR Frame Station (Option A vs Polyfork Country Station Option B):
 * - Realistic proportion next to the steam locomotive and Polyfork general store
 * - Classic CPR dark red board-and-batten siding with cream trim & telegrapher bay window
 * - Deep hipped shelter roof that properly takes winter snow, chimney, platform lamps & benches
 */
export function StationModelV2({ snow, glow }: { snow: number; glow: number }) {
  const roofCol = useMemo(() => snowMix('#463832', snow, 0.88), [snow]);
  const platCol = useMemo(() => snowMix('#9a7852', snow, 0.45), [snow]);
  const stoneCol = useMemo(() => snowMix('#8b847a', snow, 0.35), [snow]);

  const roof = useMemo(() => {
    const g = new THREE.ConeGeometry(1, 0.95, 4, 1);
    g.rotateY(Math.PI / 4);
    g.scale((4.65 / Math.SQRT2) * 1.0, 1, 2.45 / Math.SQRT2);
    return g;
  }, []);

  return (
    <group>
      {/* Timber platform along the track */}
      <mesh position={[0, 0.1, 0.72]} receiveShadow castShadow>
        <boxGeometry args={[6.4, 0.2, 1.35]} />
        <Mat color={platCol} />
      </mesh>
      {/* Platform front edge beam */}
      <mesh position={[0, 0.14, 1.38]}>
        <boxGeometry args={[6.42, 0.12, 0.08]} />
        <Mat color="#6d5034" />
      </mesh>

      {/* Stone foundation */}
      <mesh position={[0, 0.14, -0.35]} receiveShadow>
        <boxGeometry args={[4.45, 0.28, 1.65]} />
        <Mat color={stoneCol} />
      </mesh>
      {/* CPR dark-red frame walls */}
      <mesh position={[0, 0.96, -0.35]} castShadow receiveShadow>
        <boxGeometry args={[4.25, 1.38, 1.5]} />
        <Mat color="#7c2d21" />
      </mesh>
      {/* Cream corner & fascia trims */}
      <mesh position={[0, 1.66, -0.35]}>
        <boxGeometry args={[4.34, 0.09, 1.58]} />
        <Mat color="#efe4cc" />
      </mesh>
      {[
        [-2.11, -1.09],
        [2.11, -1.09],
        [-2.11, 0.39],
        [2.11, 0.39],
      ].map(([cx, cz]) => (
        <mesh key={`${cx}${cz}`} position={[cx, 0.96, cz]}>
          <boxGeometry args={[0.1, 1.4, 0.1]} />
          <Mat color="#efe4cc" />
        </mesh>
      ))}

      {/* Telegraph operator's bay window jutting onto the platform */}
      <group position={[0, 0.92, 0.52]}>
        <mesh castShadow>
          <boxGeometry args={[1.15, 1.3, 0.36]} />
          <Mat color="#7c2d21" />
        </mesh>
        <mesh position={[0, 0.08, 0.19]}>
          <boxGeometry args={[0.85, 0.56, 0.04]} />
          <Mat color="#e9d8a6" emissive="#ffb84d" intensity={0.25 + glow * 1.25} />
        </mesh>
      </group>

      {/* Side doors & glowing multi-pane windows */}
      {[-1.45, 1.45].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.72, 0.42]}>
            <boxGeometry args={[0.44, 0.98, 0.05]} />
            <Mat color="#3f2818" />
          </mesh>
          <mesh position={[x * 0.62, 1.0, 0.42]}>
            <boxGeometry args={[0.42, 0.48, 0.05]} />
            <Mat color="#e9d8a6" emissive="#ffb84d" intensity={0.25 + glow * 1.25} />
          </mesh>
        </group>
      ))}

      {/* Deep hipped shelter roof covering platform */}
      <mesh geometry={roof} position={[0, 2.15, 0.05]} castShadow receiveShadow>
        <Mat color={roofCol} />
      </mesh>
      {/* Roof ridge cap */}
      <mesh position={[0, 2.6, 0.05]}>
        <boxGeometry args={[2.1, 0.09, 0.14]} />
        <Mat color={snowMix('#2d2420', snow, 0.7)} />
      </mesh>

      {/* Timber eave brackets + platform support posts */}
      {[-1.95, -0.85, 0.85, 1.95].map((x) => (
        <group key={x}>
          <mesh position={[x, 1.48, 0.62]} rotation={[0.58, 0, 0]}>
            <boxGeometry args={[0.07, 0.07, 0.65]} />
            <Mat color="#efe4cc" />
          </mesh>
          <mesh position={[x, 0.95, 1.05]} castShadow>
            <boxGeometry args={[0.1, 1.55, 0.1]} />
            <Mat color="#efe4cc" />
          </mesh>
        </group>
      ))}

      {/* Brick chimney & "CALGARY" station name board */}
      <mesh position={[1.15, 2.62, -0.45]} castShadow>
        <boxGeometry args={[0.32, 0.85, 0.32]} />
        <Mat color="#9e533c" />
      </mesh>
      <mesh position={[0, 1.92, 1.15]}>
        <boxGeometry args={[1.65, 0.28, 0.06]} />
        <Mat color="#1f252c" />
      </mesh>
      <mesh position={[0, 1.92, 1.19]}>
        <boxGeometry args={[1.45, 0.12, 0.03]} />
        <Mat color="#f3e6c4" />
      </mesh>

      {/* Platform lamps & benches */}
      {[-2.6, 2.6].map((x) => (
        <group key={x} position={[x, 0.2, 0.95]}>
          <mesh position={[0, 0.65, 0]}>
            <cylinderGeometry args={[0.04, 0.05, 1.3, 5]} />
            <Mat color="#2b2b2b" />
          </mesh>
          <mesh position={[0, 1.35, 0]}>
            <octahedronGeometry args={[0.14, 0]} />
            <Mat color="#ffe6a3" emissive="#ffb347" intensity={0.55 + glow * 1.4} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Upgraded low-poly timber road bridge (replaces flat plank bridges in Railway Era):
 * planked deck, curb timbers, post-and-rail guardrails, and cross-braced riverbed piers.
 */
export function BridgeModelV2({ length = 5.4, width = 1.7, snow = 0 }: { length?: number; width?: number; snow?: number }) {
  const deckCol = useMemo(() => snowMix('#8c6744', snow, 0.72), [snow]);
  const railCol = useMemo(() => snowMix('#65462b', snow, 0.55), [snow]);
  const pierCol = '#4f3723';
  const posts = useMemo(() => {
    const out: number[] = [];
    const n = Math.max(3, Math.round(length / 1.1));
    for (let i = 0; i <= n; i++) out.push(-length / 2 + (length * i) / n);
    return out;
  }, [length]);

  return (
    <group>
      {/* Deck */}
      <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 0.14, length]} />
        <Mat color={deckCol} />
      </mesh>
      {/* Side curb timbers & top/mid rails */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (width / 2 - 0.08), 0, 0]}>
          <mesh position={[0, 0.44, 0]}>
            <boxGeometry args={[0.12, 0.1, length]} />
            <Mat color={railCol} />
          </mesh>
          <mesh position={[0, 0.92, 0]} castShadow>
            <boxGeometry args={[0.09, 0.09, length + 0.1]} />
            <Mat color={railCol} />
          </mesh>
          <mesh position={[0, 0.68, 0]}>
            <boxGeometry args={[0.06, 0.06, length]} />
            <Mat color={railCol} />
          </mesh>
          {posts.map((z) => (
            <mesh key={z} position={[0, 0.68, z]} castShadow>
              <boxGeometry args={[0.1, 0.64, 0.1]} />
              <Mat color={railCol} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Supporting timber piers into the water */}
      {[-length * 0.28, length * 0.28].map((z) => (
        <group key={z} position={[0, -0.32, z]}>
          {[-width * 0.36, width * 0.36].map((x) => (
            <mesh key={x} position={[x, 0, 0]}>
              <cylinderGeometry args={[0.1, 0.12, 1.2, 6]} />
              <Mat color={pierCol} />
            </mesh>
          ))}
          <mesh position={[0, 0.48, 0]}>
            <boxGeometry args={[width + 0.18, 0.16, 0.18]} />
            <Mat color={pierCol} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Ultra-low-poly (~36 tris) Far-LOD tree stand-ins for city zoom & 2,400 distant city trees.
 * Multi-tier silhouette reads cleanly as pine or broadleaf while keeping castShadow off at far zoom.
 */
export function FarTreeStandIn({
  conifer,
  color,
  snow,
  scale = 1,
}: {
  conifer: boolean;
  color: string;
  snow: number;
  scale?: number;
}) {
  const crownCol = useMemo(() => snowMix(color, snow, conifer ? 0.55 : 0.78), [color, snow, conifer]);
  if (conifer) {
    return (
      <group scale={scale}>
        <mesh position={[0, 0.45, 0]}>
          <cylinderGeometry args={[0.1, 0.15, 0.9, 5]} />
          <Mat color="#5c412d" />
        </mesh>
        <mesh position={[0, 1.55, 0]}>
          <coneGeometry args={[1.05, 1.8, 6]} />
          <Mat color={crownCol} />
        </mesh>
        <mesh position={[0, 2.55, 0]}>
          <coneGeometry args={[0.76, 1.55, 6]} />
          <Mat color={crownCol} />
        </mesh>
      </group>
    );
  }
  return (
    <group scale={scale}>
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.1, 0.16, 1.4, 5]} />
        <Mat color="#674b35" />
      </mesh>
      <mesh position={[-0.22, 1.9, 0.1]} scale={[0.95, 0.85, 0.9]}>
        <dodecahedronGeometry args={[0.85, 0]} />
        <Mat color={crownCol} />
      </mesh>
      <mesh position={[0.32, 2.25, -0.15]} scale={[0.82, 0.92, 0.82]}>
        <dodecahedronGeometry args={[0.72, 0]} />
        <Mat color={crownCol} />
      </mesh>
    </group>
  );
}
