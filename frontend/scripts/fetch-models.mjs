#!/usr/bin/env node
/**
 * Downloads the Polyfork free models the map uses (src/modules/map/polyforkModels.json),
 * compresses them (dedup, flatten, join, weld, prune, meshopt) and writes them to public/models/
 * as <asset key>.glb. The folder is git-ignored: original Polyfork meshes are never committed
 * (requirement.md §19.6). Run before `npm run dev`, builds and e2e:
 *
 *   npm run fetch-models            (skips files that already exist)
 *   npm run fetch-models -- --force (downloads again)
 *   npm run fetch-models -- --strict (fails when a model is missing; used by `npm run build:pages`)
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const showcase = process.argv.includes('--showcase');
const manifestPath = showcase ? 'src/modules/map/showcaseModels.json' : 'src/modules/map/polyforkModels.json';
const manifest = JSON.parse(await readFile(resolve(root, manifestPath), 'utf8'));
const outDir = resolve(root, showcase ? 'public/models/showcase' : 'public/models');
const force = process.argv.includes('--force');

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

await mkdir(outDir, { recursive: true });
let failed = 0;
for (const [key, { polyfork, simplify: ratio, preserveBody }] of Object.entries(manifest.models)) {
  const out = resolve(outDir, `${key}.glb`);
  if (!force && (await stat(out).catch(() => null))) {
    console.log(`= ${key} (already there)`);
    continue;
  }
  try {
    const res = await fetch(`https://polyfork.dev/cdn/${polyfork}.glb`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = await io.readBinary(new Uint8Array(await res.arrayBuffer()));
    // Detailed characters are simplified (`simplify`: the share of vertices to keep) so many can
    // walk on a phone; skins and animation clips are kept.
    // When `preserveBody` is set, keep the `body` mesh (head/face/eyes) intact and simplify only garments.
    const bodyMeshes = new Set();
    if (preserveBody) {
      for (const node of doc.getRoot().listNodes()) {
        if (node.getName() === 'body' && node.getMesh()) bodyMeshes.add(node.getMesh());
      }
    }
    if (ratio && !preserveBody) {
      // Flat shading recomputes normals on the map; without them the corners weld and simplify.
      for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute('NORMAL', null);
    }
    const steps = [dedup(), flatten(), join(), weld()];
    if (ratio && !preserveBody) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }));
    await doc.transform(...steps);
    if (ratio && preserveBody) {
      for (const mesh of doc.getRoot().listMeshes()) {
        if (bodyMeshes.has(mesh)) continue;
        for (const prim of mesh.listPrimitives()) {
          const indices = prim.getIndices();
          const pos = prim.getAttribute('POSITION');
          if (!indices || !pos) continue;
          const srcIdx = new Uint32Array(indices.getArray());
          if (srcIdx.length <= 36) continue;
          const srcPos = new Float32Array(pos.getArray());
          const target = Math.min(srcIdx.length, Math.max(12, Math.floor((srcIdx.length / 3) * ratio) * 3));
          // Lock open borders (hems, cuffs, collars): collapsing them tears visible gaps into garments.
          const [dstIdx] = MeshoptSimplifier.simplify(srcIdx, srcPos, 3, target, 0.02, ['LockBorder']);
          indices.setArray(srcIdx.length < 65535 ? new Uint16Array(dstIdx) : dstIdx);
        }
      }
    }
    await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    const bytes = await io.writeBinary(doc);
    await writeFile(out, bytes);
    console.log(`+ ${key} ← ${polyfork} (${Math.round(bytes.byteLength / 1024)} KB)`);
  } catch (e) {
    failed++;
    console.error(`! ${key} ← ${polyfork}: ${e instanceof Error ? e.message : e}`);
  }
}
// The map falls back to code-built models for any key that is missing, so a failure is not fatal.
if (failed) {
  console.error(`${failed} model(s) not fetched; the map draws code-built houses for them.`);
  if (process.argv.includes('--strict')) process.exit(1);
}
