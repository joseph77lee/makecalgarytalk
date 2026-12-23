import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ADULT_WORDING,
  endLabel,
  handoverText,
  lastOfferCents,
  myListingState,
  needsMe,
  parseListing,
  parseMe,
  parseMyListing,
  parsePrice,
  parseStalls,
  parseTrade,
  parseTradeMessage,
  parseVerification,
  payLine,
  paymentLabel,
  placeLabel,
  priceLabel,
  sortActive,
  stageLabel,
  trustLine,
  type Trade,
} from './market';

const trust = { neighbours: 2, completed: 3, trusted: false, verified: true };
const listing = {
  id: 'l1', kind: 'sell', title: 'Snow shovel', body: 'Barely used', price_cents: 1550, status: 'open', handover: 'either', pay_cash: true, pay_etransfer: false,
  reserved: false, done: false, done_outside: false, watching: false, seller_name: 'Ann',
  seller_trust: trust, mine: false, community_name: 'Mahogany', day: '2026-12-14', days_ago: 0, warnings: ['prepayment', 'other'], hidden: false,
};
// A live chat as the server sends it (requirement v2.18 trade_json).
const chatRaw = {
  id: 't1', listing_id: 'l1', listing_title: 'Snow shovel', listing_kind: 'sell', listing_price_cents: 1500, listing_handover: 'either',
  listing_pay_cash: true, listing_pay_etransfer: true,
  listing_under_review: false, listing_state: 'open', reserved_with_name: null, done_outside: false, role: 'other', i_give: false,
  with_name: 'Ann', with_left: false, with_trust: trust, with_reply_bucket: null, status: 'live', end_reason: null, ended_by_me: false,
  ended_by_them: false, ended_local: null, appointment: null, appt_cancelled_by_them: false, released_by_them: false, home_allowed: true,
  meet_allowed: true, pickup_note: null, address_sent: false, address_until_local: null,
  can_share_address: false, picked_up: false, prompt: null, can_propose: true, can_reserve: false, can_release: false, can_complete: false,
  can_not_me: false, my_review: null, my_note: null, they_reviewed: false, reviews_revealed: false, their_review: null, their_note: null,
  can_review: false, review_until_local: null, i_reported_no_show: false, can_report_no_show: false, watching: false,
  suggest_day: '2026-12-22', suggest_time: '14:00', message_count: 2, last_message: 'See you at 2:30!', unread: false,
};

describe('market parsers', () => {
  it('reads a listing with its handover, payment and state, keeping only known scam warnings', () => {
    const l = parseListing(listing);
    expect(l.priceCents).toBe(1550);
    expect(l.warnings).toEqual(['prepayment']);
    expect(l.handover).toBe('either');
    expect(l).toMatchObject({ payCash: true, payEtransfer: false });
    expect(l.sellerTrust).toEqual({ neighbours: 2, completed: 3, trusted: false, verified: true });
    expect(parseListing({ ...listing, handover: 'drone' }).handover).toBe('home');
    expect(() => parseListing({ ...listing, kind: 'auction' })).toThrow();
    expect(() => parseListing({ ...listing, seller_trust: null })).toThrow();
  });
  it('reads my state signed in and signed out, with listings available again', () => {
    expect(parseMe({ open: true, signed_in: false })).toMatchObject({ open: true, signedIn: false, canPost: [], trust: null, unreadCount: 0, availableAgain: [] });
    const me = parseMe({
      open: true, signed_in: true, adult: true, verified: true, can_post: ['sell', 'free', 'swap', 'looking'], trust, community_code: 'MAH',
      unread_count: 2, available_again: [{ id: 'l9', title: 'Bike pump' }],
    });
    expect(me.canPost).toEqual(['sell', 'free', 'swap', 'looking']);
    expect(me.availableAgain).toEqual([{ id: 'l9', title: 'Bike pump' }]);
    expect(() => parseMe({ open: true, signed_in: true, can_post: ['steal'], trust })).toThrow();
  });
  it('reads a chat: appointment, reservation, prompt, pickup address and reviews', () => {
    const t = parseTrade({
      ...chatRaw,
      listing_state: 'reserved_me', role: 'owner', i_give: true, prompt: 'after_meet', can_complete: true, can_release: true,
      appointment: { by_me: false, ok: true, pickup_kind: 'home', place: null, meet_local: 'Tue Dec 22, 6:00 PM', meet_day: '2026-12-22', passed: true, expired: false },
      pickup_note: '5 Auburn Bay Ave', address_sent: true, address_until_local: 'Thu Dec 24, 6:00 PM', can_share_address: true,
    });
    expect(t).toMatchObject({ listingState: 'reserved_me', iGive: true, prompt: 'after_meet', canComplete: true, pickupNote: '5 Auburn Bay Ave' });
    expect(t.appointment).toMatchObject({ ok: true, pickupKind: 'home', place: null, meetLocal: 'Tue Dec 22, 6:00 PM', passed: true });
    expect(t).toMatchObject({ addressSent: true, addressUntilLocal: 'Thu Dec 24, 6:00 PM', listingPayCash: true, listingPayEtransfer: true, homeAllowed: true });
    const met = parseTrade({ ...chatRaw, appointment: { by_me: true, ok: false, pickup_kind: 'meet', place: 'Sobeys parking lot', meet_local: 'x', meet_day: 'y', passed: false, expired: false } });
    expect(met.appointment).toMatchObject({ pickupKind: 'meet', place: 'Sobeys parking lot' });
    expect(stageLabel(t)).toBe('Your answer needed');
    const done = parseTrade({ ...chatRaw, status: 'done', listing_state: 'done_me', can_review: true, they_reviewed: true });
    expect(stageLabel(done)).toBe('Sold · review?');
    expect(() => parseTrade({ ...chatRaw, status: 'proposed' })).toThrow();
    expect(() => parseTrade({ ...chatRaw, prompt: 'answer' })).toThrow();
    expect(() => parseTrade({ ...chatRaw, end_reason: 'disputed' })).toThrow();
  });
  it('reads trade messages and keeps known scam warnings', () => {
    const m = parseTradeMessage({
      id: 'm1', sender_name: 'Ann', mine: false, body: 'Please e-transfer a deposit first', day: '2026-12-18', days_ago: 0, warnings: ['prepayment', 'unknown'],
    });
    expect(m.warnings).toEqual(['prepayment']);
    expect(m.mine).toBe(false);
  });
  it('reads stalls (👍 from different neighbours) and verification', () => {
    expect(parseStalls([{ key: 'k', name: 'Ann', neighbours: 6, tier: 2 }])[0]).toEqual({ key: 'k', name: 'Ann', neighbours: 6, tier: 2 });
    const v = parseVerification({ open: true, verified: false, days_needed: 3, window_days: 7, days: ['2026-12-14'], checked_today: true, attempts_left: 9, inside: false });
    expect(v.inside).toBe(false);
    expect(v.newlyVerified).toBeUndefined();
  });
});

