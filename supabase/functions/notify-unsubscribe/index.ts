/**
 * notify-unsubscribe (requirement v2.45 §14): the mail app's own Unsubscribe button (RFC 8058 one-click)
 * posts here without a session; the token in the address is the proof. It turns off the kind of that
 * email. Only POST changes anything: mail scanners open links, so a GET goes to the page that asks.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { unsubscribePage } from '../notify-send/compose.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get('token') ?? '';
  const kind = url.searchParams.get('kind') ?? '';
  if (req.method === 'GET') {
    const site = Deno.env.get('SITE_URL') ?? 'https://makecalgarytalk.com';
    return new Response(null, { status: 303, headers: { location: unsubscribePage(site, token, kind) } });
  }
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!UUID.test(token) || !kind) return new Response('bad link', { status: 400 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('notify_unsubscribe', { token, kind });
  if (error) {
    console.error('notify-unsubscribe failed', error.message);
    return error.code === '22023' ? new Response('bad link', { status: 400 }) : new Response('try again later', { status: 502 });
  }
  return data ? new Response('unsubscribed') : new Response('unknown link', { status: 404 });
});
