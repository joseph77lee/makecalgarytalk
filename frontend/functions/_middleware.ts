/**
 * Cloudflare Pages middleware: link previews for shared links (requirement §14, §20.2). Crawlers
 * (iMessage, WhatsApp, Facebook, Slack…) do not run the app, so for `?post=`, `?house=`,
 * `?community=` and `?invite=` the page's title and Open Graph tags are filled in here from the
 * public `growth_og` RPC (anon key; day-level public facts only). Everything else passes through.
 *
 * Runs only for `/` (`public/_routes.json`), so files never use up the daily Functions requests.
 *
 * Environment (Pages → Settings → Variables): SUPABASE_URL, SUPABASE_ANON_KEY.
 */
import { SECURITY_HEADERS } from '../src/app/securityHeaders';
import { injectMeta, metaTags, ogTarget, type OgMeta } from '../src/modules/growth/og';

interface Env {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

interface Context {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}

export async function onRequest(context: Context): Promise<Response> {
  const res = await withPreview(context);
  const headers = new Headers(res.headers);
  // `public/_headers` does not reach responses that pass through a Function.
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function withPreview({ request, env, next }: Context): Promise<Response> {
  const res = await next();
  const url = new URL(request.url);
  const target = request.method === 'GET' ? ogTarget(url.search) : null;
  if (!target || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  try {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/growth_og`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ kind: target.kind, id: target.id }),
      signal: AbortSignal.timeout(2500),
    });
    const meta = r.ok ? ((await r.json()) as OgMeta | null) : null;
    if (!meta || typeof meta.title !== 'string' || typeof meta.description !== 'string') return res;
    const html = injectMeta(await res.text(), metaTags(meta, url.toString(), `${url.origin}/og.png`));
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    return new Response(html, { status: res.status, headers });
  } catch {
    // A slow or failing preview never blocks the page.
    return res;
  }
}
