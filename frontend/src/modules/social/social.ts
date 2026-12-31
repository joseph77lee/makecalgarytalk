import type { SupabaseClient } from '@supabase/supabase-js';

export interface Entry {
  id: string;
  body: string;
  authorName: string | null;
  mine: boolean;
  iReported: boolean;
  canDelete: boolean;
  day: string;
  daysAgo: number;
}

export interface YardItem {
  item: string;
  slot: number;
  from: string | null;
}

export interface HouseSocial {
  guestbook: Entry[];
  visitorsToday: number;
  wreath: boolean;
  favourite: boolean;
  canGift: boolean;
  blockedMe: boolean;
  yard: YardItem[];
}

export interface Item {
  id: string;
  item: string;
  name: string;
  slot: number | null;
  from: string | null;
}

export interface Mine {
  houseId: string | null;
  badges: { badge: string; name: string }[];
  items: Item[];
  visitorsToday: number;
}

export interface Summary {
  show: boolean;
  daysAway: number;
  newPosts: number;
  /** Neighbours' comments on my posts since my last visit. */
  comments: number;
  helpfulReceived: number;
  visitors: number;
  guestbook: number;
  newNeighbours: number;
}

export interface BlockedNeighbour {
  key: string;
  name: string | null;
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`social: bad ${what}`);
};
const o = (r: unknown, what: string) => (typeof r === 'object' && r !== null ? (r as Obj) : fail(what));
const str = (x: Obj, k: string) => (typeof x[k] === 'string' ? (x[k] as string) : fail(k));
const strOrNull = (x: Obj, k: string) => (x[k] === null || x[k] === undefined ? null : str(x, k));
const int = (x: Obj, k: string) => (typeof x[k] === 'number' && Number.isInteger(x[k]) ? (x[k] as number) : fail(k));
const bool = (x: Obj, k: string) => (typeof x[k] === 'boolean' ? (x[k] as boolean) : fail(k));
const list = (x: Obj, k: string) => (Array.isArray(x[k]) ? (x[k] as unknown[]) : fail(k));

export function parseEntry(raw: unknown): Entry {
  const x = o(raw, 'entry');
  return {
    id: str(x, 'id'),
    body: str(x, 'body'),
    authorName: strOrNull(x, 'author_name'),
    mine: bool(x, 'mine'),
    iReported: x.i_reported === true,
    canDelete: bool(x, 'can_delete'),
    day: str(x, 'day'),
    daysAgo: int(x, 'days_ago'),
  };
}

export function parseHouseSocial(raw: unknown): HouseSocial {
  const x = o(raw, 'house');
  return {
    guestbook: list(x, 'guestbook').map(parseEntry),
    visitorsToday: int(x, 'visitors_today'),
    wreath: bool(x, 'wreath'),
    favourite: bool(x, 'favourite'),
    canGift: bool(x, 'can_gift'),
    blockedMe: bool(x, 'blocked_me'),
    yard: list(x, 'yard').map((y) => {
      const v = o(y, 'yard item');
      return { item: str(v, 'item'), slot: int(v, 'slot'), from: strOrNull(v, 'from') };
    }),
  };
}

export function parseMine(raw: unknown): Mine {
  const x = o(raw, 'mine');
  return {
    houseId: strOrNull(x, 'house_id'),
    badges: list(x, 'badges').map((b) => {
      const v = o(b, 'badge');
      return { badge: str(v, 'badge'), name: str(v, 'name') };
    }),
    items: list(x, 'items').map((i) => {
      const v = o(i, 'item');
      return { id: str(v, 'id'), item: str(v, 'item'), name: str(v, 'name'), slot: v.slot === null ? null : int(v, 'slot'), from: strOrNull(v, 'from') };
    }),
    visitorsToday: int(x, 'visitors_today'),
  };
}

