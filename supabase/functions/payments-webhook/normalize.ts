/**
 * A verified Stripe event reduced to what `payments_record` needs (pure; unit-tested). Handles the
 * older and the newer invoice shapes (subscription and metadata under `parent.subscription_details`
 * since Stripe's 2025 API versions). Events we do not use return null (acknowledged, not recorded).
 */
export interface Recorded {
  event_id: string;
  event_type: string;
  kind: 'paid' | 'invoice_paid' | 'subscription' | 'refunded';
  checkout_id?: string | null;
  ref?: string | null;
  payment_intent?: string | null;
  subscription_id?: string | null;
  amount_cents?: number | null;
  currency?: string | null;
  status?: string | null;
}

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const s = (v: unknown): string | null => (typeof v === 'string' && v ? v : typeof v === 'object' && v !== null && typeof (v as Obj).id === 'string' ? ((v as Obj).id as string) : null);
const n = (v: unknown): number | null => (typeof v === 'number' ? v : null);

export function normalize(event: { id: string; type: string; data: { object: unknown } }): Recorded | null {
  const x = o(event.data.object);
  const base = { event_id: event.id, event_type: event.type };
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const checkout = s(x.client_reference_id) ?? s(o(x.metadata).checkout_id);
      if (x.mode === 'subscription') {
        return { ...base, kind: 'subscription', checkout_id: checkout, subscription_id: s(x.subscription), status: 'active' };
      }
      if (x.payment_status !== 'paid') return null; // paid later: async_payment_succeeded follows
      return { ...base, kind: 'paid', checkout_id: checkout, ref: s(x.id), payment_intent: s(x.payment_intent), amount_cents: n(x.amount_subtotal) ?? n(x.amount_total), currency: s(x.currency) };
    }
    case 'invoice.paid': {
      const details = o(o(x.parent).subscription_details);
      const legacy = o(x.subscription_details);
      return {
        ...base,
        kind: 'invoice_paid',
        checkout_id: s(o(details.metadata).checkout_id) ?? s(o(legacy.metadata).checkout_id),
        subscription_id: s(details.subscription) ?? s(x.subscription),
        ref: s(x.id),
        payment_intent: s(x.payment_intent),
        amount_cents: n(x.subtotal) ?? n(x.amount_paid),
        currency: s(x.currency),
      };
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return { ...base, kind: 'subscription', checkout_id: s(o(x.metadata).checkout_id), subscription_id: s(x.id), status: s(x.status) };
    case 'charge.refunded':
      // Only a full refund ends the purchase; a partial one stays paid.
      return x.refunded === true ? { ...base, kind: 'refunded', payment_intent: s(x.payment_intent) } : null;
    default:
      return null;
  }
}
