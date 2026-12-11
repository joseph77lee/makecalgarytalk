import { useEffect, useState } from 'react';
import waterUrl from './terrain/water.png';
import type { WetTest } from './roadMesh';
import { CITY_HALF } from './scene';

/**
 * The drawn water as a test (decoded once from the same mask the water is drawn from), so roads
 * stop and fords start exactly where the drawn rivers are. Null until it has loaded.
 */
export function useWaterMask(): WetTest | null {
  const [test, setTest] = useState<WetTest | null>(null);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx || !live) return;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height).data;
      const n = img.width;
      const wet: WetTest = (x, z) => {
        const c = Math.floor(((x + CITY_HALF) / (CITY_HALF * 2)) * n);
        const r = Math.floor(((z + CITY_HALF) / (CITY_HALF * 2)) * n);
        if (c < 0 || r < 0 || c >= n || r >= n) return false;
        return data[(r * n + c) * 4] > 127;
      };
      setTest(() => wet);
    };
    img.src = waterUrl;
    return () => {
      live = false;
    };
  }, []);
  return test;
}
