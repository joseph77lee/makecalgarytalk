/**
 * Roads, crossings and village land on the map (requirement.md v2.3 §4.5, §10.2): each asset key
 * is one merged mesh, so the whole network is a few draw calls however many streets there are.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { DrawnRoad, VillagePlan } from './layout';
import { PALETTE } from './modelKit';
import { roadStyle, seasonColour, STONE_LAYER } from './roadAssets';
import { addStrip, crossings, emptyMesh, fordStones, roadMeshes, type Crossing, type StripMesh, type WetTest } from './roadMesh';
import { PLAZA } from './cityData';
import { PLAZA_RADIUS } from './layout';
import { groundHeight, type MapSeason, type Vec2 } from './scene';

function toGeometry(mesh: StripMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(mesh.colours, 3));
  // Flat ground pieces: every normal points up (no per-face lighting seams along the strips).
  const normals = new Float32Array(mesh.positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setIndex(mesh.indices);
  g.computeBoundingSphere();
  return g;
}

/** Lies on the ground: drawn over it without z-fighting (offset toward the camera). */
function GroundMesh({ mesh, layer = 1 }: { mesh: StripMesh; layer?: number }) {
  const geometry = useMemo(() => toGeometry(mesh), [mesh]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  if (!mesh.indices.length) return null;
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors roughness={1} polygonOffset polygonOffsetFactor={-layer} polygonOffsetUnits={-layer * 2} />
    </mesh>
  );
}

/** Trails, streets and lanes: one mesh per road asset key. */
export function RoadNetwork({ roads, season, snow }: { roads: DrawnRoad[]; season: MapSeason; snow: number }) {
  const meshes = useMemo(() => [...roadMeshes(roads, season, snow).entries()], [roads, season, snow]);
  return (
    <group>
      {meshes.map(([key, mesh]) => (
        <GroundMesh key={key} mesh={mesh} layer={key.endsWith('.trail') ? 3 : 2} />
      ))}
    </group>
  );
}

/** A small timber landing on each bank and the ferry raft, beside the ford by the fort. */
function FerryLanding({ c }: { c: Crossing }) {
  const dx = c.to[0] - c.from[0];
  const dz = c.to[1] - c.from[1];
  const len = Math.hypot(dx, dz) || 1;
  // Beside the ford, a few units downstream (to the trail's right).
  const side: Vec2 = [(-dz / len) * 3.2, (dx / len) * 3.2];
  const rot = Math.atan2(dx, dz);
  const a: Vec2 = [c.from[0] + side[0], c.from[1] + side[1]];
  const b: Vec2 = [c.to[0] + side[0], c.to[1] + side[1]];
  const mid: [number, number, number] = [(a[0] + b[0]) / 2, c.y + 0.6, (a[1] + b[1]) / 2];
  return (
    <group>
      {[a, b].map(([x, z], i) => (
        <group key={i} position={[x, Math.max(c.y, groundHeight(x, z)), z]} rotation={[0, rot + (i ? Math.PI : 0), 0]}>
          <mesh position={[0, 0.12, 0.6]} castShadow receiveShadow>
            <boxGeometry args={[1.6, 0.18, 1.8]} />
            <meshStandardMaterial color={PALETTE.log} flatShading />
          </mesh>
          {[-0.7, 0.7].map((px) => (
            <mesh key={px} position={[px, 0.35, 1.4]} castShadow>
              <cylinderGeometry args={[0.08, 0.08, 0.9, 5]} />
              <meshStandardMaterial color={PALETTE.dark} flatShading />
            </mesh>
          ))}
        </group>
      ))}
      {/* The raft waits near the fort bank. */}
      <group position={[a[0] + (dx / len) * 2.2, c.y + 0.05, a[1] + (dz / len) * 2.2]} rotation={[0, rot, 0]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.8, 0.22, 2.4]} />
          <meshStandardMaterial color={PALETTE.log} flatShading />
        </mesh>
      </group>
      {/* The rope across the river. */}
      <mesh position={mid} rotation={[0, rot, 0]}>
        <boxGeometry args={[0.04, 0.04, Math.hypot(b[0] - a[0], b[1] - a[1])]} />
        <meshStandardMaterial color="#5a4a36" />
      </mesh>
    </group>
  );
}

