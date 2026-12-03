import { describe, expect, it } from 'vitest';
import { opaqueBox } from './capture';

describe('island picture crop', () => {
  it('finds the box of visible pixels', () => {
    const w = 4, h = 3;
    const data = new Uint8ClampedArray(w * h * 4);
    data[(1 * w + 1) * 4 + 3] = 255;
    data[(2 * w + 2) * 4 + 3] = 255;
    expect(opaqueBox(data, w, h)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
  });
  it('nothing visible → null; nearly transparent pixels are ignored', () => {
    const data = new Uint8ClampedArray(2 * 2 * 4);
    data[3] = 5;
    expect(opaqueBox(data, 2, 2)).toBeNull();
  });
});
