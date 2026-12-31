import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorMessage, showToast, useToasts } from './toast';

const texts = () => useToasts.getState().toasts.map((t) => `${t.tone}:${t.text}`);

describe('toasts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToasts.setState({ toasts: [], sheets: 0 });
  });
  afterEach(() => vi.useRealTimers());

  it('clears earlier errors when a success follows, but keeps other messages', () => {
    showToast('+3 Materials', 'reward');
    showToast('This item cannot be listed', 'error');
    showToast('Listed!');
    expect(texts()).toEqual(['reward:+3 Materials', 'info:Listed!']);
  });

  it('keeps errors next to each other and caps the stack at three', () => {
    showToast('First', 'error');
    showToast('Second', 'error');
    showToast('Third', 'error');
    showToast('Fourth', 'error');
    expect(texts()).toEqual(['error:Second', 'error:Third', 'error:Fourth']);
  });

  it('hides each toast after its time', () => {
    showToast('Saved');
    vi.advanceTimersByTime(3_499);
    expect(texts()).toEqual(['info:Saved']);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });

  it('counts open sheets and never goes below zero', () => {
    const s = useToasts.getState();
    s.sheetOpened();
    s.sheetOpened();
    s.sheetClosed();
    expect(useToasts.getState().sheets).toBe(1);
    s.sheetClosed();
    s.sheetClosed();
    expect(useToasts.getState().sheets).toBe(0);
  });

  it('starts error text with a capital letter', () => {
    expect(errorMessage(new Error('this item cannot be listed on the market'))).toBe('This item cannot be listed on the market');
    expect(errorMessage('already capital')).toBe('Already capital');
    expect(errorMessage(new Error(''))).toBe('');
    expect(errorMessage(new Error('🏠 address'))).toBe('🏠 address');
  });

  it('says plainly when the connection is lost, in every browser', () => {
    for (const raw of ['TypeError: Failed to fetch', 'TypeError: Load failed', 'TypeError: NetworkError when attempting to fetch resource.']) {
      expect(errorMessage(new Error(raw))).toBe('Could not connect. Check your internet and try again.');
    }
  });

  it('says plainly when a request was refused for lack of a sign-in', () => {
    for (const raw of ['permission denied for function market_reserve', 'sign in first', 'JWT expired']) {
      expect(errorMessage(new Error(raw))).toBe('Please sign in again.');
    }
    expect(errorMessage(new Error('sign in first to write'))).toBe('Sign in first to write');
  });
});