/** Stepping stones where drawn roads ford a river, and the ferry landing beside the Bow ford by the fort. */
export function Crossings({ roads, wet, bridges = false }: { roads: DrawnRoad[]; wet?: WetTest; bridges?: boolean }) {
  const list = useMemo(
    () => crossings(roads.filter((r) => !r.key.endsWith('.path')).map((r, i) => ({ id: `road-${i}`, points: r.points })), wet),
    [roads, wet],
  );
  if (bridges) return <RoadBridges list={list} />;
  return <Fords list={list} />;
}

/** Railway Era: timber road bridges on piers where the fords were (requirement §4.5). */
function RoadBridges({ list }: { list: Crossing[] }) {
  return (
    <group>
      {list.map((c) => {
        const dx = c.to[0] - c.from[0];
        const dz = c.to[1] - c.from[1];
        const len = Math.hypot(dx, dz) + 1.2;
        const rot = Math.atan2(dx, dz);
        const mid: [number, number, number] = [(c.from[0] + c.to[0]) / 2, c.y + 0.5, (c.from[1] + c.to[1]) / 2];
        const piers = Math.max(1, Math.floor(len / 2.2));
        return (
          <group key={c.lineId + c.from.join(',')} position={mid} rotation={[0, rot, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[1.5, 0.12, len]} />
              <meshStandardMaterial color="#7a5a3a" flatShading />
            </mesh>
            {[-0.72, 0.72].map((x) => (
              <mesh key={x} position={[x, 0.22, 0]} castShadow>
                <boxGeometry args={[0.06, 0.06, len]} />
                <meshStandardMaterial color="#5a4230" flatShading />
              </mesh>
            ))}
            {Array.from({ length: piers }, (_, i) => -len / 2 + ((i + 1) * len) / (piers + 1)).map((z) => (
              <mesh key={z} position={[0, -0.45, z]} castShadow>
                <boxGeometry args={[1.3, 0.9, 0.16]} />
                <meshStandardMaterial color="#5a4230" flatShading />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

/** Fort Era: stepping stones across the fords and the ferry landing. */
function Fords({ list }: { list: Crossing[] }) {
  const stones = useMemo(() => fordStones(list), [list]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    stones.forEach((st, i) => {
      m.compose(new THREE.Vector3(st.x, st.y, st.z), q.setFromAxisAngle(up, st.r), new THREE.Vector3(st.s, st.s * 0.4, st.s * 0.85));
      mesh.current!.setMatrixAt(i, m);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [stones]);
  return (
    <group>
      {stones.length > 0 && (
        <instancedMesh key={stones.length} ref={mesh} args={[undefined, undefined, stones.length]} castShadow receiveShadow>
          <icosahedronGeometry args={[1, 0]} />
          {/* In front of the water, which is itself drawn in front of the ground layers. */}
          <meshStandardMaterial color="#8d8a83" flatShading roughness={0.95} polygonOffset polygonOffsetFactor={-STONE_LAYER} polygonOffsetUnits={-STONE_LAYER * 2} />
        </instancedMesh>
      )}
      {list.filter((c) => c.ferry).map((c) => <FerryLanding key={c.lineId} c={c} />)}
    </group>
  );
}

/**
 * The plaza in front of the fort gate: a disc of trodden earth with a softly irregular edge,
 * lying on the ground (the root of every road, requirement v2.4 §10.2).
 */
export function Plaza({ season, snow, era = 'fort' }: { season: MapSeason; snow: number; era?: string }) {
  const mesh = useMemo(() => {
    const m = emptyMesh();
    const style = roadStyle(`road.${era}.plaza`);
    const c = new THREE.Color(seasonColour(style.colour, season, snow));
    const rings = 5;
    const around = 40;
    const at = (ring: number, k: number): number => {
      const a = (k / around) * Math.PI * 2;
      const edge = 1 + (0.09 * Math.sin(a * 7 + 1.3) * Math.cos(a * 3)) * (ring / rings);
      const r = (PLAZA_RADIUS * ring * edge) / rings;
      const x = PLAZA[0] + Math.cos(a) * r;
      const z = PLAZA[1] + Math.sin(a) * r;
      const shade = 1 + 0.05 * Math.sin(x * 1.7 + z * 2.3);
      m.positions.push(x, groundHeight(x, z) + style.lift, z);
      m.colours.push(c.r * shade, c.g * shade, c.b * shade);
      return m.positions.length / 3 - 1;
    };
    const centre = at(0, 0);
    let prev: number[] = Array.from({ length: around }, () => centre);
    for (let ring = 1; ring <= rings; ring++) {
      const row = Array.from({ length: around }, (_, k) => at(ring, k));
      for (let k = 0; k < around; k++) {
        const k2 = (k + 1) % around;
        m.indices.push(prev[k], row[k2], row[k]);
        if (ring > 1) m.indices.push(prev[k], prev[k2], row[k2]);
      }
      prev = row;
    }
    return m;
  }, [season, snow, era]);
  return <GroundMesh mesh={mesh} layer={2} />;
}

/** Splits a triangle until its edges are short, so it lies on the ground instead of cutting through it. */
function subdivide(a: Vec2, b: Vec2, c: Vec2, max: number, out: Vec2[]) {
  const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
  const ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const m = Math.max(ab, bc, ca);
  if (m <= max) {
    out.push(a, b, c);
    return;
  }
  const mid = (p: Vec2, q: Vec2): Vec2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (m === ab) {
    const p = mid(a, b);
    subdivide(a, p, c, max, out);
    subdivide(p, b, c, max, out);
  } else if (m === bc) {
    const p = mid(b, c);
    subdivide(a, b, p, max, out);
    subdivide(a, p, c, max, out);
  } else {
    const p = mid(c, a);
    subdivide(a, b, p, max, out);
    subdivide(p, b, c, max, out);
  }
}

/** Each village's real outline as its own land, with a darker edge (requirement.md v2.3 §10.2). */
export function VillageLand({ plans, season, snow }: { plans: VillagePlan[]; season: MapSeason; snow: number }) {
  const meshes = useMemo(() => {
    const fill = emptyMesh();
    const edge = emptyMesh();
    const land = roadStyle('land.fort.village');
    const rim = roadStyle('land.fort.village.edge');
    const colour = new THREE.Color(seasonColour(land.colour, season, snow));
    for (const plan of plans)
      for (const m of plan.members)
        for (const ring of m.outline) {
          const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
          const tris = THREE.ShapeUtils.triangulateShape(contour, []);
          const pts: Vec2[] = [];
          for (const [i, j, k] of tris) subdivide(ring[i], ring[j], ring[k], 4, pts);
          const base = fill.positions.length / 3;
          for (const [x, z] of pts) {
            fill.positions.push(x, groundHeight(x, z) + land.lift, z);
            fill.colours.push(colour.r, colour.g, colour.b);
          }
          for (let i = 0; i < pts.length; i++) fill.indices.push(base + i);
          addStrip(edge, [...ring, ring[0]], -0.18, 0.18, (x, z) => groundHeight(x, z) + rim.lift, seasonColour(rim.colour, season, snow), 1.5);
        }
    // Triangles are wound by the triangulator; make them face up.
    for (let t = 0; t < fill.indices.length; t += 3) {
      const [a, b, c] = [fill.indices[t], fill.indices[t + 1], fill.indices[t + 2]];
      const p = fill.positions;
      const cross = (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) - (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]);
      if (cross > 0) {
        fill.indices[t + 1] = c;
        fill.indices[t + 2] = b;
      }
    }
    return { fill, edge };
  }, [plans, season, snow]);
  return (
    <group>
      <GroundMesh mesh={meshes.fill} layer={1} />
      <GroundMesh mesh={meshes.edge} layer={2} />
    </group>
  );
}

