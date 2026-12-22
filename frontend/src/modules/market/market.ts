/**
 * The safe neighbour marketplace and location verification (requirement.md v2.17 §13): parsers for
 * the market_* and verification_* RPCs and thin calls to them. The trade flow is Karrot-style: chat, an
 * optional appointment, Reserved / Done set by the giver, optional reviews (docs/market-trade-workflow.md). Every rule is checked on the server;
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
export const ADULT_TEXT = 'I am 18 or older. I understand MakeCalgaryTalk is not a party to trades, and I will meet only at public places or use one-time front-door pickup.';

export interface Trust {
  /** Different neighbours who left a 👍 (revealed reviews of trades that still stand). */
  neighbours: number;
  /** Trades marked done with a neighbour. */
  completed: number;
  /** 🤝 Trusted trader: 👍 from 5 different neighbours. */
  trusted: boolean;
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
  /** Reserved listings I asked about that are open again ("Tell me if it's available again"). */
  availableAgain: { id: string; title: string }[];
}

/** How the item is handed over (set on the listing). */
export type Handover = 'meet' | 'porch' | 'either';
export const HANDOVER_LABEL: Record<Handover, string> = {
  meet: 'Meet at a safe spot',
  porch: 'Front-door pickup',
  either: 'Safe spot or front-door pickup',
};

