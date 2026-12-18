/**
 * The safe neighbour marketplace and location verification (requirement.md v2.6 §13): parsers for
 * the market_* and verification_* RPCs and thin calls to them. Every rule is checked on the server;
 * these only shape what the screens show. Positions for verification go straight to the server and
 * are never kept here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type ListingKind = 'sell' | 'free' | 'swap' | 'looking';
export const LISTING_KINDS: ListingKind[] = ['sell', 'free', 'swap', 'looking'];
export const KIND_LABEL: Record<ListingKind, string> = { sell: 'For sale', free: 'Free', swap: 'Swap', looking: 'Looking for' };

export type ReplyBucket = 'hour' | 'same_day' | 'few_days';
export const REPLY_BUCKET_LABEL: Record<ReplyBucket, string> = {
  hour: 'Usually replies within an hour',
  same_day: 'Usually replies same day',
  few_days: 'Usually replies in a few days',
};

export type ScamWarning = 'prepayment' | 'overpayment';
export const WARNING_TEXT: Record<ScamWarning, string> = {
  prepayment: 'This listing asks for money before you meet (deposit, e-transfer, gift card). Never pay before you see the item in person.',
  overpayment: 'This looks like an overpay-and-refund request. Never send money back for an overpayment, and never use a courier you did not choose.',
};

/** The 18+ wording the server records (market.rules().adult_wording). */
export const ADULT_WORDING = 'v1';
export const ADULT_TEXT = 'I am 18 or older. I understand MakeCalgaryTalk is not a party to trades, and I will meet only at public places.';

export interface Trust {
  completed: number;
  good: number;
  bad: number;
  noShows: number;
  score: number;
  verified: boolean;
}

export interface MarketMe {
  open: boolean;
  signedIn: boolean;
  adult: boolean;
  verified: boolean;
  canPost: ListingKind[];
  trust: Trust | null;
  communityCode: string | null;
  unreadCount: number;
}

export interface Listing {
  id: string;
  kind: ListingKind;
  title: string;
  body: string;
  priceCents: number | null;
  status: 'open' | 'closed';
  pending: boolean;
  sellerName: string | null;
  sellerTrust: Trust;
  sellerReplyBucket: ReplyBucket | null;
  mine: boolean;
  communityName: string | null;
  day: string;
  daysAgo: number;
  warnings: ScamWarning[];
  hidden: boolean;
}

export interface Spot {
  id: string;
  name: string;
  address: string;
  hours: string;
  communityName?: string | null;
}

export type TradeStatus = 'proposed' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type TradeStage =
  | 'chatting'
  | 'deal_requested'
  | 'deal_accepted'
  | 'pickup_proposed'
  | 'pickup_confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show';
export type PickupKind = 'safe_spot' | 'porch';
export type RevealMode = 'now' | '1h_before';

export interface TradeMessage {
  id: string;
  senderName: string | null;
  mine: boolean;
  body: string;
  day: string;
  daysAgo: number;
  warnings: ScamWarning[];
}

export interface Trade {
  id: string;
  listingId: string;
  listingTitle: string | null;
  /** True when another buyer currently holds a confirmed trade on this same listing. */
  listingPendingOther: boolean;
  role: 'owner' | 'other';
  withName: string | null;
  withTrust: Trust;
  withReplyBucket: ReplyBucket | null;
  spot: Spot | null;
  /** Calgary wall-clock time, formatted by the server (null until chosen). */
  meetLocal: string | null;
  /** Server-evaluated: true once meet_at has passed. */
  meetPassed: boolean;
  pickupKind: PickupKind;
  pickupRevealMode: RevealMode;
  /** True for the buyer when the seller chose 1h-before reveal and it is still >1h before pickup. */
  pickupNoteLocked: boolean;
  /** Server-formatted Calgary time when a locked porch address unlocks. */
  pickupUnlockLocal: string | null;
  /** One-time porch pickup note (shown only after mutual meeting confirm & unlock; auto-erased 24h after trade ends). */
  pickupNote: string | null;
  status: TradeStatus;
  stage: TradeStage;
  iDone: boolean;
  theyDone: boolean;
  iReviewed: boolean;
  theyReviewed: boolean;
  iReportedNoShow: boolean;
  messageCount: number;
  lastMessage: string | null;
  unread: boolean;
  /** Set by market_review: Materials this call earned. */
  earned?: number;
}

