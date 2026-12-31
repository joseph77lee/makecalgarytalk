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
/** The same warnings under a chat message: there it is the message, not the listing, that asks. */
export const CHAT_WARNING_TEXT: Record<ScamWarning, string> = {
  prepayment: 'This message asks for money before you meet (deposit, e-transfer, gift card). Never pay before you see the item in person.',
  overpayment: WARNING_TEXT.overpayment,
};

/** The private-message line on a listing: who to message, and the payment advice only for sales. */
export function listingContactText(kind: ListingKind): string {
  if (kind === 'sell') return 'No public comments here — message the seller privately to agree on details. Pay only once you have the item — never in advance.';
  if (kind === 'free') return 'No public comments here — message the giver privately to agree on details.';
  return 'No public comments here — message them privately to agree on details.';
}

/** The quiet safety line at the top of a trade chat; payment is mentioned only for sales. */
export function chatSafetyText(kind: ListingKind): string {
  const rest = 'Send a home address only with 🏠 Send address · Messages clear 30 days after the chat ends.';
  return kind === 'sell' ? `🔒 Pay only once you have the item · ${rest}` : `🔒 ${rest}`;
}

/** Why "Post listing" is still disabled, or null when the listing can be posted. */
export function postHint(kind: ListingKind, title: string, priceCents: number | null): string | null {
  const noTitle = title.trim().length < 3;
  const noPrice = kind === 'sell' && priceCents === null;
  if (noTitle && noPrice) return 'Add a title (3+ characters) and a price to post.';
  if (noTitle) return 'Add a title (3+ characters) to post.';
  if (noPrice) return 'Add a price to post.';
  return null;
}

/** The giver's quick reply that accepts the last offer, with the amount so it is never ambiguous. */
export function acceptReply(cents: number): { label: string; body: string } {
  return { label: `Accept ${dollars(cents)}`, body: `Sounds good — I accept ${dollars(cents)}!` };
}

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

/** How the item is handed over (requirement v2.18): pickup at the giver's place and/or meeting somewhere else. */
export type Handover = 'home' | 'meet' | 'either';
/** The listing's handover in words: whose place, and/or meeting somewhere ("Ann" → "Pickup at Ann’s place"). */
export function handoverText(h: Handover, name: string | null, mine: boolean): string {
  const place = mine ? '🏠 Pickup at your place' : `🏠 Pickup at ${name ? `${name}’s` : 'their'} place`;
  if (h === 'home') return place;
  if (h === 'meet') return '📍 Meet somewhere';
  return `${place} or 📍 meet somewhere`;
}

/** The payment a sale accepts, in words ("Cash", "e-Transfer", "Cash or e-Transfer"). */
export function paymentLabel(cash: boolean, etransfer: boolean): string | null {
  if (cash && etransfer) return 'Cash or e-Transfer';
  if (cash) return 'Cash';
  if (etransfer) return 'e-Transfer';
  return null;
}

export interface Listing {
  id: string;
  kind: ListingKind;
  title: string;
  body: string;
  priceCents: number | null;
  /** The final price I wrote down when I marked my sale done; null when left empty and for everyone else. */
  soldCents: number | null;
  status: 'open' | 'closed';
  handover: Handover;
  /** Sale listings: the payment accepted (always false for other kinds). */
  payCash: boolean;
  payEtransfer: boolean;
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
  /** Photo ids in order, the cover first (requirement v2.34). */
  photos: string[];
  /** Reported photos wait for the operator; only the owner still gets them. */
  photosHidden: boolean;
  iReported: boolean;
}

/** Where an appointment is: the giver's place, or a place typed in. */
export type PickupKind = 'home' | 'meet';
export type ChatStatus = 'live' | 'done' | 'ended';
export type ListingState = 'open' | 'reserved_me' | 'reserved_other' | 'done_me' | 'done_other' | 'closed' | 'removed';
export type EndReason = 'ended' | 'not_available' | 'listing_closed' | 'sold_elsewhere' | 'removed' | 'blocked' | 'left' | 'quiet' | 'not_me';
/** A question the app asks the giver in the deal bar (requirement v2.20 §13.3). */
export type Prompt = 'sold_check' | 'picked_up' | 'received_check';
export type Review = 'good' | 'problem';

