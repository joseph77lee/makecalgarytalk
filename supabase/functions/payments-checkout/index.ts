/**
 * payments-checkout (requirement.md v2.7 §17): a signed-in resident starts a Stripe Checkout.
 * The database decides whether they may (18+, two weeks, Lv3, product, amount) in
 * `payments_prepare`; this function only opens the Stripe session and returns its URL.
 *
 * Secrets: STRIPE_SECRET_KEY (test key until launch), SITE_URL.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@23.3.0';
import { sessionParams, type Prepared } from './session.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'sign in first' }, 401);
  let input: { product?: string; amount_cents?: number };
  try {
    input = await req.json();
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const url = Deno.env.get('SUPABASE_URL')!;
  // As the resident: the database checks who may buy what.
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: prepared, error } = await asUser.rpc('payments_prepare', { product: input.product, amount_cents: input.amount_cents ?? null });
  if (error) return json({ error: error.message }, 400);
  const { data: who } = await asUser.auth.getUser();
  const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { httpClient: Stripe.createFetchHttpClient() });
  try {
    const session = await stripe.checkout.sessions.create(
      sessionParams(prepared as Prepared, Deno.env.get('SITE_URL') ?? 'https://makecalgarytalk.com', who.user?.email ?? null) as Stripe.Checkout.SessionCreateParams,
      { idempotencyKey: `checkout-${(prepared as Prepared).checkout_id}` },
    );
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    await service.rpc('payments_attach_session', { checkout_id: (prepared as Prepared).checkout_id, session_id: session.id });
    return json({ url: session.url });
  } catch (e) {
    console.error('payments-checkout failed', e instanceof Error ? e.message : String(e));
    return json({ error: 'Could not open the checkout. Try again in a moment.' }, 502);
  }
});
