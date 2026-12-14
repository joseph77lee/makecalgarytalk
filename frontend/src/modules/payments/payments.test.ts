import { describe, expect, it } from 'vitest';
import { sessionParams, TAX_CODE } from '../../../../supabase/functions/payments-checkout/session';
import { normalize } from '../../../../supabase/functions/payments-webhook/normalize';
import { parsePaymentsMe, priceText } from './payments';

type Params = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('Stripe checkout session', () => {
  const prepared = { checkout_id: 'ck_1', product: 'pack_999', name: 'Supporter pack: Golden roof', kind: 'pack' as const, amount_cents: 999 };
  it('sends a one-time pack in CAD with Stripe Tax and the checkout id everywhere', () => {
    const p = sessionParams(prepared, 'https://makecalgarytalk.com/', 'ann@example.com') as Params;
    expect(p.mode).toBe('payment');
    expect(p.client_reference_id).toBe('ck_1');
    expect(p.payment_intent_data.metadata.checkout_id).toBe('ck_1');
    expect(p.automatic_tax).toEqual({ enabled: true });
    expect(p.line_items[0].price_data).toMatchObject({ currency: 'cad', unit_amount: 999, tax_behavior: 'exclusive', product_data: { tax_code: TAX_CODE } });
    expect(p.line_items[0].price_data.recurring).toBeUndefined();
    expect(p.success_url).toBe('https://makecalgarytalk.com/?support=thanks');
    expect(p.customer_email).toBe('ann@example.com');
  });
  it('makes monthly support a subscription carrying the checkout id', () => {
    const p = sessionParams({ ...prepared, kind: 'monthly', amount_cents: 500 }, 'https://x', null) as Params;
    expect(p.mode).toBe('subscription');
    expect(p.line_items[0].price_data.recurring).toEqual({ interval: 'month' });
    expect(p.subscription_data.metadata.checkout_id).toBe('ck_1');
    expect(p.customer_email).toBeUndefined();
  });
});

describe('Stripe webhook events', () => {
  const ev = (type: string, object: unknown) => ({ id: 'evt_1', type, data: { object } });
  it('records a paid one-time checkout before tax', () => {
    expect(
      normalize(ev('checkout.session.completed', { id: 'cs_1', mode: 'payment', payment_status: 'paid', client_reference_id: 'ck_1', payment_intent: 'pi_1', amount_subtotal: 999, amount_total: 1049, currency: 'cad' })),
    ).toEqual({ event_id: 'evt_1', event_type: 'checkout.session.completed', kind: 'paid', checkout_id: 'ck_1', ref: 'cs_1', payment_intent: 'pi_1', amount_cents: 999, currency: 'cad' });
  });
  it('waits for delayed payments, and starts subscriptions', () => {
    expect(normalize(ev('checkout.session.completed', { id: 'cs_1', mode: 'payment', payment_status: 'unpaid' }))).toBeNull();
    expect(normalize(ev('checkout.session.completed', { id: 'cs_2', mode: 'subscription', subscription: 'sub_1', metadata: { checkout_id: 'ck_2' } }))).toMatchObject({
      kind: 'subscription', subscription_id: 'sub_1', checkout_id: 'ck_2', status: 'active',
    });
  });
  it('reads invoices in the new and the old shape', () => {
    const newer = normalize(ev('invoice.paid', { id: 'in_1', subtotal: 500, currency: 'cad', parent: { subscription_details: { subscription: 'sub_1', metadata: { checkout_id: 'ck_2' } } } }));
    expect(newer).toMatchObject({ kind: 'invoice_paid', subscription_id: 'sub_1', checkout_id: 'ck_2', ref: 'in_1', amount_cents: 500 });
    const older = normalize(ev('invoice.paid', { id: 'in_2', subtotal: 500, currency: 'cad', subscription: 'sub_1', subscription_details: { metadata: { checkout_id: 'ck_2' } }, payment_intent: 'pi_9' }));
    expect(older).toMatchObject({ subscription_id: 'sub_1', checkout_id: 'ck_2', payment_intent: 'pi_9' });
  });
  it('tracks subscription status, full refunds only, and ignores the rest', () => {
    expect(normalize(ev('customer.subscription.deleted', { id: 'sub_1', status: 'canceled', metadata: {} }))).toMatchObject({ kind: 'subscription', subscription_id: 'sub_1', status: 'canceled' });
    expect(normalize(ev('charge.refunded', { refunded: true, payment_intent: 'pi_1' }))).toMatchObject({ kind: 'refunded', payment_intent: 'pi_1' });
    expect(normalize(ev('charge.refunded', { refunded: false, payment_intent: 'pi_1' }))).toBeNull();
    expect(normalize(ev('customer.created', {}))).toBeNull();
  });
});

describe('support card', () => {
  it('reads my state and formats prices', () => {
    const me = parsePaymentsMe({
      signed_in: true, offer: true, eligibility: { adult: true }, covered: { percent: 54, month: 'December' },
      products: [{ key: 'support_monthly_3', name: 'Monthly', kind: 'monthly', amount_cents: 300, min_cents: null }],
      supporter: false, monthly_active: null, skins: ['gold'], monument: false,
    });
    expect(me.products[0].kind).toBe('monthly');
    expect(me.skins).toEqual(['gold']);
    expect(priceText({ kind: 'monthly', amountCents: 300, minCents: null })).toBe('$3/month');
    expect(priceText({ kind: 'one_time', amountCents: null, minCents: 300 })).toBe('from $3');
    expect(priceText({ kind: 'pack', amountCents: 999, minCents: null })).toBe('$9.99');
    expect(() => parsePaymentsMe({ covered: {} })).toThrow();
  });
});
