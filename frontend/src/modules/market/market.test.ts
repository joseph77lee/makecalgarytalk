import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ADULT_WORDING, parseListing, parseMe, parsePrice, parseStalls, parseTrade, parseTradeMessage, parseVerification, priceLabel, stageLabel, trustLine } from './market';

const trust = { confirmed: 2, neighbours: 2, good: 1, bad: 1, no_shows: 1, score: 35, verified: true };
const listing = {
  id: 'l1', kind: 'sell', title: 'Snow shovel', body: 'Barely used', price_cents: 1550, status: 'open', seller_name: 'Ann',
  seller_trust: trust, mine: false, community_name: 'Mahogany', day: '2026-12-14', days_ago: 0, warnings: ['prepayment', 'other'], hidden: false,
};

describe('market parsers', () => {
  it('reads a listing, keeping only known scam warnings', () => {
    const l = parseListing(listing);
    expect(l.priceCents).toBe(1550);
    expect(l.warnings).toEqual(['prepayment']);
    expect(l.sellerTrust.noShows).toBe(1);
    expect(() => parseListing({ ...listing, kind: 'auction' })).toThrow();
    expect(() => parseListing({ ...listing, seller_trust: null })).toThrow();
  });
  it('reads my state signed in and signed out', () => {
    expect(parseMe({ open: true, signed_in: false })).toMatchObject({ open: true, signedIn: false, canPost: [], trust: null, unreadCount: 0 });
    const me = parseMe({ open: true, signed_in: true, adult: true, verified: true, can_post: ['sell', 'free', 'swap', 'looking'], trust, community_code: 'MAH', unread_count: 2 });
    expect(me.canPost).toEqual(['sell', 'free', 'swap', 'looking']);
    expect(me.unreadCount).toBe(2);
    expect(() => parseMe({ open: true, signed_in: true, can_post: ['steal'], trust })).toThrow();
  });
  it('reads a trade: the card, the Calgary time, the after-meeting answers and porch fields', () => {
    const t = parseTrade({
      id: 't1', listing_id: 'l1', listing_title: 'Snow shovel', listing_kind: 'sell', listing_price_cents: 1500, role: 'other', i_give: false,
      with_name: 'Ann', with_trust: trust, deal: { by_me: true, price_cents: 1200, agreed: true },
      spot: { id: 'cps-d8-midnapore', name: 'CPS District 8', address: '450 Midpark Way SE', hours: 'Daily' },
      meet_at: '2026-12-15T21:30:00+00:00', meet_local: 'Tue Dec 15, 2:30 PM', meet_day: '2026-12-15', meet_passed: true,
      pickup_kind: 'safe_spot', pickup_note: null, status: 'completed', stage: 'closed',
      my_answer: 'good', they_answered: true, ratings_revealed: true, their_answer: 'problem', their_note: 'Late',
      closed_by_me: true, closed_by_them: false, auto_closed: false, can_answer: false, can_undo: false, can_object: false, can_relist: false,
      answer_until_local: 'Tue Dec 22', disputed: false, credited: true, pair_limited: false, i_reported_no_show: false,
      message_count: 2, last_message: 'See you at 2:30!', unread: true, earned: 10,
    });
    expect(t).toMatchObject({ myAnswer: 'good', theirAnswer: 'problem', theirNote: 'Late', credited: true, closedByMe: true, answerUntilLocal: 'Tue Dec 22' });
    expect(t.deal?.priceCents).toBe(1200);
    expect(stageLabel(t)).toBe('Confirmed');
    expect(t.meetLocal).toBe('Tue Dec 15, 2:30 PM');
    expect(t.unread).toBe(true);
    expect(t.messageCount).toBe(2);
    expect(t.earned).toBe(10);
    const chatFirstRaw = {
      id: 't2', listing_id: 'l1', listing_title: 'Snow shovel', listing_kind: 'free', listing_price_cents: null, listing_pending_other: false,
      role: 'owner', i_give: true, with_name: 'Ben', with_trust: trust,
      deal: { by_me: false, price_cents: null, agreed: true },
      spot: null, meet_at: null, meet_local: null, meet_passed: false, pickup_kind: 'porch', pickup_reveal_mode: '1h_before',
      pickup_note_locked: true, pickup_unlock_local: 'Sat Dec 19, 2:00 PM', pickup_note: null,
      status: 'confirmed', stage: 'agreed',
      my_answer: null, they_answered: false, ratings_revealed: false, their_answer: null, their_note: null,
      closed_by_me: false, closed_by_them: false, auto_closed: false, can_answer: false, can_undo: false, can_object: false, can_relist: false,
      answer_until_local: null, disputed: false, credited: false, pair_limited: false, i_reported_no_show: false,
      message_count: 1, last_message: 'Is it available?', unread: false,
    };
    const chatFirst = parseTrade(chatFirstRaw);
    expect(chatFirst.meetLocal).toBeNull();
    expect(chatFirst.stage).toBe('agreed');
    expect(chatFirst.deal).toEqual({ byMe: false, priceCents: null, agreed: true });
    expect(chatFirst.iGive).toBe(true);
    expect(stageLabel(chatFirst)).toBe('Agreed');
    expect(stageLabel({ ...chatFirst, stage: 'closed', myAnswer: null, canAnswer: true })).toBe('Please confirm');
    expect(stageLabel({ ...chatFirst, stage: 'closed', myAnswer: 'good', theyAnswered: true })).toBe('Confirmed');
    // Closed by time, then "didn't happen": the giver relisted; the receiver only sees it did not happen.
    expect(stageLabel({ ...chatFirst, stage: 'cancelled', autoClosed: true })).toBe('Didn’t happen · relisted');
    expect(stageLabel({ ...chatFirst, stage: 'cancelled', autoClosed: true, iGive: false })).toBe('Didn’t happen');
    expect(stageLabel({ ...chatFirst, stage: 'cancelled', disputed: true })).toBe('Ended · disputed');
    expect(stageLabel({ ...chatFirst, stage: 'cancelled' })).toBe('Cancelled');
    expect(chatFirst.pendingWithName).toBeNull();
    expect(parseTrade({ ...chatFirstRaw, listing_pending_other: true, pending_with_name: 'Cy' }).pendingWithName).toBe('Cy');
    expect(() => parseTrade({ ...chatFirst, stage: 'pickup_confirmed' })).toThrow();
    expect(chatFirst.pickupKind).toBe('porch');
    expect(chatFirst.pickupRevealMode).toBe('1h_before');
    expect(chatFirst.pickupNoteLocked).toBe(true);
    expect(chatFirst.pickupUnlockLocal).toBe('Sat Dec 19, 2:00 PM');
    expect(parseListing({ ...listing, pending: true, seller_reply_bucket: 'hour' })).toMatchObject({ pending: true, sellerReplyBucket: 'hour' });
    expect(() => parseTrade({ id: 't1', status: 'lost' })).toThrow();
  });
  it('reads trade messages and keeps known scam warnings', () => {
    const m = parseTradeMessage({
      id: 'm1', sender_name: 'Ann', mine: false, body: 'Please e-transfer a deposit first', day: '2026-12-18', days_ago: 0, warnings: ['prepayment', 'unknown'],
    });
    expect(m.warnings).toEqual(['prepayment']);
    expect(m.mine).toBe(false);
  });
  it('reads stalls and verification', () => {
    expect(parseStalls([{ key: 'k', name: 'Ann', trades: 6, tier: 2 }])[0].tier).toBe(2);
    const v = parseVerification({ open: true, verified: false, days_needed: 3, window_days: 7, days: ['2026-12-14'], checked_today: true, attempts_left: 9, inside: false });
    expect(v.inside).toBe(false);
    expect(v.newlyVerified).toBeUndefined();
  });
});

describe('market helpers', () => {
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
  it('describes trust', () => {
    expect(trustLine({ confirmed: 2, neighbours: 1, good: 1, bad: 1, noShows: 1, score: 35, verified: true })).toBe(
      'Verified resident · 2 confirmed trades with 1 neighbour · 50% good reviews · 1 no-show',
    );
    expect(trustLine({ confirmed: 0, neighbours: 0, good: 0, bad: 0, noShows: 0, score: 50, verified: false })).toBe('Not verified yet · 0 confirmed trades');
  });
  it('uses the same 18+ wording version as the server', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261214300100_market_core.sql'), 'utf8');
    expect(sql).toContain(`'${ADULT_WORDING}'`);
    expect(sql).toMatch(new RegExp(`select 10, 20, 20, 3, 100000000, 30, '${ADULT_WORDING}'`));
  });
});