export interface ListingDetail {
  listing: Listing;
  spots: Spot[];
  trades: Trade[];
}

export interface Stall {
  key: string;
  name: string | null;
  trades: number;
  tier: 1 | 2 | 3;
}

export interface Verification {
  open: boolean;
  verified: boolean;
  daysNeeded: number;
  windowDays: number;
  days: string[];
  checkedToday: boolean;
  attemptsLeft: number;
  /** Set by a check: whether that position was inside the resident's community. */
  inside?: boolean;
  newlyVerified?: boolean;
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`market: bad ${what}`);
};
const obj = (r: unknown, what: string): Obj => (typeof r === 'object' && r !== null && !Array.isArray(r) ? (r as Obj) : fail(what));
const arr = (r: unknown, what: string): unknown[] => (Array.isArray(r) ? r : fail(what));
const str = (x: Obj, k: string) => (typeof x[k] === 'string' ? (x[k] as string) : fail(k));
const strOrNull = (x: Obj, k: string) => (x[k] === null || x[k] === undefined ? null : str(x, k));
const num = (x: Obj, k: string) => (typeof x[k] === 'number' ? (x[k] as number) : fail(k));
const bool = (x: Obj, k: string) => x[k] === true;
const kind = (v: unknown): ListingKind => ((LISTING_KINDS as unknown[]).includes(v) ? (v as ListingKind) : fail('kind'));

export function parseTrust(raw: unknown): Trust {
  const t = obj(raw, 'trust');
  return { completed: num(t, 'completed'), good: num(t, 'good'), bad: num(t, 'bad'), noShows: num(t, 'no_shows'), score: num(t, 'score'), verified: bool(t, 'verified') };
}

export function parseMe(raw: unknown): MarketMe {
  const m = obj(raw, 'me');
  const signedIn = bool(m, 'signed_in');
  return {
    open: bool(m, 'open'),
    signedIn,
    adult: bool(m, 'adult'),
    verified: bool(m, 'verified'),
    canPost: signedIn ? arr(m.can_post, 'can_post').map(kind) : [],
    trust: signedIn && m.trust ? parseTrust(m.trust) : null,
    communityCode: strOrNull(m, 'community_code'),
    unreadCount: typeof m.unread_count === 'number' ? m.unread_count : 0,
  };
}

const replyBucket = (v: unknown): ReplyBucket | null => (v === 'hour' || v === 'same_day' || v === 'few_days' ? v : null);

export function parseListing(raw: unknown): Listing {
  const l = obj(raw, 'listing');
  return {
    id: str(l, 'id'),
    kind: kind(l.kind),
    title: str(l, 'title'),
    body: str(l, 'body'),
    priceCents: l.price_cents === null ? null : num(l, 'price_cents'),
    status: l.status === 'closed' ? 'closed' : 'open',
    pending: bool(l, 'pending'),
    sellerName: strOrNull(l, 'seller_name'),
    sellerTrust: parseTrust(l.seller_trust),
    sellerReplyBucket: replyBucket(l.seller_reply_bucket),
    mine: bool(l, 'mine'),
    communityName: strOrNull(l, 'community_name'),
    day: str(l, 'day'),
    daysAgo: num(l, 'days_ago'),
    warnings: arr(l.warnings, 'warnings').filter((w): w is ScamWarning => w === 'prepayment' || w === 'overpayment'),
    hidden: bool(l, 'hidden'),
  };
}

