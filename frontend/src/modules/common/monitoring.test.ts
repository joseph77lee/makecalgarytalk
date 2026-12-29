import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorEvent } from '@sentry/browser';
import { scrubEvent, scrubText } from './monitoring';

describe('scrubText', () => {
  it('takes out emails, tokens, link parameters, coordinates and phone numbers', () => {
    expect(scrubText('No user ann.lee+1@example.co')).toBe('No user [email]');
    expect(scrubText('bad jwt eyJhbGciOi.eyJzdWIi.sig-1')).toBe('bad jwt [token]');
    expect(scrubText('GET https://makecalgarytalk.com/?invite=ABCDEF12#access_token=x failed')).toBe('GET https://makecalgarytalk.com/ failed');
    expect(scrubText('at 51.04473, -114.07188')).toBe('at [number], [number]');
    expect(scrubText('call 403-555-0199 or (403) 555 0199')).toBe('call [number] or [number]');
  });
  it('keeps ordinary error text', () => {
    const text = "Cannot read properties of undefined (reading 'x') in step 42, error 500";
    expect(scrubText(text)).toBe(text);
  });
});

describe('scrubEvent', () => {
  it('drops who and what was done, and keeps what broke', () => {
    const event = {
      type: undefined,
      user: { id: 'u1', email: 'a@b.ca', ip_address: '1.2.3.4' },
      breadcrumbs: [{ message: 'typed text' }],
      extra: { body: 'secret' },
      request: { url: 'https://makecalgarytalk.com/?post=1#access_token=x', cookies: { a: 'b' } },
      exception: { values: [{ type: 'Error', value: 'bad a@b.ca' }] },
    } as unknown as ErrorEvent;
    const out = scrubEvent(event, { origin: 'https://makecalgarytalk.com', pathname: '/' }, 'UA');
    expect(out).toEqual({
      type: undefined,
      request: { url: 'https://makecalgarytalk.com/', headers: { 'User-Agent': 'UA' } },
      exception: { values: [{ type: 'Error', value: 'bad [email]' }] },
    });
  });
});

describe('startMonitoring', () => {
  const init = vi.fn();
  const captureException = vi.fn();
  const none = () => ({ name: 'x' });
  const sdk = { init, captureException, eventFiltersIntegration: none, functionToStringIntegration: none, globalHandlersIntegration: none, linkedErrorsIntegration: none, dedupeIntegration: none };
  type Load = Parameters<typeof import('./monitoring').startMonitoring>[1];
  const load = (async () => sdk) as unknown as Load;

  beforeEach(() => {
    vi.resetModules();
    init.mockReset();
    captureException.mockReset();
    vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { origin: 'https://x', pathname: '/' } }));
    vi.stubGlobal('navigator', { userAgent: 'UA' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stays off without a DSN', async () => {
    const m = await import('./monitoring');
    await m.startMonitoring(undefined, load);
    m.reportError(new Error('x'));
    expect(init).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });
  it('sends errors from before it was ready, then new ones, and at most 10 a page', async () => {
    const m = await import('./monitoring');
    const starting = m.startMonitoring('https://k@o1.ingest.sentry.io/1', load);
    const early = new Error('early');
    m.reportError(early);
    await starting;
    expect(captureException).toHaveBeenCalledWith(early);
    m.reportError(new Error('later'));
    expect(captureException).toHaveBeenCalledTimes(2);
    const { beforeSend } = init.mock.calls[0]![0] as { beforeSend: (e: object) => unknown };
    const results = Array.from({ length: 11 }, () => beforeSend({}));
    expect(results.filter(Boolean)).toHaveLength(10);
  });
  it('a blocked download changes nothing for the visitor', async () => {
    const m = await import('./monitoring');
    await expect(m.startMonitoring('https://k@o1.ingest.sentry.io/1', (() => Promise.reject(new Error('blocked'))) as Load)).resolves.toBeUndefined();
    expect(() => m.reportError(new Error('x'))).not.toThrow();
  });
});
