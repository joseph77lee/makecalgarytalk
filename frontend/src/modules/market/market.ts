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
  /** Trades both sides confirmed in time (outside the 30-day pair limit). */
  confirmed: number;
  /** Different neighbours among those trades. */
  neighbours: number;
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
/**
 * Three-step flow (requirement v2.13 §13.3): chatting → card (a Deal & meet card waits for acceptance) →
 * agreed → check_in (meeting time passed, nobody answered) → closed (first answer or 48 hours).
 */
export type TradeStage = 'chatting' | 'card' | 'agreed' | 'check_in' | 'closed' | 'cancelled' | 'no_show';
export type TradeAnswer = 'good' | 'problem';

/** The Deal & meet card: price (null on giveaways/swaps); place and time live on the trade itself. */
export interface DealCard {
  byMe: boolean;
  priceCents: number | null;
  agreed: boolean;
}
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
  listingKind: ListingKind;
  listingPriceCents: number | null;
  /** True when another buyer currently holds a confirmed trade on this same listing. */
  listingPendingOther: boolean;
  /** Seller only: who the listing is pending with (another chat's neighbour). */
  pendingWithName: string | null;
  role: 'owner' | 'other';
  /** I hand the item over (and may share a porch address). */
  iGive: boolean;
  withName: string | null;
  withTrust: Trust;
  withReplyBucket: ReplyBucket | null;
  deal: DealCard | null;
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
  myAnswer: TradeAnswer | null;
  theyAnswered: boolean;
  /** Ratings show once both answered or 7 days after the meeting. */
  ratingsRevealed: boolean;
  theirAnswer: TradeAnswer | null;
  theirNote: string | null;
  closedByMe: boolean;
  closedByThem: boolean;
  autoClosed: boolean;
  canAnswer: boolean;
  canUndo: boolean;
  canObject: boolean;
  canRelist: boolean;
  /** Server-formatted Calgary day until which answers count. */
  answerUntilLocal: string | null;
  disputed: boolean;
  credited: boolean;
  /** This pair already earned trade credit in the last 30 days. */
  pairLimited: boolean;
  iReportedNoShow: boolean;
  messageCount: number;
  lastMessage: string | null;
  /** Who ended the trade by cancelling (requirement v2.15: the other side is always told). */
  cancelledByMe: boolean;
  cancelledByThem: boolean;
  /** Server-formatted Calgary time the trade ended. */
  endedLocal: string | null;
  /** Server-suggested start for a new card (Calgary day YYYY-MM-DD and HH:MM). */
  suggestDay: string | null;
  suggestTime: string | null;
  unread: boolean;
  /** Set by market_answer: Materials this call earned. */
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
  return { confirmed: num(t, 'confirmed'), neighbours: num(t, 'neighbours'), good: num(t, 'good'), bad: num(t, 'bad'), noShows: num(t, 'no_shows'), score: num(t, 'score'), verified: bool(t, 'verified') };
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
const STAGES: TradeStage[] = ['chatting', 'card', 'agreed', 'check_in', 'closed', 'cancelled', 'no_show'];
const answer = (v: unknown): TradeAnswer | null => (v === 'good' || v === 'problem' ? v : null);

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
  const stage = STAGES.includes(t.stage as TradeStage) ? (t.stage as TradeStage) : fail('stage');
  const deal = t.deal ? obj(t.deal, 'deal') : null;
  return {
    id: str(t, 'id'),
    listingId: str(t, 'listing_id'),
    listingTitle: strOrNull(t, 'listing_title'),
    listingKind: kind(t.listing_kind),
    listingPriceCents: typeof t.listing_price_cents === 'number' ? t.listing_price_cents : null,
    listingPendingOther: bool(t, 'listing_pending_other'),
    pendingWithName: strOrNull(t, 'pending_with_name'),
    role: t.role === 'owner' ? 'owner' : 'other',
    iGive: bool(t, 'i_give'),
    withName: strOrNull(t, 'with_name'),
    withTrust: parseTrust(t.with_trust),
    withReplyBucket: replyBucket(t.with_reply_bucket),
    deal: deal ? { byMe: bool(deal, 'by_me'), priceCents: typeof deal.price_cents === 'number' ? deal.price_cents : null, agreed: bool(deal, 'agreed') } : null,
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
    myAnswer: answer(t.my_answer),
    theyAnswered: bool(t, 'they_answered'),
    ratingsRevealed: bool(t, 'ratings_revealed'),
    theirAnswer: answer(t.their_answer),
    theirNote: strOrNull(t, 'their_note'),
    closedByMe: bool(t, 'closed_by_me'),
    closedByThem: bool(t, 'closed_by_them'),
    autoClosed: bool(t, 'auto_closed'),
    canAnswer: bool(t, 'can_answer'),
    canUndo: bool(t, 'can_undo'),
    canObject: bool(t, 'can_object'),
    canRelist: bool(t, 'can_relist'),
    answerUntilLocal: strOrNull(t, 'answer_until_local'),
    disputed: bool(t, 'disputed'),
    credited: bool(t, 'credited'),
    pairLimited: bool(t, 'pair_limited'),
    iReportedNoShow: bool(t, 'i_reported_no_show'),
    messageCount: typeof t.message_count === 'number' ? t.message_count : 0,
    lastMessage: strOrNull(t, 'last_message'),
    cancelledByMe: bool(t, 'cancelled_by_me'),
    cancelledByThem: bool(t, 'cancelled_by_them'),
    endedLocal: strOrNull(t, 'ended_local'),
    suggestDay: strOrNull(t, 'suggest_day'),
    suggestTime: strOrNull(t, 'suggest_time'),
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

/** Short status of a trade for the chat header and the inbox. */
/** One of my listings with its state (requirement v2.15 My listings). */
export interface MyListing extends Listing {
  liveChats: number;
  /** A trade on it was confirmed (sold, given away, swapped or found). */
  sold: boolean;
  /** Closed after 48 hours with no answer: the seller should say whether it happened. */
  unconfirmed: boolean;
}

export function parseMyListing(raw: unknown): MyListing {
  const l = obj(raw, 'listing');
  return { ...parseListing(raw), liveChats: typeof l.live_chats === 'number' ? l.live_chats : 0, sold: bool(l, 'sold'), unconfirmed: bool(l, 'unconfirmed') };
}

const DONE_LABEL: Record<ListingKind, string> = { sell: 'Sold', free: 'Given away', swap: 'Swapped', looking: 'Found' };

/** "Open · 2 chats", "Pending", "Sold" / "Given away", "Did it happen?", "Closed" for a listing of mine. */
export function myListingState(l: MyListing): string {
  if (l.sold) return DONE_LABEL[l.kind];
  if (l.unconfirmed) return 'Did it happen?';
  if (l.status === 'closed') return 'Closed';
  if (l.pending) return 'Pending';
  return l.liveChats > 0 ? `Open · ${l.liveChats} chat${l.liveChats === 1 ? '' : 's'}` : 'Open · no chats yet';
}

/** The trade waits for me: a card to accept, the after-meeting question, or news I have not read. */
export function needsMe(t: Trade): boolean {
  return t.unread || t.canAnswer || (t.stage === 'card' && !!t.deal && !t.deal.byMe);
}

/** Active trades with the ones waiting for me first; otherwise the server order is kept. */
export function sortActive(trades: Trade[]): Trade[] {
  return [...trades.filter(needsMe), ...trades.filter((t) => !needsMe(t))];
}

/** The last price offered in the chat ("💵 Offer: $25 …" / "💵 Counter offer: $28"), in cents. */
/** The chat message the receiver sends to ask the giver for the first Deal & meet card (requirement v2.16). */
export const ASK_CARD_MESSAGE = '📋 Could you send a Deal & meet card with a place and time that work for you?';

/** True once I have asked for a card in this chat (the button then shows that I am waiting). */
export function askedForCard(messages: { body: string; mine: boolean }[]): boolean {
  return messages.some((m) => m.mine && m.body === ASK_CARD_MESSAGE);
}

/** Whose front door a porch pickup is: always the person handing the item over. */
export function porchLabel(t: Pick<Trade, 'iGive' | 'withName'>): string {
  if (t.iGive) return 'Your front door';
  return t.withName ? `${t.withName}’s front door` : 'Their front door';
}

export function lastOfferCents(messages: { body: string }[]): number | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = /💵\s*(?:Counter offer|Offer):\s*\$([\d,]+(?:\.\d{1,2})?)/.exec(messages[i].body);
    if (m) return parsePrice(m[1]);
  }
  return null;
}