/** The optional appointment: a Calgary time and a place, proposed by one side and OK'd by the other. */
export interface Appointment {
  byMe: boolean;
  ok: boolean;
  pickupKind: PickupKind;
  /** The typed place (meet only). */
  place: string | null;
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
  listingPayCash: boolean;
  listingPayEtransfer: boolean;
  listingUnderReview: boolean;
  listingState: ListingState;
  /** Giver only: who the listing is reserved for, when it is another chat. */
  reservedWithName: string | null;
  doneOutside: boolean;
  role: 'owner' | 'other';
  /** I hand the item over: I reserve, mark it done and may send my address. */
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
  /** The giver's place may be chosen (listing handover home/either, or a "looking for" listing). */
  homeAllowed: boolean;
  /** Meeting somewhere else may be chosen. */
  meetAllowed: boolean;
  /** The pickup address, while the listing is reserved for this chat (48 h from sending) and 24 h after Done. */
  pickupNote: string | null;
  /** Giver only: the address is out, and until when it stays (Calgary time, formatted by the server). */
  addressSent: boolean;
  addressUntilLocal: string | null;
  canShareAddress: boolean;
  pickedUp: boolean;
  prompt: Prompt | null;
  canPropose: boolean;
  canReserve: boolean;
  canRelease: boolean;
  canComplete: boolean;
  myReview: Review | null;
  myNote: string | null;
  theyReviewed: boolean;
  reviewsRevealed: boolean;
  theirReview: Review | null;
  theirNote: string | null;
  canReview: boolean;
  /** Done within the last 7 days (v2.28: Chats keeps it until reviewed). */
  recentDone: boolean;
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
const HANDOVERS = ['home', 'meet', 'either'] as const;
const handover = (v: unknown): Handover => ((HANDOVERS as readonly unknown[]).includes(v) ? (v as Handover) : 'home');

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

export function parseListing(raw: unknown): Listing {
  const l = obj(raw, 'listing');
  return {
    id: str(l, 'id'),
    kind: kind(l.kind),
    title: str(l, 'title'),
    body: str(l, 'body'),
    priceCents: l.price_cents === null ? null : num(l, 'price_cents'),
    soldCents: typeof l.sold_cents === 'number' ? l.sold_cents : null,
    status: l.status === 'closed' ? 'closed' : 'open',
    handover: handover(l.handover),
    payCash: bool(l, 'pay_cash'),
    payEtransfer: bool(l, 'pay_etransfer'),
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
    photosHidden: l.photos_hidden === true,
    iReported: l.i_reported === true,
    photos: Array.isArray(l.photos) ? l.photos.filter((p): p is string => typeof p === 'string') : [],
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
const PROMPTS = ['sold_check', 'picked_up', 'received_check'] as const;
const review = (v: unknown): Review | null => (v === 'good' || v === 'problem' ? v : null);

function parseAppointment(raw: unknown): Appointment {
  const a = obj(raw, 'appointment');
  return {
    byMe: bool(a, 'by_me'),
    ok: bool(a, 'ok'),
    pickupKind: a.pickup_kind === 'home' ? 'home' : 'meet',
    place: strOrNull(a, 'place'),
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
    listingPayCash: bool(t, 'listing_pay_cash'),
    listingPayEtransfer: bool(t, 'listing_pay_etransfer'),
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
    homeAllowed: bool(t, 'home_allowed'),
    meetAllowed: bool(t, 'meet_allowed'),
    pickupNote: strOrNull(t, 'pickup_note'),
    addressSent: bool(t, 'address_sent'),
    addressUntilLocal: strOrNull(t, 'address_until_local'),
    canShareAddress: bool(t, 'can_share_address'),
    pickedUp: bool(t, 'picked_up'),
    prompt: t.prompt == null ? null : oneOf(t.prompt, PROMPTS, 'prompt'),
    canPropose: bool(t, 'can_propose'),
    canReserve: bool(t, 'can_reserve'),
    canRelease: bool(t, 'can_release'),
    canComplete: bool(t, 'can_complete'),
    myReview: review(t.my_review),
    myNote: strOrNull(t, 'my_note'),
    theyReviewed: bool(t, 'they_reviewed'),
    reviewsRevealed: bool(t, 'reviews_revealed'),
    theirReview: review(t.their_review),
    theirNote: strOrNull(t, 'their_note'),
    canReview: bool(t, 'can_review'),
    recentDone: bool(t, 'recent_done'),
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
  return { listing: parseListing(d.listing), trades: arr(d.trades, 'trades').map(parseTrade) };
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
  if (l.done) return `${DONE_LABEL[l.kind]} · ${l.doneWith ? shortName(l.doneWith) : 'outside the app'}`;
  if (l.hidden && l.status === 'open') return 'Under review';
  if (l.status === 'closed') return 'Closed';
  if (l.reserved) return `Reserved${l.reservedWith ? ` · ${shortName(l.reservedWith)}` : ''}`;
  return l.liveChats > 0 ? `Open · ${l.liveChats} chat${l.liveChats === 1 ? '' : 's'}` : 'Open · no chats yet';
}

/** A 👍 note shown on a house, signed only with the writer's community and month (v2.17 / v2.28). */
export interface HouseNote {
  id: string;
  note: string;
  communityName: string | null;
  month: string;
  canReport: boolean;
  iReported: boolean;
}

/** My own market record (Home → Market, requirement v2.28 §9). */
export interface MyRecord {
  trust: Trust;
  /** Active / Done = my listings; others = done trades on other residents' listings (From others). */
  counts: { active: number; done: number; others: number; notes: number };
  /** The latest 3 notes; See all pages through the rest. */
  notes: HouseNote[];
}

export type RecordListing = MyListing & { doneMonth: string | null };
export type OtherTrade = { trade: Trade; month: string | null };
export const PAGE = 20;

/** Another resident's house market section (requirement v2.28 §9). */
export interface HouseRecord {
  open: boolean;
  mine: boolean;
  /** The owner blocked me (or I them): nothing is shown. */
  hidden: boolean;
  /** Signed out: history and notes are for members. */
  membersOnly: boolean;
  trust: Trust | null;
  /** The first 3 open listings and how many there are (See all). */
  listings: Listing[];
  listingsCount: number;
  /** The latest 3 trades of the last 90 days and how many there were. */
  recent: { title: string; kind: ListingKind; month: string }[];
  recentCount: number;
  /** The latest 2 public 👍 notes and how many there are (See all notes). */
  notes: HouseNote[];
  notesCount: number;
}

export type ListingReportReason = 'spam' | 'not_allowed' | 'graphic' | 'personal_info' | 'other';

/** Why a listing is reported (requirement v2.38 §13.3); "Nudity or violence" is about its photos. */
export function listingReportReasons(hasPhotos: boolean): { value: ListingReportReason; label: string }[] {
  return [
    { value: 'spam', label: 'Scam or spam' },
    { value: 'not_allowed', label: 'Item not allowed' },
    ...(hasPhotos ? [{ value: 'graphic', label: 'Nudity or violence' } as const] : []),
    { value: 'personal_info', label: 'Personal information' },
    { value: 'other', label: 'Something else' },
  ];
}

export const NOTE_REPORT_REASONS = ['personal_info', 'spam', 'hate', 'other'] as const;
export type NoteReportReason = (typeof NOTE_REPORT_REASONS)[number];
export const NOTE_REPORT_LABEL: Record<NoteReportReason, string> = {
  personal_info: 'Personal information',
  spam: 'Spam or advertising',
  hate: 'Hateful or rude',
  other: 'Something else',
};

function parseNote(raw: unknown): HouseNote {
  const n = obj(raw, 'note');
  return { id: str(n, 'id'), note: str(n, 'note'), communityName: strOrNull(n, 'community_name'), month: str(n, 'month'), canReport: bool(n, 'can_report'), iReported: n.i_reported === true };
}

export function parseMyRecord(raw: unknown): MyRecord {
  const r = obj(raw, 'record');
  const c = obj(r.counts, 'counts');
  return {
    trust: parseTrust(r.trust),
    counts: { active: num(c, 'active'), done: num(c, 'done'), others: num(c, 'others'), notes: num(c, 'notes') },
    notes: arr(r.notes, 'notes').map(parseNote),
  };
}

const parseRecordListing = (l: unknown): RecordListing => ({ ...parseMyListing(l), doneMonth: strOrNull(obj(l, 'listing'), 'done_month') });
const parseOtherTrade = (x: unknown): OtherTrade => {
  const o = obj(x, 'other trade');
  return { trade: parseTrade(o.trade), month: strOrNull(o, 'month') };
};

export function parseHouseRecord(raw: unknown): HouseRecord {
  const r = obj(raw, 'house record');
  if (!bool(r, 'open'))
    return { open: false, mine: false, hidden: false, membersOnly: false, trust: null, listings: [], listingsCount: 0, recent: [], recentCount: 0, notes: [], notesCount: 0 };
  return {
    open: true,
    mine: bool(r, 'mine'),
    hidden: bool(r, 'hidden'),
    membersOnly: bool(r, 'members_only'),
    trust: r.trust ? parseTrust(r.trust) : null,
    listings: arr(r.listings, 'listings').map(parseListing),
    listingsCount: typeof r.listings_count === 'number' ? r.listings_count : 0,
    recentCount: typeof r.recent_count === 'number' ? r.recent_count : 0,
    notesCount: typeof r.notes_count === 'number' ? r.notes_count : 0,
    recent: arr(r.recent, 'recent').map((x) => {
      const o = obj(x, 'recent');
      return { title: str(o, 'title'), kind: kind(o.kind), month: str(o, 'month') };
    }),
    notes: arr(r.notes, 'notes').map(parseNote),
  };
}

/** A note that looks like an address, phone number, email or postal code stays private (the server decides;
 * this mirrors market.looks_private so the review box can warn before sending). */
export function looksPrivate(text: string): boolean {
  const t = text.toLowerCase();
  const street =
    'st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|way|cres|crescent|close|cl|court|ct|pl|place|lane|ln|trail|tr|gate|heights|hts|park|pk|grove|mews|link|green|view|terrace|ter|square|sq|circle|cir|bay|common|commons|landing|manor|point|rise|row|hill|hills';
  return (
    /[^@\s]+@[^@\s]+\.[a-z]{2,}/.test(t) ||
    /([0-9][ ().-]*){7,}/.test(t) ||
    /\b[a-z][0-9][a-z] ?[0-9][a-z][0-9]\b/.test(t) ||
    new RegExp(`\\b[0-9]{1,5}( +[a-z]+){1,3} +(${street})\\b`).test(t)
  );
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
  if (t.prompt && t.prompt !== 'received_check') return 'Your answer needed';
  if (t.listingState === 'reserved_other') return 'Reserved for another';
  if (t.listingState === 'reserved_me') return t.iGive ? 'Reserved' : 'Reserved for you';
  return 'Chatting';
}

/** The chat waits for me: news, a question from the app, a review to write. The receiver's
 * "Did you get the item?" (v2.27) is quiet: it shows only in the deal strip. */
export function needsMe(t: Trade): boolean {
  return t.unread || (t.prompt !== null && t.prompt !== 'received_check') || t.canReview;
}

/** Why a chat ended, in a full sentence (the deal bar of an ended chat). */
export function endDetail(t: Trade): string {
  const other = t.withName ?? 'Your neighbour';
  const detail: Record<EndReason, string> = {
    ended: t.endedByThem ? `${other} ended this chat.${t.iGive ? ' Your listing is open for other neighbours.' : ''}` : 'You ended this chat.',
    not_available: t.iGive ? 'You told them it is not available.' : `${other} said it is not available any more.`,
    listing_closed: t.iGive ? 'You closed the listing.' : `${other} closed the listing.`,
    sold_elsewhere: 'It went to another neighbour.',
    removed: 'The MakeCalgaryTalk team removed this listing.',
    blocked: 'This chat is no longer available.',
    left: 'This neighbour deleted their account.',
    quiet: 'No messages for 30 days, so the chat ended.',
    not_me: t.iGive ? `${other} said they did not receive it. The listing is open again.` : 'You said this was not you. The listing is open again for others.',
  };
  return detail[t.endReason ?? 'ended'];
}

const VERB: Record<ListingKind, string> = { sell: 'sell', free: 'give', swap: 'swap', looking: 'give' };

/**
 * The deal strip (requirement v2.22 §13.3): a short title and, at most, one short fact on the strip; the
 * guidance and the details (payment, place, address expiry, reviews) are listed at the top of More.
 */
export interface DealLine {
  title: string;
  /** A short fact kept on the strip ("📅 Thu 11:00 AM", "🏠 Address sent"), or an ended chat's reason. */
  sub: string | null;
  /** Guidance and details shown at the top of the More panel. */
  info: string[];
  /** Something changed or the app asks: the strip is highlighted. */
  attention: boolean;
}

/** A name shortened for one-line titles (names may be 24 characters with no spaces). */
export function shortName(name: string, max = 12): string {
  const chars = [...name];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : name;
}

export function dealLine(t: Trade): DealLine {
  const line = dealLineFull({ ...t, withName: t.withName ? shortName(t.withName) : null });
  // The strip shows the short name; More shows the whole name first when it was shortened.
  const full = t.withName;
  if (full && shortName(full) !== full && t.status !== 'ended') line.info = [`Trading with ${full}`, ...line.info.map((x) => x.split(shortName(full)).join(full))];
  return line;
}

function dealLineFull(t: Trade): DealLine {
  const o = t.withName ?? 'your neighbour';
  const join = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(' · ') || null;
  const list = (...parts: (string | null | false | undefined)[]) => parts.filter((x): x is string => !!x);
  const pay = payLine(t);
  const review = t.listingUnderReview ? 'Under review — the listing was reported; no new reservations for now.' : null;
  const addressInfo =
    t.pickupNote && t.addressUntilLocal ? `🏠 The address is removed ${t.addressUntilLocal} (Calgary time), or as soon as the reservation ends.` : null;
  if (t.status === 'ended') return { title: endLabel(t), sub: endDetail(t), info: [], attention: t.unread };
  if (t.status === 'done') {
    const done = DONE_LABEL[t.listingKind];
    const title = t.iGive ? `✓ ${done} to ${o}` : `✓ ${o} marked this as ${done.toLowerCase()} to you`;
    const theirs =
      t.reviewsRevealed && t.theirReview === 'good' ? `👍 from ${o}${t.theirNote ? `: “${t.theirNote}”` : ''}` : null;
    return {
      title,
      sub: null,
      info: list(
        t.canReview && `A review is optional${t.reviewUntilLocal ? ` (until ${t.reviewUntilLocal})` : ''}.`,
        t.myReview && `You left ${t.myReview === 'good' ? '👍' : '😕'}${t.myNote && t.myReview === 'good' ? `: “${t.myNote}”` : ''}`,
        theirs,
        !t.reviewsRevealed && t.theyReviewed && `${o} left a review — you’ll see it when you write yours, or in 7 days.`,
      ),
      attention: t.canReview || t.unread,
    };
  }
  if (t.iGive && t.prompt === 'sold_check') {
    return {
      title: `Did you ${VERB[t.listingKind]} it to ${o}?`,
      sub: null,
      info: list('“Not yet” keeps it reserved — we ask again in 2 days. Or cancel the reservation to open it for others.', addressInfo),
      attention: true,
    };
  }
  if (t.iGive && t.prompt === 'picked_up') return { title: `${o} says they received it`, sub: null, info: ['Mark it done to finish the trade.'], attention: true };
  if (!t.iGive && t.prompt === 'received_check') {
    return {
      title: 'Did you get the item?',
      sub: null,
      info: list(`Tap “Yes, I received it” once you have it — ${o} is asked to mark it done.`, addressInfo, pay),
      attention: true,
    };
  }
  if (t.listingState === 'reserved_other') {
    return t.iGive
      ? { title: `Reserved for ${t.reservedWithName ?? 'another neighbour'}`, sub: null, info: [`Cancel that reservation in their chat to reserve it for ${o}.`], attention: false }
      : { title: 'Reserved for another neighbour', sub: null, info: ['You can keep chatting. Tap 🔔 Tell me to hear if it is available again.'], attention: t.unread };
  }
  if (t.listingState === 'reserved_me') {
    return {
      title: t.iGive ? `🔖 Reserved for ${o}` : '🔖 Reserved for you',
      sub: join(t.iGive && t.addressSent && '🏠 Address sent', !t.iGive && t.pickedUp && '✓ You said you received it'),
      info: list(review, addressInfo, pay),
      attention: t.unread,
    };
  }
  if (t.releasedByThem) {
    return t.iGive
      ? { title: `${o} cancelled the reservation`, sub: null, info: ['The listing is open for other neighbours again.'], attention: true }
      : { title: `${o} cancelled the reservation`, sub: null, info: ['It is no longer reserved for you.'], attention: true };
  }
  return {
    title: `Chatting with ${o}`,
    sub: null,
    info: list(review, t.iGive ? `Reserve it for ${o} once you agree.` : 'Agree on a time and place in the chat.', pay),
    attention: false,
  };
}

/** "Bought from Ann", "Got from Ann", "Swapped with Ann", "Gave to Ben" for a trade on someone else's listing. */
export function otherTradeLine(t: Trade): string {
  const who = t.withName ? shortName(t.withName) : 'a neighbour';
  if (t.iGive) return `Gave to ${who}`;
  if (t.listingKind === 'sell') return `Bought from ${who}`;
  if (t.listingKind === 'swap') return `Swapped with ${who}`;
  return `Got from ${who}`;
}

/** A chat in progress, shown on Chats (v2.28): live, done until reviewed (7 days), or ended with unread news. */
export function inChats(t: Trade): boolean {
  return t.status === 'live' || (t.status === 'done' && t.canReview && t.recentDone) || t.unread;
}

/** Where a chat goes on Chats (requirement §13.3): 0 the app asks me, 1 unread news, 2 a review to write, 3 the rest. */
export function chatRank(t: Trade): number {
  if (t.prompt === 'sold_check' || t.prompt === 'picked_up') return 0;
  if (t.unread) return 1;
  if (t.canReview) return 2;
  return 3;
}

/** Chats in rank order; within a rank the server order is kept (the sort is stable). */
export function sortActive(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => chatRank(a) - chatRank(b));
}

/** Whose place a pickup is: always the person handing the item over. */
export function placeLabel(t: Pick<Trade, 'iGive' | 'withName'>): string {
  if (t.iGive) return 'Your place';
  return t.withName ? `${t.withName}’s place` : 'Their place';
}

/** How to pay (requirement v2.18): what the sale accepts; the details are agreed in the chat. */
export function payLine(t: Pick<Trade, 'iGive' | 'listingKind' | 'listingPayCash' | 'listingPayEtransfer'>): string | null {
  const how = t.listingKind === 'sell' ? paymentLabel(t.listingPayCash, t.listingPayEtransfer) : null;
  if (!how) return null;
  return t.iGive
    ? `You take ${how.replace('Cash', 'cash')}. Agree the details in the chat.`
    : `${how}, once you have the item. Never pay in advance.`;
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

/** The price on a listing of mine: once sold, what I wrote down, or clearly the listed price (requirement v2.32 §9). */
export function myPriceLabel(l: Pick<Listing, 'kind' | 'priceCents' | 'soldCents' | 'done'>): string {
  if (l.kind !== 'sell' || !l.done) return priceLabel(l);
  return l.soldCents !== null ? `Sold for ${dollars(l.soldCents)}` : `Listed at ${priceLabel(l)}`;
}

export const SOLD_PRICE_HINT = 'Type a price like 110, or leave it empty.';

/** The optional "Sold for" field: empty is fine (no price recorded); anything else must be a price. */
export function soldPrice(text: string): { ok: boolean; cents: number | null } {
  if (text.trim() === '') return { ok: true, cents: null };
  const cents = parsePrice(text);
  return { ok: cents !== null, cents };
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
export const fetchMyRecord = (c: SupabaseClient) => rpc(c, 'market_my_record', undefined, parseMyRecord);
export const fetchHouseRecord = (c: SupabaseClient, houseId: string) => rpc(c, 'market_house_record', { house_id: houseId }, parseHouseRecord);
export const fetchMyRecordListings = (c: SupabaseClient, state: 'active' | 'done', offset: number) =>
  rpc(c, 'market_my_record_listings', { state, offset_n: offset, page_size: PAGE }, (r) => arr(r, 'listings').map(parseRecordListing));
export const fetchMyRecordOthers = (c: SupabaseClient, offset: number) =>
  rpc(c, 'market_my_record_others', { offset_n: offset, page_size: PAGE }, (r) => arr(r, 'others').map(parseOtherTrade));
export const fetchMyRecordNotes = (c: SupabaseClient, offset: number) =>
  rpc(c, 'market_my_record_notes', { offset_n: offset, page_size: PAGE }, (r) => arr(r, 'notes').map(parseNote));
export const fetchHouseListings = (c: SupabaseClient, houseId: string, offset: number) =>
  rpc(c, 'market_house_listings', { house_id: houseId, offset_n: offset, page_size: PAGE }, (r) => arr(r, 'listings').map(parseListing));
export const fetchHouseNotes = (c: SupabaseClient, houseId: string, offset: number) =>
  rpc(c, 'market_house_notes', { house_id: houseId, offset_n: offset, page_size: PAGE }, (r) => arr(r, 'notes').map(parseNote));
export const reportNote = (c: SupabaseClient, noteId: string, reason: NoteReportReason, details: string) =>
  rpc(c, 'market_report_note', { note_id: noteId, reason, details }, () => undefined);
export const fetchStalls = (c: SupabaseClient) => rpc(c, 'market_stalls', undefined, parseStalls);
export const declareAdult = (c: SupabaseClient) => rpc(c, 'market_declare_adult', { wording_version: ADULT_WORDING }, parseMe);
export const createListing = (
  c: SupabaseClient,
  a: {
    actionId: string;
    kind: ListingKind;
    title: string;
    body: string;
    priceCents: number | null;
    handover: Handover;
    payCash: boolean;
    payEtransfer: boolean;
    photoIds: string[];
  },
) =>
  rpc(
    c,
    'market_create_listing',
    {
      action_id: a.actionId,
      kind: a.kind,
      title: a.title,
      body: a.body,
      price_cents: a.priceCents,
      handover: a.handover,
      pay_cash: a.payCash,
      pay_etransfer: a.payEtransfer,
      photo_ids: a.photoIds,
    },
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
/** The giver sends the pickup address (only after reserving for this chat). */
export const sharePickupAddress = (c: SupabaseClient, id: string, pickupNote: string) =>
  rpc(c, 'market_share_pickup_address', { trade_id: id, pickup_note: pickupNote }, parseTrade);
export const reserveFor = (c: SupabaseClient, id: string) => rpc(c, 'market_reserve', { trade_id: id }, parseTrade);
/** The giver opens the listing again, or the receiver can't make it. */
export const releaseReservation = (c: SupabaseClient, id: string) => rpc(c, 'market_release', { trade_id: id }, parseTrade);
export const keepReserved = (c: SupabaseClient, id: string) => rpc(c, 'market_keep_reserved', { trade_id: id }, parseTrade);
export const markPickedUp = (c: SupabaseClient, id: string) => rpc(c, 'market_picked_up', { trade_id: id }, parseTrade);
/** Done: with this chat, or with someone outside the app (tradeId null). */
export const completeListing = (c: SupabaseClient, listingId: string, tradeId: string | null, soldCents: number | null = null) =>
  rpc(c, 'market_complete', { listing_id: listingId, trade_id: tradeId, sold_cents: soldCents }, (r) => {
    const o = obj(r, 'completed');
    return { listing: parseListing(o.listing), trade: o.trade ? parseTrade(o.trade) : null };
  });
export const reviewTrade = (c: SupabaseClient, id: string, good: boolean, note = '') => rpc(c, 'market_review', { trade_id: id, good, note }, parseTrade);
export const reportNoShow = (c: SupabaseClient, id: string, note = '') => rpc(c, 'market_report_no_show', { trade_id: id, note }, parseTrade);
export const reportListing = (c: SupabaseClient, id: string, reason: ListingReportReason, details: string) => rpc(c, 'market_report', { listing_id: id, reason, details }, () => true);
export const fetchVerification = (c: SupabaseClient) => rpc(c, 'verification_status', undefined, parseVerification);
export const checkLocation = (c: SupabaseClient, p: { lat: number; lng: number; accuracy: number }) =>
  rpc(c, 'verification_check', { lat: p.lat, lng: p.lng, accuracy: p.accuracy }, parseVerification);
