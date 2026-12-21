// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LIVE_EVENTS, liveTopic, liveTradeId, subscribeTradeLive } from './live';

describe('live trade signals', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads only a string trade id from the payload', () => {
    expect(liveTradeId({ trade_id: 't1', id: 'x' })).toBe('t1');
    expect(liveTradeId({ trade_id: '' })).toBeNull();
    expect(liveTradeId({ trade_id: 3 })).toBeNull();
    expect(liveTradeId(null)).toBeNull();
    expect(liveTradeId('t1')).toBeNull();
  });

  it('listens on the resident’s private channel and catches up on connect, visibility and signals', async () => {
    const handlers: Record<string, (m: { payload?: unknown }) => void> = {};
    let statusCb: ((s: string) => void) | null = null;
    const channel = {
      on: vi.fn((_type: string, filter: { event: string }, cb: (m: { payload?: unknown }) => void) => {
        handlers[filter.event] = cb;
        return channel;
      }),
      subscribe: vi.fn((cb: (s: string) => void) => {
        statusCb = cb;
        return channel;
      }),
    };
    const client = {
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(async () => 'ok'),
      realtime: { setAuth: vi.fn(async () => undefined) },
    } as unknown as SupabaseClient;
    const got: (string | null)[] = [];
    const stop = subscribeTradeLive(client, 'u1', (id) => got.push(id));

    expect((client.channel as unknown as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([liveTopic('u1'), { config: { private: true } }]);
    expect(Object.keys(handlers).sort()).toEqual([...LIVE_EVENTS].sort());
    await vi.waitFor(() => expect(channel.subscribe).toHaveBeenCalled());
    statusCb!('SUBSCRIBED');
    handlers.trade_message({ payload: { trade_id: 't9' } });
    handlers.trade_update({ payload: { nope: 1 } });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(got).toEqual([null, 't9', null]);

    stop();
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(got).toHaveLength(3);
  });
});