export function parseSpot(raw: unknown): Spot {
  const s = obj(raw, 'spot');
  return { id: str(s, 'id'), name: str(s, 'name'), address: str(s, 'address'), hours: str(s, 'hours'), communityName: strOrNull(s, 'community_name') };
}

const STATUSES: TradeStatus[] = ['proposed', 'confirmed', 'completed', 'cancelled', 'no_show'];
const STAGES: TradeStage[] = ['chatting', 'deal_requested', 'deal_accepted', 'pickup_proposed', 'pickup_confirmed', 'completed', 'cancelled', 'no_show'];

export function parseTradeMessage(raw: unknown): TradeMessage {
  const m = obj(raw, 'message');
  return {
    id: str(m, 'id'),
    senderName: strOrNull(m, 'sender_name'),
    mine: bool(m, 'mine'),
    body: str(m, 'body'),
    day: str(m, 'day'),
    daysAgo: num(m, 'days_ago'),
    warnings: arr(m.warnings, 'warnings').filter((w): w is ScamWarning => w === 'prepayment' || w === 'overpayment'),
  };
}

export function parseTrade(raw: unknown): Trade {
  const t = obj(raw, 'trade');
  const status = STATUSES.includes(t.status as TradeStatus) ? (t.status as TradeStatus) : fail('status');
  const fallbackStage: TradeStage =
    status === 'proposed' ? 'chatting' : status === 'confirmed' ? (t.spot || t.pickup_note ? 'pickup_confirmed' : 'deal_accepted') : status;
  const stage = STAGES.includes(t.stage as TradeStage) ? (t.stage as TradeStage) : fallbackStage;
  return {
    id: str(t, 'id'),
    listingId: str(t, 'listing_id'),
    listingTitle: strOrNull(t, 'listing_title'),
    listingPendingOther: bool(t, 'listing_pending_other'),
    role: t.role === 'owner' ? 'owner' : 'other',
    withName: strOrNull(t, 'with_name'),
    withTrust: parseTrust(t.with_trust),
    withReplyBucket: replyBucket(t.with_reply_bucket),
    spot: t.spot ? parseSpot(t.spot) : null,
    meetLocal: strOrNull(t, 'meet_local'),
    meetPassed: bool(t, 'meet_passed'),
    pickupKind: t.pickup_kind === 'porch' ? 'porch' : 'safe_spot',
    pickupRevealMode: t.pickup_reveal_mode === '1h_before' ? '1h_before' : 'now',
    pickupNoteLocked: bool(t, 'pickup_note_locked'),
    pickupUnlockLocal: strOrNull(t, 'pickup_unlock_local'),
    pickupNote: strOrNull(t, 'pickup_note'),
    status,
    stage,
    iDone: bool(t, 'i_done'),
    theyDone: bool(t, 'they_done'),
    iReviewed: bool(t, 'i_reviewed'),
    theyReviewed: bool(t, 'they_reviewed'),
    iReportedNoShow: bool(t, 'i_reported_no_show'),
    messageCount: typeof t.message_count === 'number' ? t.message_count : 0,
    lastMessage: strOrNull(t, 'last_message'),
    unread: bool(t, 'unread'),
    ...(typeof t.earned === 'number' ? { earned: t.earned } : {}),
  };
}

export function parseDetail(raw: unknown): ListingDetail {
  const d = obj(raw, 'detail');
  return { listing: parseListing(d.listing), spots: arr(d.spots, 'spots').map(parseSpot), trades: arr(d.trades, 'trades').map(parseTrade) };
}

export function parseStalls(raw: unknown): Stall[] {
  return arr(raw, 'stalls').map((r) => {
    const s = obj(r, 'stall');
    const tier = num(s, 'tier');
    return { key: str(s, 'key'), name: strOrNull(s, 'name'), trades: num(s, 'trades'), tier: tier >= 3 ? 3 : tier === 2 ? 2 : 1 };
  });
}