export interface Listing {
  id: string;
  kind: ListingKind;
  title: string;
  body: string;
  priceCents: number | null;
  status: 'open' | 'closed';
  handover: Handover;
  /** Preferred safe spot named on the listing, if any. */
  spot: Spot | null;
  /** Reserved for one chat partner (still listed). */
  reserved: boolean;
  done: boolean;
  doneOutside: boolean;
  /** I asked to be told when it is available again. */
  watching: boolean;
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

export type PickupKind = 'safe_spot' | 'porch';
export type RevealMode = 'now' | '1h_before';
export type ChatStatus = 'live' | 'done' | 'ended';
export type ListingState = 'open' | 'reserved_me' | 'reserved_other' | 'done_me' | 'done_other' | 'closed' | 'removed';
export type EndReason = 'ended' | 'not_available' | 'listing_closed' | 'sold_elsewhere' | 'removed' | 'blocked' | 'left' | 'quiet' | 'not_me';
/** A question the app asks the giver (requirement v2.17 §13.3). */
export type Prompt = 'reserve' | 'after_meet' | 'picked_up' | 'still_reserved';
export type Review = 'good' | 'problem';

/** The optional appointment: a Calgary time and a place, proposed by one side and OK'd by the other. */
export interface Appointment {
  byMe: boolean;
  ok: boolean;
  pickupKind: PickupKind;
  spot: Spot | null;
  /** Calgary wall-clock time, formatted by the server. */
  meetLocal: string;
  meetDay: string;
  /** The time has passed (server-evaluated). */
  passed: boolean;
  /** Never OK'd and its time passed. */
  expired: boolean;
}

export interface TradeMessage {
  id: string;
  senderName: string | null;
  mine: boolean;
  body: string;
  day: string;
  daysAgo: number;
  warnings: ScamWarning[];
}

/** One chat on a listing, as one of its two residents sees it. */
export interface Trade {
  id: string;
  listingId: string;
  listingTitle: string | null;
  listingKind: ListingKind;
  listingPriceCents: number | null;
  listingHandover: Handover;
  listingUnderReview: boolean;
  listingState: ListingState;
  /** Giver only: who the listing is reserved for, when it is another chat. */
  reservedWithName: string | null;
  doneOutside: boolean;
  role: 'owner' | 'other';
  /** I hand the item over: I reserve, mark it done and may share my front door. */
  iGive: boolean;
  withName: string | null;
  /** The other resident deleted their account. */
  withLeft: boolean;
  withTrust: Trust;
  withReplyBucket: ReplyBucket | null;
  status: ChatStatus;
  endReason: EndReason | null;
  endedByMe: boolean;
  endedByThem: boolean;
  endedLocal: string | null;
  appointment: Appointment | null;
  apptCancelledByThem: boolean;
  releasedByThem: boolean;
  /** The giver's front door may be chosen (listing handover porch/either, or a "looking for" listing). */
  porchAllowed: boolean;
  /** A safe spot may be chosen. */
  meetAllowed: boolean;
  preferredSpot: Spot | null;
  pickupRevealMode: RevealMode;
  pickupNoteLocked: boolean;
  pickupUnlockLocal: string | null;
  /** One-time porch address (reserved receiver with an OK'd front-door appointment; erased 24 h after the chat ends). */
  pickupNote: string | null;
  canShareAddress: boolean;
  pickedUp: boolean;
  prompt: Prompt | null;
  canPropose: boolean;
  canReserve: boolean;
  canRelease: boolean;
  canComplete: boolean;
  canNotMe: boolean;
  myReview: Review | null;
  myNote: string | null;
  theyReviewed: boolean;
  reviewsRevealed: boolean;
  theirReview: Review | null;
  theirNote: string | null;
  canReview: boolean;
  reviewUntilLocal: string | null;
  iReportedNoShow: boolean;
  canReportNoShow: boolean;
  watching: boolean;
  /** Server-suggested start for a new appointment (Calgary day YYYY-MM-DD and HH:MM). */
  suggestDay: string | null;
  suggestTime: string | null;
  messageCount: number;
  lastMessage: string | null;
  unread: boolean;
}

export interface ListingDetail {
  listing: Listing;
  spots: Spot[];
  trades: Trade[];
}

export interface Stall {
  key: string;
  name: string | null;
  /** Different neighbours who left a 👍 in the last 90 days. */
  neighbours: number;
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
const oneOf = <T extends string>(v: unknown, all: readonly T[], what: string): T => ((all as readonly unknown[]).includes(v) ? (v as T) : fail(what));
const HANDOVERS = ['meet', 'porch', 'either'] as const;
const handover = (v: unknown): Handover => ((HANDOVERS as readonly unknown[]).includes(v) ? (v as Handover) : 'meet');

export function parseTrust(raw: unknown): Trust {
  const t = obj(raw, 'trust');
  return { neighbours: num(t, 'neighbours'), completed: num(t, 'completed'), trusted: bool(t, 'trusted'), verified: bool(t, 'verified') };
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
    availableAgain: Array.isArray(m.available_again)
      ? m.available_again.map((r) => {
          const a = obj(r, 'available_again');
          return { id: str(a, 'id'), title: str(a, 'title') };
        })
      : [],
  };
}

const replyBucket = (v: unknown): ReplyBucket | null => (v === 'hour' || v === 'same_day' || v === 'few_days' ? v : null);

export function parseSpot(raw: unknown): Spot {
  const s = obj(raw, 'spot');
  return { id: str(s, 'id'), name: str(s, 'name'), address: str(s, 'address'), hours: str(s, 'hours'), communityName: strOrNull(s, 'community_name') };
}

export function parseListing(raw: unknown): Listing {
  const l = obj(raw, 'listing');
  return {
    id: str(l, 'id'),
    kind: kind(l.kind),
    title: str(l, 'title'),
    body: str(l, 'body'),
    priceCents: l.price_cents === null ? null : num(l, 'price_cents'),
    status: l.status === 'closed' ? 'closed' : 'open',
    handover: handover(l.handover),
    spot: l.spot ? parseSpot(l.spot) : null,
    reserved: bool(l, 'reserved'),
    done: bool(l, 'done'),
    doneOutside: bool(l, 'done_outside'),
    watching: bool(l, 'watching'),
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

const STATUSES = ['live', 'done', 'ended'] as const;
const STATES = ['open', 'reserved_me', 'reserved_other', 'done_me', 'done_other', 'closed', 'removed'] as const;
const REASONS = ['ended', 'not_available', 'listing_closed', 'sold_elsewhere', 'removed', 'blocked', 'left', 'quiet', 'not_me'] as const;
const PROMPTS = ['reserve', 'after_meet', 'picked_up', 'still_reserved'] as const;
const review = (v: unknown): Review | null => (v === 'good' || v === 'problem' ? v : null);

function parseAppointment(raw: unknown): Appointment {
  const a = obj(raw, 'appointment');
  return {
    byMe: bool(a, 'by_me'),
    ok: bool(a, 'ok'),
    pickupKind: a.pickup_kind === 'porch' ? 'porch' : 'safe_spot',
    spot: a.spot ? parseSpot(a.spot) : null,
    meetLocal: str(a, 'meet_local'),
    meetDay: str(a, 'meet_day'),
    passed: bool(a, 'passed'),
    expired: bool(a, 'expired'),
  };
}

export function parseTrade(raw: unknown): Trade {
  const t = obj(raw, 'trade');
  return {
    id: str(t, 'id'),
    listingId: str(t, 'listing_id'),
    listingTitle: strOrNull(t, 'listing_title'),
    listingKind: kind(t.listing_kind),
    listingPriceCents: typeof t.listing_price_cents === 'number' ? t.listing_price_cents : null,
    listingHandover: handover(t.listing_handover),
    listingUnderReview: bool(t, 'listing_under_review'),
    listingState: oneOf(t.listing_state, STATES, 'listing_state'),
    reservedWithName: strOrNull(t, 'reserved_with_name'),
    doneOutside: bool(t, 'done_outside'),
    role: t.role === 'owner' ? 'owner' : 'other',
    iGive: bool(t, 'i_give'),
    withName: strOrNull(t, 'with_name'),
    withLeft: bool(t, 'with_left'),
    withTrust: parseTrust(t.with_trust),
    withReplyBucket: replyBucket(t.with_reply_bucket),
    status: oneOf(t.status, STATUSES, 'status'),
    endReason: t.end_reason == null ? null : oneOf(t.end_reason, REASONS, 'end_reason'),
    endedByMe: bool(t, 'ended_by_me'),
    endedByThem: bool(t, 'ended_by_them'),
    endedLocal: strOrNull(t, 'ended_local'),
    appointment: t.appointment ? parseAppointment(t.appointment) : null,
    apptCancelledByThem: bool(t, 'appt_cancelled_by_them'),
    releasedByThem: bool(t, 'released_by_them'),
    porchAllowed: bool(t, 'porch_allowed'),
    meetAllowed: bool(t, 'meet_allowed'),
    preferredSpot: t.preferred_spot ? parseSpot(t.preferred_spot) : null,
    pickupRevealMode: t.pickup_reveal_mode === '1h_before' ? '1h_before' : 'now',
    pickupNoteLocked: bool(t, 'pickup_note_locked'),
    pickupUnlockLocal: strOrNull(t, 'pickup_unlock_local'),
    pickupNote: strOrNull(t, 'pickup_note'),
    canShareAddress: bool(t, 'can_share_address'),
    pickedUp: bool(t, 'picked_up'),
    prompt: t.prompt == null ? null : oneOf(t.prompt, PROMPTS, 'prompt'),
    canPropose: bool(t, 'can_propose'),
    canReserve: bool(t, 'can_reserve'),
    canRelease: bool(t, 'can_release'),
    canComplete: bool(t, 'can_complete'),
    canNotMe: bool(t, 'can_not_me'),
    myReview: review(t.my_review),
    myNote: strOrNull(t, 'my_note'),
    theyReviewed: bool(t, 'they_reviewed'),
    reviewsRevealed: bool(t, 'reviews_revealed'),
    theirReview: review(t.their_review),
    theirNote: strOrNull(t, 'their_note'),
    canReview: bool(t, 'can_review'),
    reviewUntilLocal: strOrNull(t, 'review_until_local'),
    iReportedNoShow: bool(t, 'i_reported_no_show'),
    canReportNoShow: bool(t, 'can_report_no_show'),
    watching: bool(t, 'watching'),
    suggestDay: strOrNull(t, 'suggest_day'),
    suggestTime: strOrNull(t, 'suggest_time'),
    messageCount: typeof t.message_count === 'number' ? t.message_count : 0,
    lastMessage: strOrNull(t, 'last_message'),
    unread: bool(t, 'unread'),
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
    return { key: str(s, 'key'), name: strOrNull(s, 'name'), neighbours: num(s, 'neighbours'), tier: tier >= 3 ? 3 : tier === 2 ? 2 : 1 };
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

/** One of my listings with its state (requirement v2.17 My listings). */
export interface MyListing extends Listing {
  liveChats: number;
  reservedWith: string | null;
  /** Who it went to; null when done with someone outside the app. */
  doneWith: string | null;
  /** A question from the app waits for me on one of its chats. */
  needsMe: boolean;
}

export function parseMyListing(raw: unknown): MyListing {
  const l = obj(raw, 'listing');
  return {
    ...parseListing(raw),
    liveChats: typeof l.live_chats === 'number' ? l.live_chats : 0,
    reservedWith: strOrNull(l, 'reserved_with'),
    doneWith: strOrNull(l, 'done_with'),
    needsMe: bool(l, 'needs_me'),
  };
}

export const DONE_LABEL: Record<ListingKind, string> = { sell: 'Sold', free: 'Given away', swap: 'Swapped', looking: 'Found' };
const DONE_ELSEWHERE: Record<ListingKind, string> = {
  sell: 'Sold to another neighbour',
  free: 'Given to another neighbour',
  swap: 'Swapped with another neighbour',
  looking: 'Found with another neighbour',
};

/** "Open · 2 chats", "Reserved · Ben", "Sold · Ben", "Closed" for a listing of mine. */
export function myListingState(l: MyListing): string {
  if (l.done) return `${DONE_LABEL[l.kind]} · ${l.doneWith ?? 'outside the app'}`;
  if (l.hidden && l.status === 'open') return 'Under review';
  if (l.status === 'closed') return 'Closed';
  if (l.reserved) return `Reserved${l.reservedWith ? ` · ${l.reservedWith}` : ''}`;
  return l.liveChats > 0 ? `Open · ${l.liveChats} chat${l.liveChats === 1 ? '' : 's'}` : 'Open · no chats yet';
}

/** Why a chat ended, in a few words. */
export function endLabel(t: Pick<Trade, 'endReason' | 'endedByThem' | 'withName' | 'iGive' | 'listingKind'>): string {
  const who = t.withName ?? 'them';
  switch (t.endReason) {
    case 'ended':
      return t.endedByThem ? `Ended by ${who}` : 'Ended';
    case 'not_available':
      return t.iGive ? 'Ended · not available' : 'Not available';
    case 'listing_closed':
      return 'Listing closed';
    case 'sold_elsewhere':
      return DONE_ELSEWHERE[t.listingKind];
    case 'removed':
      return 'Removed by the team';
    case 'blocked':
      return 'No longer available';
    case 'left':
      return 'This neighbour left';
    case 'quiet':
      return 'Ended — no reply';
    case 'not_me':
      return t.iGive ? `${who} said “Not me”` : 'You said “Not me”';
    default:
      return 'Ended';
  }
}

/** Short status of a chat for the chat header and the inbox. */
export function stageLabel(t: Trade): string {
  if (t.status === 'ended') return endLabel(t);
  if (t.status === 'done') return t.canReview ? `${DONE_LABEL[t.listingKind]} · review?` : DONE_LABEL[t.listingKind];
  if (t.prompt) return 'Your answer needed';
  if (t.listingState === 'reserved_other') return 'Reserved for another';
  if (t.appointment && !t.appointment.ok && !t.appointment.expired) return t.appointment.byMe ? 'Waiting for OK' : 'OK the time?';
  if (t.listingState === 'reserved_me') return t.iGive ? 'Reserved' : 'Reserved for you';
  if (t.appointment?.ok) return 'Appointment set';
  return 'Chatting';
}

/** The chat waits for me: news, a question from the app, an appointment to OK, a review to write. */
export function needsMe(t: Trade): boolean {
  return (
    t.unread ||
    t.prompt !== null ||
    (t.status === 'live' && !!t.appointment && !t.appointment.ok && !t.appointment.byMe && !t.appointment.expired) ||
    t.canReview
  );
}

/** Active chats with the ones waiting for me first; otherwise the server order is kept. */
export function sortActive(trades: Trade[]): Trade[] {
  return [...trades.filter(needsMe), ...trades.filter((t) => !needsMe(t))];
}

/** Whose front door a porch pickup is: always the person handing the item over. */
export function porchLabel(t: Pick<Trade, 'iGive' | 'withName'>): string {
  if (t.iGive) return 'Your front door';
  return t.withName ? `${t.withName}’s front door` : 'Their front door';
}

/** How to pay (requirement v2.17): only once you have the item; at the door, cash or e-Transfer. */
export function payLine(t: Pick<Trade, 'iGive' | 'withName' | 'listingKind'>, porch: boolean): string | null {
  if (t.listingKind === 'free' || t.listingKind === 'swap') return null;
  if (t.iGive) return porch ? 'Ask for the cash to be left where you say, or an e-Transfer after pickup — never before.' : 'Take payment when you hand it over.';
  const who = t.withName ?? 'the giver';
  return porch
    ? `Pay once you have it: leave the cash where ${who} asks, or send the e-Transfer after you pick it up.`
    : 'Check the item, then pay. Never pay in advance.';
}

/** The last price offered in the chat ("💵 Offer: $25 …" / "💵 Counter offer: $28"), in cents. */
export function lastOfferCents(messages: { body: string }[]): number | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = /💵\s*(?:Counter offer|Offer):\s*\$([\d,]+(?:\.\d{1,2})?)/.exec(messages[i].body);
    if (m) return parsePrice(m[1]);
  }
  return null;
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

/** "Verified resident · 🤝 Trusted trader · 👍 from 6 neighbours · 9 completed" for a trader. */
export function trustLine(t: Trust): string {
  const parts = [t.verified ? 'Verified resident' : 'Not verified yet'];
  if (t.trusted) parts.push('🤝 Trusted trader');
  if (t.neighbours > 0) parts.push(`👍 from ${t.neighbours} neighbour${t.neighbours === 1 ? '' : 's'}`);
  parts.push(t.completed > 0 ? `${t.completed} completed` : 'no trades yet');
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
export const fetchMySpots = (c: SupabaseClient) => rpc(c, 'market_my_spots', undefined, (r) => arr(r, 'spots').map(parseSpot));
export const fetchStalls = (c: SupabaseClient) => rpc(c, 'market_stalls', undefined, parseStalls);
export const declareAdult = (c: SupabaseClient) => rpc(c, 'market_declare_adult', { wording_version: ADULT_WORDING }, parseMe);
export const createListing = (
  c: SupabaseClient,
  a: { actionId: string; kind: ListingKind; title: string; body: string; priceCents: number | null; handover: Handover; spotId: string | null },
) =>
  rpc(
    c,
    'market_create_listing',
    { action_id: a.actionId, kind: a.kind, title: a.title, body: a.body, price_cents: a.priceCents, handover: a.handover, spot_id: a.spotId },
    (r) => parseListing(obj(r, 'created').listing),
  );
export const closeListing = (c: SupabaseClient, id: string) => rpc(c, 'market_close_listing', { listing_id: id }, parseListing);
/** "Tell me if it's available again" (on) or stop / seen (off). */
export const watchListing = (c: SupabaseClient, id: string, watch: boolean) =>
  rpc(c, 'market_watch', { listing_id: id, watch }, (r) => bool(obj(r, 'watch'), 'watching'));
/** Start a 1:1 chat on a listing (verified 18+ only). */
export const startTrade = (c: SupabaseClient, a: { actionId: string; listingId: string; message: string }) =>
  rpc(c, 'market_start_trade', { action_id: a.actionId, listing_id: a.listingId, message: a.message }, parseTrade);
export const fetchTradeMessages = (c: SupabaseClient, tradeId: string) =>
  rpc(c, 'market_trade_messages', { trade_id: tradeId }, (r) => arr(r, 'messages').map(parseTradeMessage));
export const sendTradeMessage = (c: SupabaseClient, a: { actionId: string; tradeId: string; body: string }) =>
  rpc(c, 'market_send_message', { action_id: a.actionId, trade_id: a.tradeId, body: a.body }, parseTradeMessage);
/** End a chat: 'ended' (either side) or 'not_available' (the giver). */
export const endChat = (c: SupabaseClient, id: string, reason: 'ended' | 'not_available' = 'ended') =>
  rpc(c, 'market_end_chat', { trade_id: id, reason }, parseTrade);
/** The optional appointment. `meetLocal` is the Calgary wall-clock time as typed ("2026-12-20T14:30"); the server turns it into an instant. */
export const proposeAppointment = (c: SupabaseClient, a: { tradeId: string; pickupKind: PickupKind; spotId: string | null; meetLocal: string }) =>
  rpc(c, 'market_propose_appointment', { trade_id: a.tradeId, pickup_kind: a.pickupKind, spot_id: a.spotId, meet_local: a.meetLocal }, parseTrade);
export const okAppointment = (c: SupabaseClient, id: string) => rpc(c, 'market_ok_appointment', { trade_id: id }, parseTrade);
export const cancelAppointment = (c: SupabaseClient, id: string) => rpc(c, 'market_cancel_appointment', { trade_id: id }, parseTrade);
export const sharePickupAddress = (c: SupabaseClient, id: string, pickupNote: string, revealMode: RevealMode = 'now') =>
  rpc(c, 'market_share_pickup_address', { trade_id: id, pickup_note: pickupNote, reveal_mode: revealMode }, parseTrade);
export const reserveFor = (c: SupabaseClient, id: string) => rpc(c, 'market_reserve', { trade_id: id }, parseTrade);
/** The giver opens the listing again, or the receiver can't make it. */
export const releaseReservation = (c: SupabaseClient, id: string) => rpc(c, 'market_release', { trade_id: id }, parseTrade);
export const didntHappen = (c: SupabaseClient, id: string) => rpc(c, 'market_didnt_happen', { trade_id: id }, parseTrade);
export const keepReserved = (c: SupabaseClient, id: string) => rpc(c, 'market_keep_reserved', { trade_id: id }, parseTrade);
export const markPickedUp = (c: SupabaseClient, id: string) => rpc(c, 'market_picked_up', { trade_id: id }, parseTrade);
/** Done: with this chat, or with someone outside the app (tradeId null). */
export const completeListing = (c: SupabaseClient, listingId: string, tradeId: string | null) =>
  rpc(c, 'market_complete', { listing_id: listingId, trade_id: tradeId }, (r) => {
    const o = obj(r, 'completed');
    return { listing: parseListing(o.listing), trade: o.trade ? parseTrade(o.trade) : null };
  });
export const notMe = (c: SupabaseClient, id: string) => rpc(c, 'market_not_me', { trade_id: id }, parseTrade);
export const reviewTrade = (c: SupabaseClient, id: string, good: boolean, note = '') => rpc(c, 'market_review', { trade_id: id, good, note }, parseTrade);
export const reportNoShow = (c: SupabaseClient, id: string, note = '') => rpc(c, 'market_report_no_show', { trade_id: id, note }, parseTrade);
export const reportListing = (c: SupabaseClient, id: string, reason: string) => rpc(c, 'market_report', { listing_id: id, reason }, () => true);
export const fetchVerification = (c: SupabaseClient) => rpc(c, 'verification_status', undefined, parseVerification);
export const checkLocation = (c: SupabaseClient, p: { lat: number; lng: number; accuracy: number }) =>
  rpc(c, 'verification_check', { lat: p.lat, lng: p.lng, accuracy: p.accuracy }, parseVerification);
