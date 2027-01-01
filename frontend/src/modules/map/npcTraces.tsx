/**
 * What the settlement's work leaves to see (requirement.md v2.48 §4a, docs/npc-life.md §5): the
 * woodpile, full buckets by the doors, baskets on the table, washing on the line, the store's crates
 * and the carpenter's boards, as many as there are now (npcWork.ts), and the fixed things people work
 * at: the table, the horses' trough, the wash tub and the parked water cart. One instanced mesh each.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { loadProp } from './lifeModels';
import type { LifeEra } from './npcLife';
import { CABIN_HALF, CABINS, CART_TURN, COMMON_PLACES } from './npcPlaces';
import type { NpcSpec, NpcState, NpcWorld } from './npcSim';
import { STOCK_KEYS, STOCK_MAX, type Settlement, type StockKey } from './npcWork';
import { chessBoard, PERSON_SCALE, waterCart } from './personProps';
import { terrainHeight, type Vec2 } from './scene';

const LOG = new THREE.CylinderGeometry(0.085, 0.09, 1.05, 7).rotateX(Math.PI / 2);
const SHEET = new THREE.BoxGeometry(0.15, 0.24, 0.012);
const CRATE = new THREE.BoxGeometry(0.36, 0.3, 0.36);
const BOARD = new THREE.BoxGeometry(0.24, 0.05, 1.7);
const BASKET = new THREE.CylinderGeometry(0.16, 0.12, 0.15, 9);
const PAIL = new THREE.CylinderGeometry(0.12, 0.1, 0.2, 9);
const TOP: Record<StockKey, THREE.BufferGeometry> = { wood: LOG, water: PAIL, food: BASKET, washing: SHEET, goods: CRATE, boards: BOARD };
const PAINT: Record<StockKey, string> = { wood: '#7f5a3a', water: '#8a6a44', food: '#b0864e', washing: '#f0e8d8', goods: '#8a6a3a', boards: '#cba064' };
const SHEETS = ['#efe6d3', '#c9d8e8', '#e8d0c0', '#f4efe4', '#d5e0cf', '#e9ddc2'];
const WOOD = new THREE.MeshStandardMaterial({ color: '#8a6a44', flatShading: true, roughness: 0.95 });
const WATER = new THREE.MeshStandardMaterial({ color: '#5f93ad', flatShading: true, roughness: 0.35 });
const PAINTED = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
const TABLE_TOP = 0.42;

/** Where the n-th piece of a stock lies: x, y above the ground, z, turn. */
function place(k: StockKey, n: number, at: { laundress: Vec2; goods: Vec2; site: Vec2 }): [number, number, number, number] {
  const on = (x: number, z: number, y: number, turn = 0): [number, number, number, number] => [x, terrainHeight(x, z) + y, z, turn];
  switch (k) {
    case 'wood': {
      // Rows of four, each laid in the hollows of the one below.
      const row = Math.floor(n / 4);
      const i = (n % 4) + (row % 2) * 0.5;
      const [x, z] = COMMON_PLACES.woodpile;
      const [px, py, pz] = on(x, z, 0.09 + row * 0.155);
      return [px + (i - 1.75) * 0.18, py, pz, 0];
    }
    case 'water': {
      const c = Object.values(CABINS)[n % 5];
      const side = 0.85;
      const out = CABIN_HALF + 0.05;
      return on(c.at[0] + Math.sin(c.rotation) * out + Math.cos(c.rotation) * side, c.at[1] + Math.cos(c.rotation) * out - Math.sin(c.rotation) * side, 0.1);
    }
    case 'food':
      return on(COMMON_PLACES.table[0] - 0.6 + n * 0.4, COMMON_PLACES.table[1], TABLE_TOP + 0.1);
    case 'washing':
      return on(at.laundress[0] + 0.2 - 0.48 + n * 0.19, at.laundress[1] + 0.2, 0.56);
    case 'goods':
      return on(at.goods[0] + (n % 3) * 0.4, at.goods[1] + (n % 3) * 0.05, 0.15 + Math.floor(n / 3) * 0.3, n * 0.35);
    case 'boards':
      return on(at.site[0] + (n % 2) * 0.27, at.site[1], 0.03 + Math.floor(n / 2) * 0.055, 0.04 * n);
  }
}

