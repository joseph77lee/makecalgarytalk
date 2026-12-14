/**
 * payments-webhook (requirement.md v2.7 §17): Stripe calls this for checkout, invoice,
 * subscription and refund events. The signature is verified on the raw body; the essential fields
 * go to `payments_record` (service role), which records each event once — Stripe's retries and
 * duplicate deliveries change nothing.
 *
 * Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. JWT check is off (config.toml): Stripe
 * authenticates with its signature.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@23.3.0';
import { normalize } from './normalize.ts';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { httpClient: Stripe.createFetchHttpClient() });
const crypto = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  const signature = req.headers.get('Stripe-Signature');
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  if (!signature || !secret) return new Response('missing signature', { status: 400 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, secret, undefined, crypto);
  } catch {
    return new Response('bad signature', { status: 400 });
  }
  const record = normalize(event as unknown as { id: string; type: string; data: { object: unknown } });
  if (!record) return Response.json({ received: true, recorded: false });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('payments_record', record);
  if (error) {
    // 500 makes Stripe retry later (e.g. the checkout row is not visible yet).
    console.error('payments-webhook record failed', event.id, error.message);
    return new Response('not recorded', { status: 500 });
  }
  return Response.json({ received: true, result: data });
});
