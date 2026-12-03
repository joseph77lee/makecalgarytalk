// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProgressBar } from './ProgressBar';

afterEach(cleanup);

const widths = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(':scope > span > span')].map((s) => s.style.width);

describe("construction bar with today's helps (v1.60 §7.6)", () => {
  it('draws the applied progress, then today as a lighter part', () => {
    const { container } = render(<ProgressBar progress={0.2} today={0.4} />);
    expect(widths(container)).toEqual(['20%', '40%']);
  });

  it('never runs past a full bar and ignores bad values', () => {
    expect(widths(render(<ProgressBar progress={0.8} today={0.6} />).container)).toEqual(['80%', '20%']);
    cleanup();
    expect(widths(render(<ProgressBar progress={Number.NaN} today={-1} />).container)).toEqual(['0%', '0%']);
    cleanup();
    expect(widths(render(<ProgressBar progress={1.5} />).container)).toEqual(['100%', '0%']);
  });
});