export function NpcTraces({ world, specs, states, era, settlement }: { world: NpcWorld; specs: NpcSpec[]; states: NpcState[]; era: LifeEra; settlement: { current: Settlement | null } }) {
  const spots = useMemo(() => {
    const work = (job: string): Vec2 => specs.find((s) => s.job === job && s.community === null)?.work ?? world.plaza;
    const store = era === 'railway' ? (world.railway?.store ?? world.market) : work('trader');
    const site = work('carpenter');
    return { laundress: work('laundress'), goods: [store[0] + 0.7, store[1] + 0.5] as Vec2, site: [site[0] - 1.1, site[1] + 0.9] as Vec2 };
  }, [world, specs, era]);
  const refs = useRef<Partial<Record<StockKey, THREE.InstancedMesh | null>>>({});
  const water = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    for (const k of STOCK_KEYS) {
      const mesh = refs.current[k];
      if (!mesh) continue;
      for (let n = 0; n < STOCK_MAX[k]; n++) {
        const [x, y, z, turn] = place(k, n, spots);
        m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(0, turn, 0)), one);
        mesh.setMatrixAt(n, m);
        if (k === 'washing') mesh.setColorAt(n, new THREE.Color(SHEETS[n % SHEETS.length]));
        if (k === 'water') water.current?.setMatrixAt(n, m.setPosition(x, y + 0.095, z));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (water.current) water.current.instanceMatrix.needsUpdate = true;
  }, [spots]);
  const cart = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const s = settlement.current;
    if (!s) return;
    for (const k of STOCK_KEYS) {
      const mesh = refs.current[k];
      if (mesh) mesh.count = s.stocks[k];
    }
    if (water.current) water.current.count = s.stocks.water;
    // The cart stands by the river unless someone is out with it.
    if (cart.current) cart.current.visible = era === 'railway' && !states.some((p) => p.load === 'cart');
  });
  const cartGeo = useMemo(() => waterCart(), []);
  useEffect(() => () => cartGeo.dispose(), [cartGeo]);
  const board = useMemo(() => chessBoard(), []);
  useEffect(() => () => board.dispose(), [board]);
  const [barrel, setBarrel] = useState<THREE.BufferGeometry | null>(null);
  useEffect(() => {
    let alive = true;
    void loadProp('prop.barrel', 0.55).then((g) => alive && setBarrel(g));
    return () => {
      alive = false;
    };
  }, []);
  const ground = ([x, z]: Vec2): [number, number, number] => [x, terrainHeight(x, z), z];
  const tub: Vec2 = [spots.laundress[0] + 0.05, spots.laundress[1] - 0.45];
  return (
    <group>
      {STOCK_KEYS.map((k) => (
        <instancedMesh key={k} ref={(m) => { refs.current[k] = m; }} args={[TOP[k], undefined, STOCK_MAX[k]]} castShadow receiveShadow frustumCulled={false}>
          <meshStandardMaterial color={k === 'washing' ? '#ffffff' : PAINT[k]} flatShading roughness={0.95} />
        </instancedMesh>
      ))}
      <instancedMesh ref={water} args={[undefined, WATER, STOCK_MAX.water]} frustumCulled={false}>
        <cylinderGeometry args={[0.105, 0.105, 0.012, 9]} />
      </instancedMesh>
      <group position={ground(COMMON_PLACES.table)}>
        <mesh material={WOOD} position={[0, TABLE_TOP, 0]} castShadow receiveShadow><boxGeometry args={[1.8, 0.05, 0.6]} /></mesh>
        {[-0.75, 0.75].map((x) => <mesh key={x} material={WOOD} position={[x, TABLE_TOP / 2, 0]} castShadow><boxGeometry args={[0.07, TABLE_TOP, 0.5]} /></mesh>)}
      </group>
      <group position={ground(COMMON_PLACES.trough)}>
        <mesh material={WOOD} position={[0, 0.17, 0]} castShadow receiveShadow><boxGeometry args={[1.5, 0.3, 0.45]} /></mesh>
        <mesh material={WATER} position={[0, 0.322, 0]}><boxGeometry args={[1.38, 0.012, 0.33]} /></mesh>
      </group>
      {/* The chess board on a stump, a stool on either side. */}
      <group position={ground(COMMON_PLACES.chess)}>
        <mesh material={WOOD} position={[0, 0.17, 0]} castShadow receiveShadow><cylinderGeometry args={[0.2, 0.23, 0.34, 9]} /></mesh>
        <mesh geometry={board} material={PAINTED} position={[0, 0.35, 0]} castShadow />
        {[-0.62, 0.62].map((x) => <mesh key={x} material={WOOD} position={[x, 0.09, 0]} castShadow receiveShadow><cylinderGeometry args={[0.17, 0.19, 0.18, 8]} /></mesh>)}
      </group>
      <group position={ground(tub)}>
        <mesh material={WOOD} position={[0, 0.16, 0]} castShadow><cylinderGeometry args={[0.3, 0.25, 0.32, 10]} /></mesh>
        <mesh material={WATER} position={[0, 0.322, 0]}><cylinderGeometry args={[0.265, 0.265, 0.012, 10]} /></mesh>
      </group>
      {barrel && <mesh geometry={barrel} material={PAINTED} position={ground([COMMON_PLACES.table[0] + 1.3, COMMON_PLACES.table[1]])} castShadow />}
      <mesh ref={cart} geometry={cartGeo} material={PAINTED} position={ground(COMMON_PLACES.cart)} rotation={[0, CART_TURN, 0]} scale={PERSON_SCALE * 0.72} castShadow />
    </group>
  );
}