export function stageLabel(t: Trade): string {
  switch (t.stage) {
    case 'chatting':
      return 'Chatting';
    case 'card':
      return 'Card sent';
    case 'agreed':
      return 'Agreed';
    case 'check_in':
      return 'How did it go?';
    case 'closed':
      return t.myAnswer && t.theyAnswered ? 'Confirmed' : t.canAnswer ? 'Please confirm' : 'Closed';
    case 'no_show':
      return 'No-show';
    case 'cancelled':
      // A trade closed by time and then marked "didn't happen" (the giver relists).
      if (t.autoClosed) return t.iGive ? 'Didn’t happen · relisted' : 'Didn’t happen';
      if (t.disputed) return 'Ended · disputed';
      return t.cancelledByThem ? `Cancelled by ${t.withName ?? 'them'}` : 'Cancelled';
  }
}

/** "$15" or "$15.50". */
export function dollars(cents: number): string {
  const d = cents / 100;
  return `$${Number.isInteger(d) ? d.toLocaleString('en-CA') : d.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "$15", "$15.50", or "Free" / "Swap" / "Looking for" for the other kinds. */
export function priceLabel(l: Pick<Listing, 'kind' | 'priceCents'>): string {
  if (l.kind !== 'sell' || l.priceCents === null) return KIND_LABEL[l.kind];
  return dollars(l.priceCents);
}

/** A typed price ("15", "$15.50", "1,200") in cents, or null when it is not a price. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents >= 1 && cents <= 100_000_000 ? cents : null;
}

/** "Verified resident · 3 confirmed trades with 2 neighbours · 80% good reviews · 1 no-show" for a trader. */
export function trustLine(t: Trust): string {
  const trades = `${t.confirmed} confirmed trade${t.confirmed === 1 ? '' : 's'}`;
  const parts = [
    t.verified ? 'Verified resident' : 'Not verified yet',
    t.confirmed > 0 ? `${trades} with ${t.neighbours} neighbour${t.neighbours === 1 ? '' : 's'}` : trades,
  ];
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
export const fetchMyListings = (c: SupabaseClient) => rpc(c, 'market_my_listings', undefined, (r) => arr(r, 'listings').map(parseMyListing));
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
/** Step 2: the Deal & meet card (requirement v2.13 §13.3). `meetLocal` is the Calgary wall-clock time as typed
 * ("2026-12-20T14:30"); the server turns it into an instant. */
export const proposeDeal = (
  c: SupabaseClient,
  a: { tradeId: string; priceCents: number | null; pickupKind: PickupKind; spotId: string | null; meetLocal: string },
) =>
  rpc(
    c,
    'market_propose_deal',
    { trade_id: a.tradeId, price_cents: a.priceCents, pickup_kind: a.pickupKind, spot_id: a.spotId, meet_local: a.meetLocal },
    parseTrade,
  );
export const acceptDeal = (c: SupabaseClient, id: string) => rpc(c, 'market_accept_deal', { trade_id: id }, parseTrade);
export const sharePickupAddress = (c: SupabaseClient, id: string, pickupNote: string, revealMode: RevealMode = 'now') =>
  rpc(c, 'market_share_pickup_address', { trade_id: id, pickup_note: pickupNote, reveal_mode: revealMode }, parseTrade);
export const cancelTrade = (c: SupabaseClient, id: string) => rpc(c, 'market_cancel', { trade_id: id }, parseTrade);
/** Step 3: the after-meeting question. */
export const answerTrade = (c: SupabaseClient, id: string, a: TradeAnswer, note = '') =>
  rpc(c, 'market_answer', { trade_id: id, answer: a, note }, parseTrade);
export const undoAnswer = (c: SupabaseClient, id: string) => rpc(c, 'market_undo_answer', { trade_id: id }, parseTrade);
/** "Didn't meet" on a closed trade: objection (reopens) or, after a time-close, relist. */
export const didntMeet = (c: SupabaseClient, id: string) => rpc(c, 'market_didnt_meet', { trade_id: id }, parseTrade);
export const reportNoShow = (c: SupabaseClient, id: string) => rpc(c, 'market_no_show', { trade_id: id }, parseTrade);
export const reportListing = (c: SupabaseClient, id: string, reason: string) => rpc(c, 'market_report', { listing_id: id, reason }, () => true);
export const fetchVerification = (c: SupabaseClient) => rpc(c, 'verification_status', undefined, parseVerification);
export const checkLocation = (c: SupabaseClient, p: { lat: number; lng: number; accuracy: number }) =>
  rpc(c, 'verification_check', { lat: p.lat, lng: p.lng, accuracy: p.accuracy }, parseVerification);
