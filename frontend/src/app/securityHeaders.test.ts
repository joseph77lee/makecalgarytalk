import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../functions/_middleware';
import { SECURITY_HEADERS } from './securityHeaders';

const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

describe('security headers', () => {
  it('public/_headers has the same headers, within Cloudflare’s 2,000 characters a line', () => {
    const lines = read('public/_headers').split('\n');
    const all = lines.slice(lines.indexOf('/*') + 1, lines.indexOf(''));
    expect(all.map((l) => l.trim())).toEqual(Object.entries(SECURITY_HEADERS).map(([k, v]) => `${k}: ${v}`));
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThan(2000);
  });
  it('the page loads nothing from another site by itself', () => {
    expect(read('index.html')).not.toMatch(/<(?:script|link)[^>]+https?:/);
  });
  it('the preview function runs only for the page itself', () => {
    expect(JSON.parse(read('public/_routes.json'))).toEqual({ version: 1, include: ['/'], exclude: [] });
  });
});

describe('Pages middleware', () => {
  const page = () => Promise.resolve(new Response('<html><head><title>T</title></head></html>', { headers: { 'content-type': 'text/html' } }));
  const call = (search: string, env = {}) => onRequest({ request: new Request(`https://makecalgarytalk.com/${search}`), env, next: page });

  it('adds the headers to a plain page', async () => {
    const res = await call('');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(k)).toBe(v);
    expect(await res.text()).toContain('<title>T</title>');
  });
  it('adds them to a shared link too, with its own title', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ title: 'Ann’s post', description: 'd' })));
    const res = await call('?community=MAH', { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'k' });
    vi.unstubAllGlobals();
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(await res.text()).toContain('<title>Ann’s post</title>');
  });
});
