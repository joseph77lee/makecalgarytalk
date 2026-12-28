// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BROWSE_TOPIC, subscribeBrowseLive } from './live';
import { useMarket } from './store';

describe('live Browse list (requirement v2.33)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('listens on the shared private channel, catches up, and closes before opening again', async () => {
    let handler = () => {};
    let status: (s: string) => void = () => {};
    let finishClosing: (v: string) => void = () => {};
    const channel = {
      on: vi.fn((_t: string, _f: unknown, cb: () => void) => ((handler = cb), channel)),
      subscribe: vi.fn((cb: (s: string) => void) => ((status = cb), channel)),
    };
    const make = vi.fn((_topic: string, _config: unknown) => channel);
    const client = {
      channel: make,
      removeChannel: vi.fn(() => new Promise<string>((r) => (finishClosing = r))),
      realtime: { setAuth: vi.fn(async () => undefined) },
    } as unknown as SupabaseClient;
    const signal = vi.fn();
    const stop = subscribeBrowseLive(client, signal);
    await vi.advanceTimersByTimeAsync(1);
    expect(make).toHaveBeenCalledWith(BROWSE_TOPIC, { config: { private: true } });
    status('SUBSCRIBED');
    handler();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(signal).toHaveBeenCalledTimes(3);

    stop();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(signal).toHaveBeenCalledTimes(3);
    const stopAgain = subscribeBrowseLive(client, signal);
    await vi.advanceTimersByTimeAsync(1);
    expect(make).toHaveBeenCalledTimes(1);
    finishClosing('ok');
    await vi.advanceTimersByTimeAsync(1);
    expect(make).toHaveBeenCalledTimes(2);
    stopAgain();
    finishClosing('ok');
  });

  it('turns a burst of signals into one read, then waits 3 seconds', async () => {
    const loadListings = vi.fn(async () => undefined);
    useMarket.setState({ loadListings });
    const client = {} as SupabaseClient;
    for (let i = 0; i < 20; i += 1) useMarket.getState().browseSignal(client);
    await vi.advanceTimersByTimeAsync(800);
    expect(loadListings).toHaveBeenCalledTimes(1);
    useMarket.getState().browseSignal(client);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(loadListings).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(loadListings).toHaveBeenCalledTimes(2);
  });
});
