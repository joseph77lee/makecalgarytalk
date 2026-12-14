/**
 * Supporting the site (requirement.md v2.7 §17): parsers for payments_me / payments_monument and
 * the call that opens Stripe Checkout (through the `payments-checkout` Edge Function).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface Product {
  key: string;
  name: string;
  kind: 'one_time' | 'monthly' | 'pack';
  amountCents: number | null;
  minCents: number | null;
}

export interface PaymentsMe {
  signedIn: boolean;
  offer: boolean;
  adult: boolean;
  covered: { percent: number; month: string };
  products: Product[];
  supporter: boolean;
  monthlyActive: string | null;
  skins: string[];
  monument: boolean;
}

/** What each product gives (shown before paying; never Materials or any advantage). */
export const PRODUCT_PERKS: Record<string, string> = {
  support_once: 'Your name on the Supporters’ Monument (if you want).',
  support_monthly_3: 'Monthly supporter badge and a lantern for your yard.',
  support_monthly_5: 'Monthly supporter badge and a lantern for your yard.',
  pack_499: 'Pioneer supporter badge and a pioneer flag for your yard.',
  pack_999: 'Pioneer badge, flag, and a golden roof for your house.',
  pack_1999: 'Pioneer badge, flag, golden and copper roofs for your house.',
};

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});

export function parsePaymentsMe(raw: unknown): PaymentsMe {
  const x = o(raw);
  const covered = o(x.covered);
  if (typeof covered.percent !== 'number') throw new Error('payments: bad covered');
  const products = Array.isArray(x.products)
    ? x.products.map((p) => {
        const q = o(p);
        if (typeof q.key !== 'string' || typeof q.name !== 'string' || !['one_time', 'monthly', 'pack'].includes(q.kind as string)) throw new Error('payments: bad product');
        return { key: q.key, name: q.name, kind: q.kind as Product['kind'], amountCents: typeof q.amount_cents === 'number' ? q.amount_cents : null, minCents: typeof q.min_cents === 'number' ? q.min_cents : null };
      })
    : [];
  return {
    signedIn: x.signed_in === true,
    offer: x.offer === true,
    adult: o(x.eligibility).adult === true,
    covered: { percent: covered.percent, month: typeof covered.month === 'string' ? covered.month : '' },
    products,
    supporter: x.supporter === true,
    monthlyActive: typeof x.monthly_active === 'string' ? x.monthly_active : null,
    skins: Array.isArray(x.skins) ? x.skins.filter((s): s is string => typeof s === 'string') : [],
    monument: x.monument === true,
  };
}

/** "$4.99", "from $3", "$3/month". */
export function priceText(p: Pick<Product, 'kind' | 'amountCents' | 'minCents'>): string {
  const cents = p.amountCents ?? p.minCents ?? 0;
  const d = cents / 100;
  const money = `$${Number.isInteger(d) ? d : d.toFixed(2)}`;
  return p.kind === 'monthly' ? `${money}/month` : p.amountCents === null ? `from ${money}` : money;
}

export async function fetchPaymentsMe(c: SupabaseClient): Promise<PaymentsMe> {
  const { data, error } = await c.rpc('payments_me');
  if (error) throw new Error(error.message);
  return parsePaymentsMe(data);
}

export async function fetchMonument(c: SupabaseClient): Promise<{ name: string; since: string }[]> {
  const { data, error } = await c.rpc('payments_monument');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data.filter((r) => typeof r?.name === 'string').map((r) => ({ name: r.name as string, since: String(r.since) })) : [];
}

export async function setMonument(c: SupabaseClient, on: boolean): Promise<PaymentsMe> {
  const { data, error } = await c.rpc('payments_set_monument', { opted_in: on });
  if (error) throw new Error(error.message);
  return parsePaymentsMe(data);
}

/** Opens Stripe Checkout (the Edge Function checks everything again on the server). */
export async function startCheckout(c: SupabaseClient, product: string, amountCents?: number): Promise<string> {
  const { data, error } = await c.functions.invoke('payments-checkout', { body: { product, amount_cents: amountCents ?? null } });
  if (error) {
    // The function's own message (e.g. "payments are for adults (18+)") is in the response body.
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
    throw new Error(body?.error ?? error.message);
  }
  if (typeof data?.url !== 'string') throw new Error('Could not open the checkout.');
  return data.url;
}
