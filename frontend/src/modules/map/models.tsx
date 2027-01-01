/**
 * Code-built low-poly models drawn by asset key (requirement.md v2.1 §19.5), ported from
 * docs/references/fort-era.html. Polyfork models can replace any key later without touching
 * game logic.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HOUSE_COLOURS, houseSize, PALETTE, prismGeometry } from './modelKit';
import { COMMUNITY_DISTANCE } from './zoom';

function Mat({ color, emissive, intensity = 0 }: { color: string; emissive?: string; intensity?: number }) {
  return <meshStandardMaterial color={color} flatShading roughness={0.9} emissive={emissive ?? '#000000'} emissiveIntensity={intensity} />;
}

interface HouseProps {
  level: number;
  colour: string | null;
  dormant: boolean;
  lanterns: number;
  /** Window glow at dusk and night (0–2). */
  glow: number;
  snow: number;
}

/** A house by level: tent, cabin, small house … manor (asset keys `house.fort.lv1` … `lv8`). */
export function HouseModel({ level, colour, dormant, lanterns, glow, snow }: HouseProps) {
  const { w, h, d } = houseSize(level);
  const wall = level >= 3 && colour ? (HOUSE_COLOURS[colour] ?? PALETTE.log) : PALETTE.log;
  const roofColour = useMemo(() => new THREE.Color(PALETTE.roof).lerp(new THREE.Color('#eef3f7'), snow * 0.9).getStyle(), [snow]);
  const tent = useMemo(() => prismGeometry(1.9, 1.7, 1.35), []);
  const roof = useMemo(() => prismGeometry(w + 0.4, d + 0.5, d * 0.55), [w, d]);

  if (level <= 1) {
    return (
      <group>
        <mesh geometry={tent} castShadow receiveShadow>
          <Mat color={PALETTE.canvas} />
        </mesh>
        {dormant && <Vines w={1.6} h={0.8} d={1.5} />}
      </group>
    );
  }
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <Mat color={wall} />
      </mesh>
      <mesh geometry={roof} position={[0, h, 0]} castShadow>
        <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
      </mesh>
      <mesh position={[-w * 0.2, 0.47, d / 2 + 0.03]}>
        <boxGeometry args={[0.45, 0.95, 0.05]} />
        <Mat color={PALETTE.dark} />
      </mesh>
      <mesh position={[w * 0.22, h * 0.58, d / 2 + 0.03]}>
        <boxGeometry args={[0.5, 0.4, 0.05]} />
        <Mat color={PALETTE.window} emissive="#ffc46b" intensity={glow} />
      </mesh>
      {level >= 3 && (
        <mesh position={[w * 0.32, h + 0.5, -d * 0.15]} castShadow>
          <boxGeometry args={[0.4, 1.2, 0.4]} />
          <Mat color={PALETTE.stone} />
        </mesh>
      )}
      {level >= 4 && <Fence w={w + 2.2} d={d + 2.2} />}
      {level >= 7 && (
        <group position={[0, h + d * 0.55, 0]}>
          <mesh position={[0, 0.9, 0]}>
            <cylinderGeometry args={[0.04, 0.05, 1.8, 5]} />
            <Mat color={PALETTE.dark} />
          </mesh>
          <mesh position={[0.4, 1.6, 0]}>
            <boxGeometry args={[0.8, 0.45, 0.04]} />
            <Mat color={PALETTE.flag} />
          </mesh>
        </group>
      )}
      {dormant && <Vines w={w} h={h} d={d} />}
      {Array.from({ length: Math.min(lanterns, 5) }, (_, i) => (
        <mesh key={i} position={[-w / 2 + 0.3 + i * 0.45, 0.12, d / 2 + 0.7]}>
          <icosahedronGeometry args={[0.13, 0]} />
          <Mat color={PALETTE.lantern} emissive={PALETTE.lantern} intensity={0.6 + glow} />
        </mesh>
      ))}
    </group>
  );
}

