import { describe, expect, it } from 'vitest';
import { insideX } from './labelPlace';

describe('speech bubbles at the side of the screen', () => {
  it('leaves a bubble that fits where it is', () => {
    expect(insideX(195, 180, 390)).toBe(195);
  });
  it('slides one in from either side, with a small gap', () => {
    expect(insideX(388, 180, 390)).toBe(390 - 90 - 8);
    expect(insideX(2, 180, 390)).toBe(90 + 8);
  });
  it('centres one that is wider than the screen', () => {
    expect(insideX(10, 400, 390)).toBe(195);
  });
});
