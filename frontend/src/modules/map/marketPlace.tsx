/**
 * The market lot (requirement.md v2.6 §13.1, §13.3). While the marketplace is off: stakes and a
 * silhouette. Once it opens: a covered market hall at the back of the lot and, in front, a stall for
 * each of the busiest traders, dressed by their completed trades (tier 1/2/3 at 1/5/15 trades: plain
 * awning, bigger stall, shingle-roofed stall). Polyfork free models through asset keys.
 */
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { loadLifeModel, makeActor, type LifeModel } from './lifeModels';
import { MarketLotModel } from './models';
import { MARKET_HALF, MARKET_LOT, terrainHeight } from './scene';
import { marketLayout, type MapStall } from './marketLayout';

function useModel(key: string): LifeModel | null {
  const [model, setModel] = useState<LifeModel | null>(null);
  useEffect(() => {
    let alive = true;
    void loadLifeModel(key).then((m) => alive && setModel(m));
    return () => {
      alive = false;
    };
  }, [key]);
  return model;
}

function Placed({ assetKey, x, z, rotation }: { assetKey: string; x: number; z: number; rotation: number }) {
  const model = useModel(assetKey);
  const root = useMemo(() => (model ? makeActor(model).root : null), [model]);
  if (!root) return null;
  return (
    <group position={[x, terrainHeight(x, z) - 0.03, z]} rotation={[0, rotation, 0]}>
      <primitive object={root} />
    </group>
  );
}

export function MarketPlace({ open, stalls, onOpen }: { open: boolean; stalls: MapStall[]; onOpen?: () => void }) {
  const layout = useMemo(() => marketLayout(stalls.length), [stalls.length]);
  if (!open) {
    return (
      <group position={[MARKET_LOT[0], terrainHeight(MARKET_LOT[0], MARKET_LOT[1]), MARKET_LOT[1]]}>
        <MarketLotModel half={MARKET_HALF} />
      </group>
    );
  }
  const tap = (e: { delta: number; stopPropagation: () => void }) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    onOpen?.();
  };
  return (
    <group onClick={tap}>
      <Placed assetKey="building.market_hall" {...layout.hall} />
      {layout.stalls.map((s, i) => (
        <Placed key={stalls[i].key} assetKey={`stall.t${stalls[i].tier}`} {...s} />
      ))}
      {/* A generous invisible tap target over the whole lot. */}
      <mesh position={[MARKET_LOT[0], terrainHeight(MARKET_LOT[0], MARKET_LOT[1]) + 1.5, MARKET_LOT[1]]} visible={false}>
        <boxGeometry args={[MARKET_HALF * 2, 3, MARKET_HALF * 2]} />
        <meshBasicMaterial side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
