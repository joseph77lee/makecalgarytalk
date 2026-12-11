import { useEffect, useState } from 'react';
import cityWaterUrl from './cityWater.png';
import { fieldWet, type WetTest } from './roadMesh';
import { CITY_HALF, inFortSquare } from './scene';

/**
 * The city's drawn water as a test (decoded once from the same mask the rivers are drawn from), so
 * roads beyond the fort square stop exactly where the drawn rivers are. Null until it has loaded.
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
        if (inFortSquare(x, z)) return fieldWet(x, z);
        const c = Math.floor(((x + CITY_HALF) / (CITY_HALF * 2)) * n);
        const r = Math.floor(((z + CITY_HALF) / (CITY_HALF * 2)) * n);
        if (c < 0 || r < 0 || c >= n || r >= n) return false;
        return data[(r * n + c) * 4] > 127;
      };
      setTest(() => wet);
    };
    img.src = cityWaterUrl;
    return () => {
      live = false;
    };
  }, []);
  return test;
}