export function parseSummary(raw: unknown): Summary {
  const x = o(raw, 'summary');
  if (!bool(x, 'show')) return { show: false, daysAway: 0, newPosts: 0, comments: 0, helpfulReceived: 0, visitors: 0, guestbook: 0, newNeighbours: 0 };
  return {
    show: true,
    daysAway: int(x, 'days_away'),
    newPosts: int(x, 'new_posts'),
    comments: int(x, 'comments'),
    helpfulReceived: int(x, 'helpful_received'),
    visitors: int(x, 'visitors'),
    guestbook: int(x, 'guestbook'),
    newNeighbours: int(x, 'new_neighbours'),
  };
}

export function parseBlockedList(raw: unknown): BlockedNeighbour[] {
  if (!Array.isArray(raw)) fail('blocked list');
  return (raw as unknown[]).map((r) => {
    const x = o(r, 'blocked neighbour');
    return { key: str(x, 'key'), name: strOrNull(x, 'name') };
  });
}

/** Lines for the return summary card; empty items are left out (only real changes, §14). */
export function summaryLines(s: Summary): string[] {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const lines: string[] = [];
  // About me first: an answer to my post is the best reason to have come back.
  if (s.comments > 0) lines.push(`${plural(s.comments, 'new comment')} on your posts`);
  if (s.newPosts > 0) lines.push(`${plural(s.newPosts, 'new post')} on the Fort Calgary board`);
  if (s.helpfulReceived > 0) lines.push(`${plural(s.helpfulReceived, 'Helpful')} on your posts`);
  if (s.guestbook > 0) lines.push(`${plural(s.guestbook, 'new note')} in your guestbook`);
  if (s.visitors > 0) lines.push(`${plural(s.visitors, 'neighbour')} visited your house`);
  if (s.newNeighbours > 0) lines.push(`${plural(s.newNeighbours, 'new neighbour')} moved into your community`);
  return lines;
}

// --- API ---
async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>, parse: (r: unknown) => T): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return parse(data);
}
const none = () => undefined;

export const fetchHouseSocial = (c: SupabaseClient, houseId: string) => rpc(c, 'social_house', { house_id: houseId }, parseHouseSocial);
export const recordVisit = (c: SupabaseClient, houseId: string) => rpc(c, 'social_visit', { house_id: houseId }, none);
export const writeEntry = (c: SupabaseClient, actionId: string, houseId: string, body: string) =>
  rpc(c, 'social_guestbook_write', { action_id: actionId, house_id: houseId, body }, (r) => int(o(r, 'write'), 'earned'));
export const deleteEntry = (c: SupabaseClient, id: string) => rpc(c, 'social_guestbook_delete', { entry_id: id }, none);
export const blockAuthor = (c: SupabaseClient, id: string) => rpc(c, 'social_block_author', { entry_id: id }, none);
export const fetchBlockedList = (c: SupabaseClient) => rpc(c, 'social_blocked_list', {}, parseBlockedList);
export const unblockNeighbour = (c: SupabaseClient, key: string) => rpc(c, 'social_unblock', { public_key: key }, (r) => r === true);
export const reportEntry = (c: SupabaseClient, id: string, reason: string, details: string) => rpc(c, 'social_report_entry', { entry_id: id, reason, details }, none);
export const setFavourite = (c: SupabaseClient, houseId: string, on: boolean) => rpc(c, 'social_set_favourite', { house_id: houseId, favourite: on }, none);
export const fetchMine = (c: SupabaseClient) => rpc(c, 'social_mine', {}, parseMine);
export const placeItem = (c: SupabaseClient, itemId: string, slot: number | null) => rpc(c, 'social_place_item', { item_id: itemId, slot }, none);
export const giftItem = (c: SupabaseClient, itemId: string, houseId: string) => rpc(c, 'social_gift', { item_id: itemId, house_id: houseId }, none);
export const fetchSummary = (c: SupabaseClient) => rpc(c, 'social_return_summary', {}, parseSummary);
export const fetchFavourites = (c: SupabaseClient) =>
  rpc(c, 'social_my_favourites', {}, (r) => (Array.isArray(r) ? r.filter((k): k is string => typeof k === 'string') : fail('favourites')));