function Fence({ w, d }: { w: number; d: number }) {
  const posts: [number, number][] = [];
  for (let x = -w / 2; x <= w / 2 + 0.01; x += 0.8) posts.push([x, d / 2], [x, -d / 2]);
  return (
    <group>
      {posts.map(([x, z], i) => (
        <mesh key={i} position={[x, 0.25, z]}>
          <boxGeometry args={[0.08, 0.5, 0.08]} />
          <Mat color={PALETTE.log} />
        </mesh>
      ))}
    </group>
  );
}

/** What a house shows besides its model: vines when dormant, lanterns for an answer streak. */
export function HouseExtras({ level, dormant, lanterns, glow }: { level: number; dormant: boolean; lanterns: number; glow: number }) {
  const { w, h, d } = houseSize(level);
  return (
    <group>
      {dormant && <Vines w={w} h={h} d={d} />}
      {Array.from({ length: Math.min(lanterns, 5) }, (_, i) => (
        <mesh key={i} position={[-w / 2 + 0.3 + i * 0.45, 0.12, d / 2 + 0.7]}>
          <icosahedronGeometry args={[0.13, 0]} />
          <Mat color={PALETTE.lantern} emissive={PALETTE.lantern} intensity={0.6 + glow} />
        </mesh>
      ))}
    </group>
  );
}

function Vines({ w, h, d }: { w: number; h: number; d: number }) {
  return (
    <group>
      {[-0.35, 0.3].map((f) => (
        <mesh key={f} position={[w * f, h * 0.45, d / 2 + 0.05]}>
          <boxGeometry args={[0.18, h * 0.9, 0.06]} />
          <Mat color={PALETTE.vine} />
        </mesh>
      ))}
    </group>
  );
}

