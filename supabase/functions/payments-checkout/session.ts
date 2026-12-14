/**
 * The Stripe Checkout Session for one prepared checkout (pure; unit-tested from Vitest). Prices are
 * sent inline (no products to keep in sync in the Stripe dashboard), in CAD, tax added on top by
 * Stripe Tax (GST). The checkout id travels as client_reference_id and metadata on the session,
 * the payment and the subscription, so every later webhook finds its way back.
 */
export interface Prepared {
  checkout_id: string;
  product: string;
  name: string;
  kind: 'one_time' | 'monthly' | 'pack';
  amount_cents: number;
}

/** Stripe Tax code for the support and packs (operator to confirm with an accountant). */
export const TAX_CODE = 'txcd_10000000';

export function sessionParams(p: Prepared, siteUrl: string, email: string | null): Record<string, unknown> {
  const site = siteUrl.replace(/\/+$/, '');
  const monthly = p.kind === 'monthly';
  const metadata = { checkout_id: p.checkout_id, product: p.product };
  return {
    mode: monthly ? 'subscription' : 'payment',
    client_reference_id: p.checkout_id,
    metadata,
    ...(email ? { customer_email: email } : {}),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'cad',
          unit_amount: p.amount_cents,
          tax_behavior: 'exclusive',
          product_data: { name: p.name, tax_code: TAX_CODE },
          ...(monthly ? { recurring: { interval: 'month' } } : {}),
        },
      },
    ],
    automatic_tax: { enabled: true },
    ...(monthly ? { subscription_data: { metadata } } : { payment_intent_data: { metadata } }),
    success_url: `${site}/?support=thanks`,
    cancel_url: `${site}/?support=cancelled`,
  };
}