export function parseVerification(raw: unknown): Verification {
  const v = obj(raw, 'verification');
  return {
    open: bool(v, 'open'),
    verified: bool(v, 'verified'),
    daysNeeded: num(v, 'days_needed'),
    windowDays: num(v, 'window_days'),
    days: arr(v.days, 'days').map((d) => (typeof d === 'string' ? d : fail('day'))),
    checkedToday: bool(v, 'checked_today'),
    attemptsLeft: num(v, 'attempts_left'),
    ...(typeof v.inside === 'boolean' ? { inside: v.inside } : {}),
    ...(typeof v.newly_verified === 'boolean' ? { newlyVerified: v.newly_verified } : {}),
  };
}

/** "$15", "$15.50", or "Free" / "Swap" / "Looking for" for the other kinds. */
export function priceLabel(l: Pick<Listing, 'kind' | 'priceCents'>): string {
  if (l.kind !== 'sell' || l.priceCents === null) return KIND_LABEL[l.kind];
  const dollars = l.priceCents / 100;
  return `$${Number.isInteger(dollars) ? dollars.toLocaleString('en-CA') : dollars.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A typed price ("15", "$15.50", "1,200") in cents, or null when it is not a price. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents >= 1 && cents <= 100_000_000 ? cents : null;
}

/** "Trusted · 3 trades · 1 no-show" for a trader. */
export function trustLine(t: Trust): string {
  const parts = [t.verified ? 'Verified resident' : 'Not verified yet', `${t.completed} trade${t.completed === 1 ? '' : 's'}`];
  if (t.good + t.bad > 0) parts.push(`${Math.round((t.good / (t.good + t.bad)) * 100)}% good reviews`);
  if (t.noShows > 0) parts.push(`${t.noShows} no-show${t.noShows === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown> | undefined, parse: (raw: unknown) => T): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return parse(data);
}

export const fetchMe = (c: SupabaseClient) => rpc(c, 'market_me', undefined, parseMe);
export const fetchUnreadCount = (c: SupabaseClient) => rpc(c, 'market_unread_count', undefined, (r) => (typeof r === 'number' ? r : 0));
export const fetchListings = (c: SupabaseClient, scope: 'near' | 'calgary', kindFilter: ListingKind | null) =>
  rpc(c, 'market_listings', { scope, kind: kindFilter }, (r) => arr(r, 'listings').map(parseListing));
export const fetchListing = (c: SupabaseClient, id: string) => rpc(c, 'market_listing', { listing_id: id }, parseDetail);
export const fetchMyTrades = (c: SupabaseClient) => rpc(c, 'market_my_trades', undefined, (r) => arr(r, 'trades').map(parseTrade));
export const fetchMyListings = (c: SupabaseClient) => rpc(c, 'market_my_listings', undefined, (r) => arr(r, 'listings').map(parseListing));
export const fetchStalls = (c: SupabaseClient) => rpc(c, 'market_stalls', undefined, parseStalls);
export const declareAdult = (c: SupabaseClient) => rpc(c, 'market_declare_adult', { wording_version: ADULT_WORDING }, parseMe);
export const createListing = (c: SupabaseClient, a: { actionId: string; kind: ListingKind; title: string; body: string; priceCents: number | null }) =>
  rpc(c, 'market_create_listing', { action_id: a.actionId, kind: a.kind, title: a.title, body: a.body, price_cents: a.priceCents }, (r) => {
    const o = obj(r, 'created');
    return { listing: parseListing(o.listing), earned: num(o, 'earned') };
  });
export const closeListing = (c: SupabaseClient, id: string) => rpc(c, 'market_close_listing', { listing_id: id }, parseListing);
/** Start a 1:1 trade chat on a listing (verified 18+ only). */
export const startTrade = (c: SupabaseClient, a: { actionId: string; listingId: string; message: string }) =>
  rpc(c, 'market_start_trade', { action_id: a.actionId, listing_id: a.listingId, message: a.message }, parseTrade);