/** Fort Calgary: log palisade with corner towers, three buildings and a flag pole (custom landmark). */
export function FortModel({ snow, glow }: { snow: number; glow: number }) {
  const logs = useRef<THREE.InstancedMesh>(null);
  const tips = useRef<THREE.InstancedMesh>(null);
  const points = useMemo(() => {
    const pts: [number, number][] = [];
    const side = (ax: number, az: number, bx: number, bz: number, gate: boolean) => {
      const n = Math.round(Math.hypot(bx - ax, bz - az) / 0.38);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        if (gate && Math.abs(x) < 1) continue;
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
    points.forEach(([x, z], i) => {
      const hh = 2.2 + (Math.abs(Math.sin(x * 12.9 + z * 78.2)) % 1) * 0.25;
      m.makeScale(1, hh / 2.2, 1).setPosition(x, 1.15 + hh / 2 - 0.05, z);
      logs.current?.setMatrixAt(i, m);
      m.makeTranslation(x, 1.15 + hh + 0.15, z);
      tips.current?.setMatrixAt(i, m);
    });
    if (logs.current) logs.current.instanceMatrix.needsUpdate = true;
    if (tips.current) tips.current.instanceMatrix.needsUpdate = true;
  }, [points]);
  const logColour = useMemo(() => new THREE.Color(PALETTE.log).lerp(new THREE.Color('#eef3f7'), snow * 0.12).getStyle(), [snow]);
  return (
    <group>
      <instancedMesh ref={logs} args={[undefined, undefined, points.length]} castShadow>
        <cylinderGeometry args={[0.19, 0.19, 2.2, 6]} />
        <meshStandardMaterial color={logColour} flatShading roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={tips} args={[undefined, undefined, points.length]} castShadow>
        <coneGeometry args={[0.19, 0.42, 6]} />
        <meshStandardMaterial color={logColour} flatShading roughness={0.9} />
      </instancedMesh>
      {[
        [-4.5, -4.5],
        [4.5, 4.5],
      ].map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 1.15, z]}>
          <mesh position={[0, 1.65, 0]} castShadow>
            <boxGeometry args={[2, 3.3, 2]} />
            <meshStandardMaterial color={logColour} flatShading />
          </mesh>
          <mesh position={[0, 3.95, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
            <coneGeometry args={[1.65, 1.3, 4]} />
            <Mat color={PALETTE.roof} />
          </mesh>
        </group>
      ))}
      <group position={[-1.2, 1.15, -2.6]}>
        <HouseModel level={2} colour={null} dormant={false} lanterns={0} glow={glow} snow={snow} />
      </group>
      <group position={[2.6, 1.15, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <HouseModel level={2} colour={null} dormant={false} lanterns={0} glow={glow} snow={snow} />
      </group>
      <mesh position={[0.4, 3.75, 1.4]}>
        <cylinderGeometry args={[0.06, 0.08, 5.2, 5]} />
        <Mat color={PALETTE.dark} />
      </mesh>
      <group position={[0.45, 5.9, 1.4]}>
        <WavingFlag w={1.5} h={0.85} colour={PALETTE.flag} castShadow />
      </group>
    </group>
  );
}

/** The notice board in the square: two posts and a board with paper notes. */
export function NoticeBoardModel() {
  return (
    <group>
      {[-0.7, 0.7].map((x) => (
        <mesh key={x} position={[x, 0.8, 0]} castShadow>
          <boxGeometry args={[0.12, 1.6, 0.12]} />
          <Mat color={PALETTE.log} />
        </mesh>
      ))}
      <mesh position={[0, 1.25, 0]} castShadow>
        <boxGeometry args={[1.7, 0.9, 0.1]} />
        <Mat color={PALETTE.roof} />
      </mesh>
      {[-0.45, 0, 0.45].map((x, i) => (
        <mesh key={x} position={[x, 1.25 + (i === 1 ? 0.1 : -0.05), 0.06]}>
          <boxGeometry args={[0.32, 0.4, 0.02]} />
          <Mat color={PALETTE.canvas} />
        </mesh>
      ))}
    </group>
  );
}

/** The empty market lot: a low fence and a faint silhouette of the stalls to come. */
export function MarketLotModel({ half }: { half: number }) {
  const posts: [number, number][] = [];
  for (let t = -half; t <= half + 0.01; t += 0.9) posts.push([t, -half], [t, half], [-half, t], [half, t]);
  return (
    <group>
      {posts.map(([x, z], i) => (
        <mesh key={i} position={[x, 0.25, z]}>
          <boxGeometry args={[0.08, 0.5, 0.08]} />
          <Mat color={PALETTE.log} />
        </mesh>
      ))}
      <mesh position={[0, 1, 0]}>
        <boxGeometry args={[half * 1.3, 2, half * 0.9]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.18} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** A small signpost for a place named in an answer. */
export function SignpostModel() {
  return (
    <group>
      <mesh position={[0, 0.55, 0]}>
        <boxGeometry args={[0.07, 1.1, 0.07]} />
        <Mat color={PALETTE.log} />
      </mesh>
      <mesh position={[0.22, 0.95, 0]}>
        <boxGeometry args={[0.55, 0.2, 0.05]} />
        <Mat color={PALETTE.canvas} />
      </mesh>
    </group>
  );
}

/** Yard decorations by item key (asset keys `yard.<item>`); unknown keys draw a small crate. */
export function YardItemModel({ item, glow }: { item: string; glow: number }) {
  switch (item) {
    case 'flower_bed':
      return (
        <group>
          <mesh position={[0, 0.1, 0]} receiveShadow>
            <boxGeometry args={[0.9, 0.2, 0.5]} />
            <Mat color={PALETTE.log} />
          </mesh>
          {[-0.3, 0, 0.3].map((x, i) => (
            <mesh key={x} position={[x, 0.3, 0]}>
              <icosahedronGeometry args={[0.13, 0]} />
              <Mat color={['#d9534f', '#f0c04a', '#c86fb4'][i]} />
            </mesh>
          ))}
        </group>
      );
    case 'birdhouse':
    case 'mailbox':
      return (
        <group>
          <mesh position={[0, 0.45, 0]}>
            <boxGeometry args={[0.08, 0.9, 0.08]} />
            <Mat color={PALETTE.dark} />
          </mesh>
          <mesh position={[0, 1, 0]} castShadow>
            <boxGeometry args={item === 'mailbox' ? [0.45, 0.28, 0.28] : [0.3, 0.32, 0.3]} />
            <Mat color={item === 'mailbox' ? PALETTE.flag : PALETTE.canvas} />
          </mesh>
        </group>
      );
    case 'lamp_post':
      return (
        <group>
          <mesh position={[0, 0.7, 0]}>
            <cylinderGeometry args={[0.05, 0.07, 1.4, 6]} />
            <Mat color={PALETTE.dark} />
          </mesh>
          <mesh position={[0, 1.5, 0]}>
            <octahedronGeometry args={[0.16, 0]} />
            <Mat color={PALETTE.lantern} emissive={PALETTE.lantern} intensity={0.5 + glow} />
          </mesh>
        </group>
      );
    case 'bench':
      return (
        <group>
          <mesh position={[0, 0.32, 0]} castShadow>
            <boxGeometry args={[1, 0.08, 0.32]} />
            <Mat color={PALETTE.log} />
          </mesh>
          {[-0.4, 0.4].map((x) => (
            <mesh key={x} position={[x, 0.15, 0]}>
              <boxGeometry args={[0.08, 0.3, 0.3]} />
              <Mat color={PALETTE.dark} />
            </mesh>
          ))}
        </group>
      );
    case 'well':
      return (
        <group>
          <mesh position={[0, 0.25, 0]} castShadow>
            <cylinderGeometry args={[0.4, 0.45, 0.5, 8]} />
            <Mat color={PALETTE.stone} />
          </mesh>
          <mesh position={[0, 0.95, 0]}>
            <coneGeometry args={[0.55, 0.4, 4]} />
            <Mat color={PALETTE.roof} />
          </mesh>
        </group>
      );
    case 'wall_shield':
      // Hold the Wall: a round shield on a short post.
      return (
        <group>
          <mesh position={[0, 0.4, 0]}>
            <boxGeometry args={[0.07, 0.8, 0.07]} />
            <Mat color={PALETTE.dark} />
          </mesh>
          <mesh position={[0, 0.75, 0.05]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.3, 0.3, 0.05, 10]} />
            <Mat color={PALETTE.flag} />
          </mesh>
          <mesh position={[0, 0.75, 0.085]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.1, 0.1, 0.03, 8]} />
            <Mat color="#d9b45a" />
          </mesh>
        </group>
      );
    case 'hitching_post':
      // Met everyone in the fort: a hitching rail with a ring.
      return (
        <group>
          {[-0.45, 0.45].map((x) => (
            <mesh key={x} position={[x, 0.35, 0]} castShadow>
              <boxGeometry args={[0.09, 0.7, 0.09]} />
              <Mat color={PALETTE.log} />
            </mesh>
          ))}
          <mesh position={[0, 0.62, 0]} castShadow>
            <boxGeometry args={[1.05, 0.08, 0.08]} />
            <Mat color={PALETTE.log} />
          </mesh>
          <mesh position={[0, 0.5, 0.05]}>
            <torusGeometry args={[0.07, 0.015, 4, 10]} />
            <Mat color={PALETTE.stone} />
          </mesh>
        </group>
      );
    case 'cat_bowl':
      // Found the fort cat: a bowl by the door.
      return (
        <mesh position={[0, 0.05, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.12, 0.1, 10]} />
          <Mat color="#c86a3a" />
        </mesh>
      );
    case 'spyglass':
      // Found every hidden place: a brass spyglass on a wooden tripod.
      return (
        <group>
          {[0, 1, 2].map((i) => (
            <group key={i} rotation={[0, (i * Math.PI * 2) / 3, 0]}>
              <mesh position={[0, 0.28, 0.1]} rotation={[-0.34, 0, 0]} castShadow>
                <cylinderGeometry args={[0.018, 0.018, 0.6, 5]} />
                <Mat color={PALETTE.log} />
              </mesh>
            </group>
          ))}
          <group position={[0, 0.6, 0]} rotation={[1.25, 0, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.065, 0.05, 0.36, 10]} />
              <Mat color="#c9a23f" />
            </mesh>
            <mesh position={[0, -0.26, 0]} castShadow>
              <cylinderGeometry args={[0.042, 0.036, 0.2, 10]} />
              <Mat color="#6a4a2a" />
            </mesh>
            <mesh position={[0, 0.185, 0]}>
              <cylinderGeometry args={[0.055, 0.055, 0.012, 10]} />
              <Mat color="#bfe0ee" />
            </mesh>
          </group>
        </group>
      );
    case 'fort_plaque':
      // Original resident of the Fort Era: a small stone with a brass plaque and a little flag.
      return (
        <group>
          <mesh position={[0, 0.18, 0]} castShadow>
            <boxGeometry args={[0.46, 0.36, 0.22]} />
            <Mat color={PALETTE.stone} />
          </mesh>
          <mesh position={[0, 0.22, 0.115]}>
            <boxGeometry args={[0.3, 0.16, 0.02]} />
            <Mat color="#c9a23f" />
          </mesh>
          <mesh position={[0.17, 0.55, 0]} castShadow>
            <cylinderGeometry args={[0.012, 0.012, 0.42, 4]} />
            <Mat color={PALETTE.log} />
          </mesh>
          <mesh position={[0.27, 0.69, 0]}>
            <boxGeometry args={[0.2, 0.12, 0.01]} />
            <Mat color="#a8322c" />
          </mesh>
        </group>
      );
    case 'luggage_cart':
      // Met everyone at the station: a two-wheeled platform cart with a trunk and a bag.
      return (
        <group>
          <mesh position={[0, 0.2, 0]} castShadow>
            <boxGeometry args={[0.5, 0.04, 0.32]} />
            <Mat color={PALETTE.log} />
          </mesh>
          {[-0.17, 0.17].map((z) => (
            <mesh key={z} position={[-0.14, 0.12, z]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.11, 0.11, 0.03, 10]} />
              <Mat color="#2b2622" />
            </mesh>
          ))}
          <mesh position={[0.3, 0.42, 0]} rotation={[0, 0, -0.35]} castShadow>
            <boxGeometry args={[0.03, 0.5, 0.3]} />
            <Mat color={PALETTE.log} />
          </mesh>
          <mesh position={[-0.02, 0.33, 0]} castShadow>
            <boxGeometry args={[0.36, 0.22, 0.26]} />
            <Mat color="#6b3f28" />
          </mesh>
          <mesh position={[-0.02, 0.33, 0.132]}>
            <boxGeometry args={[0.37, 0.03, 0.01]} />
            <Mat color="#c9a23f" />
          </mesh>
          <mesh position={[0.02, 0.5, 0]} castShadow>
            <boxGeometry args={[0.2, 0.12, 0.14]} />
            <Mat color="#3f5a46" />
          </mesh>
        </group>
      );
    default:
      return (
        <mesh position={[0, 0.2, 0]}>
          <boxGeometry args={[0.4, 0.4, 0.4]} />
          <Mat color={PALETTE.log} />
        </mesh>
      );
  }
}

