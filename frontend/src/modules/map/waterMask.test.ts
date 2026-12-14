import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CITY, CITY_HALF } from './scene';

/** Decodes water.png (8-bit greyscale, written by build_terrain.py). */
function readMask(): { data: Uint8Array; n: number } {
  const b = readFileSync(resolve(__dirname, 'terrain/water.png'));
  let i = 8;
  let w = 0;
  const idat: Buffer[] = [];
  while (i < b.length) {
    const len = b.readUInt32BE(i);
    const type = b.toString('latin1', i + 4, i + 8);
    if (type === 'IHDR') w = b.readUInt32BE(i + 8);
    if (type === 'IDAT') idat.push(b.subarray(i + 8, i + 8 + len));
    i += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * w);
  let prev = new Uint8Array(w);
  for (let r = 0, p = 0; r < w; r++, p += w + 1) {
    const f = raw[p];
    const line = new Uint8Array(raw.subarray(p + 1, p + 1 + w));
    for (let x = 0; x < w; x++) {
      const a = x ? line[x - 1] : 0;
      const up = prev[x];
      const c = x ? prev[x - 1] : 0;
      if (f === 1) line[x] = (line[x] + a) & 255;
      else if (f === 2) line[x] = (line[x] + up) & 255;
      else if (f === 3) line[x] = (line[x] + ((a + up) >> 1)) & 255;
      else if (f === 4) {
        const pa = Math.abs(up - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + up - 2 * c);
        line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 255;
      }
    }
    out.set(line, r * w);
    prev = line;
  }
  return { data: out, n: w };
}

describe('drawn water (water.png)', () => {
  const { data, n } = readMask();
  const px = (x: number, z: number) => Math.floor(((z + CITY_HALF) / (CITY_HALF * 2)) * n) * n + Math.floor(((x + CITY_HALF) / (CITY_HALF * 2)) * n);
  // The pieces of connected water (4-neighbour).
  const label = new Int32Array(n * n).fill(-1);
  const sizes: number[] = [];
  for (let s = 0; s < n * n; s++) {
    if (data[s] < 128 || label[s] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    const stack = [s];
    label[s] = id;
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      const r = Math.floor(k / n);
      const c = k % n;
      for (const q of [c > 0 ? k - 1 : -1, c < n - 1 ? k + 1 : -1, r > 0 ? k - n : -1, r < n - 1 ? k + n : -1])
        if (q >= 0 && data[q] >= 128 && label[q] < 0) {
          label[q] = id;
          stack.push(q);
        }
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));

  it('joins the Bow, the Elbow and their creeks into one river system (no breaks)', () => {
    // Every point of the (simplified) Bow and Elbow outlines lies within a few pixels of the main water body.
    let checked = 0;
    let southChecked = 0;
    let southOff = 0;
    const off: string[] = [];
    const nearMain = (x: number, z: number) => {
      const k = px(x, z);
      for (let dr = -6; dr <= 6; dr++) for (let dc = -6; dc <= 6; dc++) if (label[k + dr * n + dc] === main) return true;
      return false;
    };
    // The Bow south of the fort square is narrowed to a channel along its middle (SOUTH_BOW in
    // build_terrain.py), so its old wide outline is checked more loosely there.
    const south = (x: number, z: number) => x > -100 && z > 160;
    for (const r of CITY.rivers.filter((v) => v.name !== 'Glenmore Reservoir')) {
      for (const [x, z] of r.ring) {
        if (Math.abs(x) > CITY_HALF - 8 || Math.abs(z) > CITY_HALF - 8) continue;
        const near = nearMain(x, z);
        if (south(x, z) && r.name === 'Bow River') {
          southChecked++;
          if (!near) southOff++;
          continue;
        }
        if (!near) off.push(`${r.name} ${x},${z}`);
        checked++;
      }
    }
    // Side channels left apart from the river once compressed are left out on purpose (they read
    // as a split river); everything else is joined.
    expect(off.length / checked, off.slice(0, 5).join('; ')).toBeLessThan(0.02);
    expect(southChecked).toBeGreaterThan(100);
    expect(southOff / southChecked).toBeLessThan(0.15);
    // The narrowed Bow still runs on to where it leaves the map in the south-east.
    const exit = CITY.rivers
      .filter((v) => v.name === 'Bow River')
      .flatMap((v) => v.ring)
      .filter(([x, z]) => Math.abs(x) < CITY_HALF - 8 && Math.abs(z) < CITY_HALF - 8 && south(x, z))
      .sort((a, b) => b[0] - a[0])[0];
    expect(nearMain(exit[0], exit[1]), `${exit}`).toBe(true);
    expect(checked).toBeGreaterThan(200);
    // The main system holds most of the water; the rest are ponds and lakes, not broken streams.
    const total = sizes.reduce((a, b) => a + b, 0);
    expect(sizes[main] / total).toBeGreaterThan(0.7);
  });
  it('has no dashed streams: few tiny separate pieces', () => {
    const tiny = sizes.filter((s) => s < 12).length;
    expect(tiny).toBeLessThan(10);
  });
});