export const fetchTradeMessages = (c: SupabaseClient, tradeId: string) =>
  rpc(c, 'market_trade_messages', { trade_id: tradeId }, (r) => arr(r, 'messages').map(parseTradeMessage));
export const sendTradeMessage = (c: SupabaseClient, a: { actionId: string; tradeId: string; body: string }) =>
  rpc(c, 'market_send_message', { action_id: a.actionId, trade_id: a.tradeId, body: a.body }, parseTradeMessage);
/** Two-sided confirmation workflow RPCs (requirement.md v2.10 §13.3). */
export const requestDeal = (c: SupabaseClient, id: string) => rpc(c, 'market_request_deal', { trade_id: id }, parseTrade);
export const acceptDeal = (c: SupabaseClient, id: string) => rpc(c, 'market_accept_deal', { trade_id: id }, parseTrade);
export const proposePickup = (
  c: SupabaseClient,
  a: { tradeId: string; pickupKind: PickupKind; spotId?: string | null; meetLocal: string },
) =>
  rpc(
    c,
    'market_propose_pickup',
    { trade_id: a.tradeId, pickup_kind: a.pickupKind, spot_id: a.spotId ?? null, meet_local: a.meetLocal },
    parseTrade,
  );
export const confirmPickup = (c: SupabaseClient, id: string) => rpc(c, 'market_confirm_pickup', { trade_id: id }, parseTrade);
export const rejectPickup = (c: SupabaseClient, id: string) => rpc(c, 'market_reject_pickup', { trade_id: id }, parseTrade);
export const sharePickupAddress = (c: SupabaseClient, id: string, pickupNote: string, revealMode: RevealMode = 'now') =>
  rpc(c, 'market_share_pickup_address', { trade_id: id, pickup_note: pickupNote, reveal_mode: revealMode }, parseTrade);
/** Post-confirmation meeting arrangement (legacy single-step helper). */
export const setTradePickup = (
  c: SupabaseClient,
  a: { tradeId: string; pickupKind: PickupKind; spotId?: string | null; meetLocal?: string | null; pickupNote?: string | null },
) =>
  rpc(
    c,
    'market_set_pickup',
    {
      trade_id: a.tradeId,
      pickup_kind: a.pickupKind,
      spot_id: a.spotId ?? null,
      meet_local: a.meetLocal ?? null,
      pickup_note: a.pickupNote ?? null,
    },
    parseTrade,
  );
/** `meetLocal` is the Calgary wall-clock time as typed ("2026-12-20T14:30"); the server turns it into an instant. */
export const propose = (c: SupabaseClient, a: { actionId: string; listingId: string; spotId: string; meetLocal: string }) =>
  rpc(c, 'market_propose', { action_id: a.actionId, listing_id: a.listingId, spot_id: a.spotId, meet_local: a.meetLocal }, parseTrade);
export const confirmTrade = (c: SupabaseClient, id: string) => rpc(c, 'market_confirm', { trade_id: id }, parseTrade);
export const cancelTrade = (c: SupabaseClient, id: string) => rpc(c, 'market_cancel', { trade_id: id }, parseTrade);
export const markDone = (c: SupabaseClient, id: string) => rpc(c, 'market_done', { trade_id: id }, parseTrade);
export const reviewTrade = (c: SupabaseClient, id: string, good: boolean, note: string) => rpc(c, 'market_review', { trade_id: id, good, note }, parseTrade);
export const reportNoShow = (c: SupabaseClient, id: string) => rpc(c, 'market_no_show', { trade_id: id }, parseTrade);
export const reportListing = (c: SupabaseClient, id: string, reason: string) => rpc(c, 'market_report', { listing_id: id, reason }, () => true);
export const fetchVerification = (c: SupabaseClient) => rpc(c, 'verification_status', undefined, parseVerification);
export const checkLocation = (c: SupabaseClient, p: { lat: number; lng: number; accuracy: number }) =>
  rpc(c, 'verification_check', { lat: p.lat, lng: p.lng, accuracy: p.accuracy }, parseVerification);