/** A housewarming wreath on the front of a house. */
export function WreathModel() {
  return (
    <mesh rotation={[0, 0, 0]}>
      <torusGeometry args={[0.28, 0.08, 5, 10]} />
      <Mat color={PALETTE.vine} emissive="#2d6a2a" intensity={0.15} />
    </mesh>
  );
}

/** A favourite neighbour's house: a small gold star above the roof. */
export function FavouriteStar() {
  return (
    <mesh rotation={[0, Math.PI / 4, 0]}>
      <octahedronGeometry args={[0.45, 0]} />
      <Mat color="#f0c04a" emissive="#f0c04a" intensity={0.6} />
    </mesh>
  );
}

/**
 * A flag cloth that waves in the wind at community and alley zoom (§4.2) and waves harder for a
 * moment when tapped (§4a). Its geometry hangs from the pole (left edge at x = 0).
 */
export function WavingFlag({ w, h, colour, castShadow = false }: { w: number; h: number; colour: string; castShadow?: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const strong = useRef(0);
  const geometry = useMemo(() => new THREE.BoxGeometry(w, h, 0.03).translate(w / 2, 0, 0), [w, h]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  // A different phase per flag, from its id (stable and pure).
  const id = useId();
  const phase = useMemo(() => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 997, 7) / 997 * 6.28, [id]);
  useFrame((state, dt) => {
    const m = ref.current;
    if (!m) return;
    const t = (state.controls as unknown as { target: THREE.Vector3 } | null)?.target;
    if (t && state.camera.position.distanceTo(t) > COMMUNITY_DISTANCE) return;
    strong.current = Math.max(0, strong.current - dt);
    const amp = 0.18 + (strong.current > 0 ? 0.55 * (strong.current / 2) : 0);
    const time = state.clock.elapsedTime * (strong.current > 0 ? 7 : 2.4) + phase;
    m.rotation.y = Math.sin(time) * amp;
    m.rotation.x = Math.sin(time * 1.7) * amp * 0.25;
  });
  return (
    <mesh
      ref={ref}
      geometry={geometry}
      castShadow={castShadow}
      onClick={(e) => {
        if (e.delta > 6) return;
        e.stopPropagation();
        strong.current = 2;
      }}
    >
      <Mat color={colour} />
    </mesh>
  );
}

/** A community flag on a pole (asset key `flag.community`), coloured per community. */
export function CommunityFlag({ colour }: { colour: string }) {
  return (
    <group>
      <mesh position={[0, 0.9, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 1.8, 5]} />
        <Mat color={PALETTE.dark} />
      </mesh>
      <group position={[0.03, 1.55, 0]}>
        <WavingFlag w={0.55} h={0.34} colour={colour} />
      </group>
    </group>
  );
}

/** A small hall (asset key `hall.small`): a log hall with a porch and a board, at the alley stage. */
export function SmallHallModel({ colour, glow, snow }: { colour: string; glow: number; snow: number }) {
  const roof = useMemo(() => prismGeometry(4.4, 3.6, 1.7), []);
  const roofColour = useMemo(() => new THREE.Color(PALETTE.roof).lerp(new THREE.Color('#eef3f7'), snow * 0.9).getStyle(), [snow]);
  return (
    <group>
      <mesh position={[0, 1.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[4, 2.2, 3.2]} />
        <Mat color={PALETTE.log} />
      </mesh>
      <mesh geometry={roof} position={[0, 2.2, 0]} castShadow>
        <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.6, 1.62]}>
        <boxGeometry args={[0.7, 1.2, 0.05]} />
        <Mat color={PALETTE.dark} />
      </mesh>
      {[-1.2, 1.2].map((x) => (
        <mesh key={x} position={[x, 1.3, 1.62]}>
          <boxGeometry args={[0.55, 0.45, 0.05]} />
          <Mat color={PALETTE.window} emissive="#ffc46b" intensity={glow} />
        </mesh>
      ))}
      <group position={[2.6, 0, 1.2]}>
        <CommunityFlag colour={colour} />
      </group>
    </group>
  );
}

