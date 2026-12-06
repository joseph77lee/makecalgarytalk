import { useLayoutEffect, useMemo, useRef } from 'react';
import { Color, Euler, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { BoxPart, Layer } from '../assets/boxes';
import { bobCompile, flickerCompile, jetCompile, swayCompile } from './wind';

const swayKey = () => 'island-sway';
const bobKey = () => 'island-bob';
const jetKey = () => 'island-jet';
const flickerKey = () => 'island-flicker';

interface Props {
  parts: BoxPart[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Opacity of the faint `mist` layer (future land; dimmed at night so it does not glow). */
  mistOpacity?: number;
  /** Skip drawing when off screen (the boxes must sit together, e.g. one map area). */
  cull?: boolean;
}

/**
 * Draws box parts with one InstancedMesh per layer. A raw InstancedMesh is used
 * (instead of drei <Instances>) because drei re-uploads every instance matrix on
 * every frame; these boxes are static, so they are uploaded only when parts change.
 */
export function BoxBatch({ parts, castShadow = true, receiveShadow = true, mistOpacity = 0.16, cull = false }: Props) {
  const byLayer = useMemo(() => {
    const m: Record<Layer, BoxPart[]> = { solid: [], glow: [], ghost: [], mist: [], sway: [], bob: [], jet: [], flicker: [] };
    for (const p of parts) m[p.layer].push(p);
    return m;
  }, [parts]);

  return (
    <>
      {byLayer.solid.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.solid} castShadow={castShadow} receiveShadow={receiveShadow}>
          <meshStandardMaterial roughness={0.95} metalness={0} />
        </LayerMesh>
      )}
      {byLayer.sway.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.sway} castShadow={castShadow} receiveShadow={receiveShadow}>
          <meshStandardMaterial roughness={0.95} metalness={0} onBeforeCompile={swayCompile} customProgramCacheKey={swayKey} />
        </LayerMesh>
      )}
      {byLayer.bob.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.bob} castShadow={castShadow} receiveShadow={receiveShadow}>
          <meshStandardMaterial roughness={0.95} metalness={0} onBeforeCompile={bobCompile} customProgramCacheKey={bobKey} />
        </LayerMesh>
      )}
      {byLayer.jet.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.jet} castShadow={false} receiveShadow={false}>
          <meshStandardMaterial transparent opacity={0.78} depthWrite={false} roughness={0.3} onBeforeCompile={jetCompile} customProgramCacheKey={jetKey} />
        </LayerMesh>
      )}
      {byLayer.flicker.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.flicker} castShadow={false} receiveShadow={false}>
          <meshBasicMaterial toneMapped={false} onBeforeCompile={flickerCompile} customProgramCacheKey={flickerKey} />
        </LayerMesh>
      )}
      {byLayer.glow.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.glow} castShadow={false} receiveShadow={false}>
          <meshBasicMaterial toneMapped={false} />
        </LayerMesh>
      )}
      {byLayer.mist.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.mist} castShadow={false} receiveShadow={false}>
          <meshBasicMaterial transparent opacity={mistOpacity} depthWrite={false} toneMapped={false} />
        </LayerMesh>
      )}
      {byLayer.ghost.length > 0 && (
        <LayerMesh cull={cull} parts={byLayer.ghost} castShadow={false} receiveShadow={false}>
          <meshStandardMaterial transparent opacity={0.4} depthWrite={false} roughness={1} />
        </LayerMesh>
      )}
    </>
  );
}

const m4 = new Matrix4();
const q = new Quaternion();
const e = new Euler();
const pos = new Vector3();
const scl = new Vector3();
const col = new Color();

function LayerMesh({
  parts,
  castShadow,
  receiveShadow,
  cull = false,
  children,
}: {
  parts: BoxPart[];
  cull?: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<InstancedMesh>(null);
  // Capacity grows in powers of two so the mesh is rebuilt rarely.
  const capacity = 2 ** Math.ceil(Math.log2(Math.max(16, parts.length)));

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const hadColors = mesh.instanceColor !== null;
    parts.forEach((b, i) => {
      e.set(b.r?.[0] ?? 0, b.r?.[1] ?? 0, b.r?.[2] ?? 0);
      q.setFromEuler(e);
      m4.compose(pos.set(...b.p), q, scl.set(...b.s));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, col.set(b.c));
    });
    mesh.count = parts.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (cull) mesh.computeBoundingSphere();
    if (!hadColors) {
      // The shader must be recompiled once instance colours exist.
      const mat = mesh.material as { needsUpdate: boolean };
      mat.needsUpdate = true;
    }
  }, [parts, capacity, cull]);

  return (
    <instancedMesh
      key={capacity}
      ref={ref}
      args={[undefined, undefined, capacity]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={cull}
    >
      <boxGeometry />
      {children}
    </instancedMesh>
  );
}
