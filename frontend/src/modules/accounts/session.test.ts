// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { watchedFetch } from '../common';
import { checkSession } from './session';
import { useAccount } from './store';

type Answer = { data: { session: unknown }; error: { name: string; status?: number } | null };
const here: Answer = { data: { session: { user: { email: 'ann@x.local' } } }, error: null };
const none: Answer = { data: { session: null }, error: null };
const offline: Answer = { data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0 } };
const rejected: Answer = { data: { session: null }, error: { name: 'AuthApiError', status: 400 } };

function fake(session: Answer, refresh: Answer = here) {
  let emit: (event: string, s: unknown) => void = () => {};
  const state = { session, refresh };
  const auth = {
    getSession: vi.fn(async () => state.session),
    refreshSession: vi.fn(async () => state.refresh),
    onAuthStateChange: (cb: typeof emit) => {
      emit = cb;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    },
  };
  const client = { auth, rpc: vi.fn(async () => ({ data: null, error: { message: 'not needed' } })) } as unknown as SupabaseClient;
  return { client, auth, state, emit: (e: string, s: unknown) => emit(e, s) };
}

describe('checkSession', () => {
  it('knows a session that is there, gone, refused or simply offline', async () => {
    expect(await checkSession(fake(here).client, false)).toBe('ok');
    expect(await checkSession(fake(none).client, false)).toBe('gone');
    expect(await checkSession(fake(rejected).client, false)).toBe('gone');
    expect(await checkSession(fake(offline).client, false)).toBe('unknown');
    expect(await checkSession(fake(here, here).client, true)).toBe('ok');
    expect(await checkSession(fake(here, rejected).client, true)).toBe('gone');
    expect(await checkSession(fake(here, offline).client, true)).toBe('unknown');
  });
  it('refreshes only after a refused request', async () => {
    const f = fake(here);
    await checkSession(f.client, false);
    expect(f.auth.refreshSession).not.toHaveBeenCalled();
  });
});

describe('a lost sign-in', () => {
  let stop = () => {};
  beforeEach(() => {
    vi.useFakeTimers();
    useAccount.setState({ status: 'loading', email: null, profile: null, error: null, ended: false });
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const signIn = async (f: ReturnType<typeof fake>) => {
    stop = useAccount.getState().start(f.client);
    f.emit('SIGNED_IN', { user: { email: 'ann@x.local' } });
    await vi.advanceTimersByTimeAsync(1);
    expect(useAccount.getState().status).toBe('signedIn');
  };
  const refuse = async (status: number, url = 'http://x/rest/v1/rpc/market_reserve') => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));
    await watchedFetch(url);
    await vi.advanceTimersByTimeAsync(1);
  };
  const now = () => ({ status: useAccount.getState().status, ended: useAccount.getState().ended });

  it('is noticed when the server refuses a request', async () => {
    const f = fake(here);
    await signIn(f);
    f.state.session = none;
    await refuse(401);
    expect(now()).toEqual({ status: 'signedOut', ended: true });
    expect(useAccount.getState().profile).toBeNull();
  });
  it('is noticed when the page is shown again', async () => {
    const f = fake(here);
    await signIn(f);
    f.state.session = none;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toEqual({ status: 'signedOut', ended: true });
  });
  it('is not assumed for a 403, another address, or while offline', async () => {
    const f = fake(here);
    await signIn(f);
    f.state.session = none;
    await refuse(403);
    await refuse(401, 'http://x/auth/v1/token');
    expect(now()).toEqual({ status: 'signedIn', ended: false });
    f.state.session = offline;
    await refuse(401);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toEqual({ status: 'signedIn', ended: false });
  });
  it('asks once for many refused requests', async () => {
    const f = fake(here);
    await signIn(f);
    await refuse(401);
    await refuse(401);
    await refuse(401);
    expect(f.auth.refreshSession).toHaveBeenCalledTimes(1);
  });
  it('is said after signing out elsewhere, but not after my own sign-out', async () => {
    const f = fake(here);
    await signIn(f);
    f.emit('SIGNED_OUT', null);
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toEqual({ status: 'signedOut', ended: true });
    f.emit('SIGNED_IN', { user: { email: 'ann@x.local' } });
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toEqual({ status: 'signedIn', ended: false });
    useAccount.getState().leaving();
    f.emit('SIGNED_OUT', null);
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toEqual({ status: 'signedOut', ended: false });
  });
  it('is not said to someone who was never signed in here', async () => {
    const f = fake(none);
    stop = useAccount.getState().start(f.client);
    f.emit('INITIAL_SESSION', null);
    await vi.advanceTimersByTimeAsync(1);
    expect(now()).toEqual({ status: 'signedOut', ended: false });
  });
});