describe('market helpers', () => {
  const base: Trade = parseTrade(chatRaw);
  const appt = (o: Partial<NonNullable<Trade['appointment']>>) => ({
    byMe: false, ok: false, pickupKind: 'meet' as const, place: 'Sobeys parking lot', meetLocal: 'Tue Dec 22, 2:00 PM', meetDay: '2026-12-22', passed: false, expired: false, ...o,
  });
  it('labels each chat state', () => {
    expect(stageLabel(base)).toBe('Chatting');
    expect(stageLabel({ ...base, appointment: appt({}) })).toBe('OK the time?');
    expect(stageLabel({ ...base, appointment: appt({ byMe: true }) })).toBe('Waiting for OK');
    expect(stageLabel({ ...base, appointment: appt({ ok: true }) })).toBe('Appointment set');
    expect(stageLabel({ ...base, listingState: 'reserved_me' })).toBe('Reserved for you');
    expect(stageLabel({ ...base, listingState: 'reserved_me', iGive: true })).toBe('Reserved');
    expect(stageLabel({ ...base, listingState: 'reserved_other' })).toBe('Reserved for another');
    expect(stageLabel({ ...base, status: 'done', listingKind: 'free' })).toBe('Given away');
  });
  it('says why a chat ended', () => {
    const ended = (endReason: Trade['endReason'], o: Partial<Trade> = {}) => endLabel({ ...base, status: 'ended', endReason, ...o });
    expect(ended('ended', { endedByThem: true })).toBe('Ended by Ann');
    expect(ended('ended')).toBe('Ended');
    expect(ended('sold_elsewhere')).toBe('Sold to another neighbour');
    expect(ended('sold_elsewhere', { listingKind: 'looking' })).toBe('Found with another neighbour');
    expect(ended('listing_closed')).toBe('Listing closed');
    expect(ended('removed')).toBe('Removed by the team');
    expect(ended('blocked')).toBe('No longer available');
    expect(ended('left')).toBe('This neighbour left');
    expect(ended('quiet')).toBe('Ended — no reply');
    expect(ended('not_me')).toBe('You said “Not me”');
    expect(ended('not_me', { iGive: true })).toBe('Ann said “Not me”');
  });
  it('puts the chats waiting for me first and keeps the rest in order', () => {
    const chatting = { ...base, id: 'a' };
    const theirTime = { ...base, id: 'b', appointment: appt({}) };
    const myTime = { ...base, id: 'c', appointment: appt({ byMe: true }) };
    const question = { ...base, id: 'd', prompt: 'reserve' as const };
    const news = { ...base, id: 'e', status: 'ended' as const, endReason: 'ended' as const, unread: true };
    const review = { ...base, id: 'f', status: 'done' as const, canReview: true };
    const expired = { ...base, id: 'g', appointment: appt({ expired: true }) };
    expect([theirTime, question, news, review].every(needsMe)).toBe(true);
    expect([chatting, myTime, expired].some(needsMe)).toBe(false);
    expect(sortActive([chatting, theirTime, myTime, question, news]).map((t) => t.id)).toEqual(['b', 'd', 'e', 'a', 'c']);
  });
  it('names whose place a pickup is, the handover and the payment accepted', () => {
    expect(placeLabel({ iGive: true, withName: 'Ben' })).toBe('Your place');
    expect(placeLabel({ iGive: false, withName: 'Ben' })).toBe('Ben’s place');
    expect(placeLabel({ iGive: false, withName: null })).toBe('Their place');
    expect(handoverText('home', 'Ann', false)).toBe('🏠 Pickup at Ann’s place');
    expect(handoverText('meet', 'Ann', false)).toBe('📍 Meet somewhere');
    expect(handoverText('either', null, true)).toBe('🏠 Pickup at your place or 📍 meet somewhere');
    expect(paymentLabel(true, true)).toBe('Cash or e-Transfer');
    expect(paymentLabel(false, true)).toBe('e-Transfer');
    expect(paymentLabel(false, false)).toBeNull();
    const sale = { listingKind: 'sell' as const, listingPayCash: true, listingPayEtransfer: false };
    expect(payLine({ ...sale, iGive: false })).toBe('Cash, once you have the item. Never pay in advance.');
    expect(payLine({ ...sale, iGive: true, listingPayEtransfer: true })).toBe('You take cash or e-Transfer. Agree the details in the chat.');
    expect(payLine({ ...sale, iGive: false, listingKind: 'free' })).toBeNull();
  });
  it('reads the last price offered in the chat', () => {
    expect(lastOfferCents([])).toBeNull();
    expect(lastOfferCents([{ body: 'Hi! Is it available?' }])).toBeNull();
    expect(lastOfferCents([{ body: '💵 Offer: $25 — would you accept this?' }, { body: '💵 Counter offer: $28' }, { body: 'Sounds good — I accept your offer!' }])).toBe(2800);
    expect(lastOfferCents([{ body: '💵 Offer: $1,200.50 — does this work?' }])).toBe(120050);
  });
  it('describes my listings by state', () => {
    const raw = { ...listing, mine: true, live_chats: 2, reserved_with: null, done_with: null, needs_me: false };
    expect(myListingState(parseMyListing(raw))).toBe('Open · 2 chats');
    expect(myListingState(parseMyListing({ ...raw, live_chats: 1 }))).toBe('Open · 1 chat');
    expect(myListingState(parseMyListing({ ...raw, live_chats: 0 }))).toBe('Open · no chats yet');
    expect(myListingState(parseMyListing({ ...raw, reserved: true, reserved_with: 'Ben' }))).toBe('Reserved · Ben');
    expect(myListingState(parseMyListing({ ...raw, status: 'closed', done: true, done_with: 'Ben' }))).toBe('Sold · Ben');
    expect(myListingState(parseMyListing({ ...raw, status: 'closed', done: true, done_outside: true }))).toBe('Sold · outside the app');
    expect(myListingState(parseMyListing({ ...raw, kind: 'free', price_cents: null, status: 'closed', done: true, done_with: 'Cy' }))).toBe('Given away · Cy');
    expect(myListingState(parseMyListing({ ...raw, status: 'closed' }))).toBe('Closed');
    expect(myListingState(parseMyListing({ ...raw, hidden: true }))).toBe('Under review');
    expect(parseMyListing({ ...raw, needs_me: true }).needsMe).toBe(true);
  });
  it('formats prices', () => {
    expect(priceLabel({ kind: 'sell', priceCents: 1500 })).toBe('$15');
    expect(priceLabel({ kind: 'sell', priceCents: 1550 })).toBe('$15.50');
    expect(priceLabel({ kind: 'sell', priceCents: 120000 })).toBe('$1,200');
    expect(priceLabel({ kind: 'free', priceCents: null })).toBe('Free');
  });
  it('reads typed prices and refuses the rest', () => {
    expect(parsePrice('15')).toBe(1500);
    expect(parsePrice('$15.5')).toBe(1550);
    expect(parsePrice('1,200')).toBe(120000);
    expect(parsePrice('0')).toBeNull();
    expect(parsePrice('15.555')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
    expect(parsePrice('1000001')).toBeNull();
  });
  it('describes trust without 😕 or no-show counts', () => {
    expect(trustLine({ neighbours: 6, completed: 9, trusted: true, verified: true })).toBe('Verified resident · 🤝 Trusted trader · 👍 from 6 neighbours · 9 completed');
    expect(trustLine({ neighbours: 1, completed: 1, trusted: false, verified: true })).toBe('Verified resident · 👍 from 1 neighbour · 1 completed');
    expect(trustLine({ neighbours: 0, completed: 0, trusted: false, verified: false })).toBe('Not verified yet · no trades yet');
  });
  it('uses the same 18+ wording version as the server', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261214300100_market_core.sql'), 'utf8');
    expect(sql).toContain(`'${ADULT_WORDING}'`);
    expect(sql).toMatch(new RegExp(`select 10, 20, 20, 3, 100000000, 30, '${ADULT_WORDING}'`));
  });
});