/** A village hall on its square (asset key `hall.village`): larger, with a bell cupola. */
export function VillageHallModel({ colour, glow, snow }: { colour: string; glow: number; snow: number }) {
  const roof = useMemo(() => prismGeometry(6.4, 4.8, 2.2), []);
  const roofColour = useMemo(() => new THREE.Color(PALETTE.roof).lerp(new THREE.Color('#eef3f7'), snow * 0.9).getStyle(), [snow]);
  return (
    <group>
      <mesh position={[0, 0.04, 0]} receiveShadow>
        <cylinderGeometry args={[6, 6, 0.08, 10]} />
        <Mat color={PALETTE.stone} />
      </mesh>
      <group position={[0, 0, -1.5]}>
        <mesh position={[0, 1.5, 0]} castShadow receiveShadow>
          <boxGeometry args={[5.8, 3, 4.2]} />
          <Mat color={PALETTE.canvas} />
        </mesh>
        <mesh geometry={roof} position={[0, 3, 0]} castShadow>
          <meshStandardMaterial color={roofColour} flatShading roughness={0.9} />
        </mesh>
        <mesh position={[0, 5.4, 0]} castShadow>
          <boxGeometry args={[0.9, 1.1, 0.9]} />
          <Mat color={PALETTE.canvas} />
        </mesh>
        <mesh position={[0, 0.75, 2.12]}>
          <boxGeometry args={[1, 1.5, 0.05]} />
          <Mat color={PALETTE.dark} />
        </mesh>
        {[-1.8, 1.8].map((x) => (
          <mesh key={x} position={[x, 1.8, 2.12]}>
            <boxGeometry args={[0.7, 0.6, 0.05]} />
            <Mat color={PALETTE.window} emissive="#ffc46b" intensity={glow} />
          </mesh>
        ))}
      </group>
      <group position={[3.6, 0, 2.6]}>
        <CommunityFlag colour={colour} />
      </group>
    </group>
  );
}
