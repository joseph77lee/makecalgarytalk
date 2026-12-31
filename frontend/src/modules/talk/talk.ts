import type { SupabaseClient } from '@supabase/supabase-js';

export type Category = 'general' | 'question' | 'event' | 'safety';
export type ReportReason = 'spam' | 'personal_info' | 'hate' | 'other';
/** Posts with photos have one more reason (requirement v2.35 §12.1). */
export type PostReportReason = ReportReason | 'graphic';

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'spam', label: 'Spam or ads' },
  { value: 'personal_info', label: 'Personal information' },
  { value: 'hate', label: 'Hate or harassment' },
  { value: 'other', label: 'Something else' },
];

/** The reasons for one post: the urgent ones, which hide its photos at once, come first. */
export function postReportReasons(hasPhotos: boolean): { value: PostReportReason; label: string }[] {
  if (!hasPhotos) return REPORT_REASONS;
  const personal = REPORT_REASONS.filter((r) => r.value === 'personal_info');
  return [{ value: 'graphic', label: 'Nudity or violence' }, ...personal, ...REPORT_REASONS.filter((r) => r.value !== 'personal_info')];
}

export interface Post {
  id: string;
  category: Category | 'market';
  body: string;
  authorName: string | null;
  mine: boolean;
  communityCode: string;
  communityName: string | null;
  /** Calgary day `YYYY-MM-DD` (public data has days, never clock times). */
  day: string;
  daysAgo: number;
  helpfulCount: number;
  commentCount: number;
  iHelpful: boolean;
  popular: boolean;
  hidden: boolean;
  /** For an answer: the question it answers. */
  question: string | null;
  /** A public place named in an answer (a signpost on the map later). */
  placeName: string | null;
  /** "Calgary Today" by the Town Crier account (operator, requirement §20.1). */
  crier: boolean;
  /** Its public source (https only). */
  sourceUrl: string | null;
  /** Photo ids in order (requirement v2.35); empty for others while the photos are hidden. */
  photos: string[];
  photosHidden: boolean;
  /** I reported it as it is now. */
  iReported: boolean;
  /** Folded for me: I reported it and the operator has not restored it since (requirement v2.43 §12.1). */
  iFolded: boolean;
  /** Changed by its author after posting (requirement v2.36; no time is shown). */
  edited: boolean;
}

export interface Notice {
  id: string;
  body: string;
  day: string;
  daysAgo: number;
}

/** Which posts a board shows: one community (a hall) or all (Fort Calgary), optionally one category and search text. */
export interface BoardQuery {
  community: string | null;
  category: Category | null;
  search?: string;
}

export function boardKey(q: BoardQuery): string {
  const s = (q.search ?? '').trim().toLowerCase();
  return s ? `${q.community ?? 'all'}|${q.category ?? 'all'}|${s}` : `${q.community ?? 'all'}|${q.category ?? 'all'}`;
}

export interface Comment {
  id: string;
  body: string;
  authorName: string | null;
  mine: boolean;
  day: string;
  daysAgo: number;
  iReported: boolean;
}

/** Posts and comments of 20+ characters earn Materials (requirement.md §11). */
export const MIN_EARNING_CHARS = 20;
export const POST_MAX = 2000;
export const COMMENT_MAX = 1000;

type Obj = Record<string, unknown>;

function obj(raw: unknown, what: string): Obj {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${what}: not an object`);
  return raw as Obj;
}
function str(o: Obj, k: string, what: string): string {
  if (typeof o[k] !== 'string') throw new Error(`${what}: bad ${k}`);
  return o[k] as string;
}
function strOrNull(o: Obj, k: string, what: string): string | null {
  if (o[k] === null || o[k] === undefined) return null;
  return str(o, k, what);
}
function int(o: Obj, k: string, what: string): number {
  if (typeof o[k] !== 'number' || !Number.isInteger(o[k])) throw new Error(`${what}: bad ${k}`);
  return o[k] as number;
}
function bool(o: Obj, k: string, what: string): boolean {
  if (typeof o[k] !== 'boolean') throw new Error(`${what}: bad ${k}`);
  return o[k] as boolean;
}
function day(o: Obj, what: string): string {
  const d = str(o, 'day', what);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`${what}: bad day`);
  return d;
}

export function parsePost(raw: unknown): Post {
  const o = obj(raw, 'post');
  const category = str(o, 'category', 'post');
  if (!['general', 'question', 'event', 'safety', 'market'].includes(category)) throw new Error('post: bad category');
  return {
    id: str(o, 'id', 'post'),
    category: category as Post['category'],
    body: str(o, 'body', 'post'),
    authorName: strOrNull(o, 'author_name', 'post'),
    mine: bool(o, 'mine', 'post'),
    communityCode: str(o, 'community_code', 'post'),
    communityName: strOrNull(o, 'community_name', 'post'),
    day: day(o, 'post'),
    daysAgo: int(o, 'days_ago', 'post'),
    helpfulCount: int(o, 'helpful_count', 'post'),
    commentCount: int(o, 'comment_count', 'post'),
    iHelpful: bool(o, 'i_helpful', 'post'),
    popular: bool(o, 'popular', 'post'),
    question: strOrNull(o, 'question', 'post'),
    placeName: strOrNull(o, 'place_name', 'post'),
    hidden: bool(o, 'hidden', 'post'),
    crier: o.crier === true,
    sourceUrl: typeof o.source_url === 'string' && o.source_url.startsWith('https://') ? o.source_url : null,
    photos: Array.isArray(o.photos) ? o.photos.filter((x): x is string => typeof x === 'string') : [],
    photosHidden: o.photos_hidden === true,
    iReported: o.i_reported === true,
    iFolded: o.i_folded === true,
    edited: o.edited === true,
  };
}

export function parseComment(raw: unknown): Comment {
  const o = obj(raw, 'comment');
  return {
    id: str(o, 'id', 'comment'),
    body: str(o, 'body', 'comment'),
    authorName: strOrNull(o, 'author_name', 'comment'),
    mine: bool(o, 'mine', 'comment'),
    iReported: o.i_reported === true,
    day: day(o, 'comment'),
    daysAgo: int(o, 'days_ago', 'comment'),
  };
}

export function parseNotice(raw: unknown): Notice {
  const o = obj(raw, 'notice');
  return { id: str(o, 'id', 'notice'), body: str(o, 'body', 'notice'), day: day(o, 'notice'), daysAgo: int(o, 'days_ago', 'notice') };
}

export function parsePosts(raw: unknown): Post[] {
  if (!Array.isArray(raw)) throw new Error('feed: not a list');
  return raw.map(parsePost);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "Today", "Yesterday" or "Dec 3" (with the year when it is not this year). Works on the server's
 * Calgary day labels only; no time zone or device-date math.
 */
export function dayLabel(dayText: string, daysAgo: number, todayText?: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  const [y, m, d] = dayText.split('-');
  const label = `${MONTHS[Number(m) - 1] ?? m} ${Number(d)}`;
  return todayText && todayText.slice(0, 4) !== y ? `${label}, ${y}` : label;
}

export const CATEGORY_LABEL: Record<Post['category'], string> = {
  general: 'General',
  question: 'Question',
  event: 'Event',
  safety: 'Safety',
  market: 'Market',
};

export const CATEGORIES: Category[] = ['general', 'question', 'event', 'safety'];

/** Hint under the composer about Materials for this length. */
export function earningHint(text: string): string {
  const n = text.trim().length;
  return n >= MIN_EARNING_CHARS ? 'Long enough to earn Materials.' : `${MIN_EARNING_CHARS - n} more characters to earn Materials.`;
}

// --- API ---

export async function fetchBoard(client: SupabaseClient, q: BoardQuery, before: string | null, pageSize = 20): Promise<Post[]> {
  const search = q.search?.trim() || null;
  const { data, error } = await client.rpc('talk_board', { community: q.community, category: q.category, before, page_size: pageSize, search });
  if (error) throw new Error(error.message);
  return parsePosts(data);
}

export async function fetchPopular(client: SupabaseClient, community: string | null): Promise<Post[]> {
  const { data, error } = await client.rpc('talk_popular', { community, page_size: 3 });
  if (error) throw new Error(error.message);
  return parsePosts(data);
}

export async function fetchNotices(client: SupabaseClient): Promise<Notice[]> {
  const { data, error } = await client.rpc('talk_notices');
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('notices: not a list');
  return data.map(parseNotice);
}

export async function fetchPost(client: SupabaseClient, id: string): Promise<{ post: Post; comments: Comment[] }> {
  const { data, error } = await client.rpc('talk_post', { post_id: id });
  if (error) throw new Error(error.message);
  const o = obj(data, 'post detail');
  if (!Array.isArray(o.comments)) throw new Error('post detail: bad comments');
  return { post: parsePost(o.post), comments: o.comments.map(parseComment) };
}

export async function createPost(
  client: SupabaseClient,
  input: { actionId: string; category: Category; body: string; photoIds: string[] },
): Promise<{ post: Post; earned: number }> {
  const { data, error } = await client.rpc('talk_create_post', {
    action_id: input.actionId,
    category: input.category,
    body: input.body,
    photo_ids: input.photoIds,
  });
  if (error) throw new Error(error.message);
  const o = obj(data, 'create post');
  return { post: parsePost(o.post), earned: int(o, 'earned', 'create post') };
}

export async function addComment(client: SupabaseClient, actionId: string, postId: string, body: string): Promise<number> {
  const { data, error } = await client.rpc('talk_add_comment', { action_id: actionId, post_id: postId, body });
  if (error) throw new Error(error.message);
  return int(obj(data, 'comment'), 'earned', 'comment');
}

export async function setHelpful(
  client: SupabaseClient,
  postId: string,
  helpful: boolean,
): Promise<{ helpfulCount: number; iHelpful: boolean; earned: number }> {
  const { data, error } = await client.rpc('talk_set_helpful', { post_id: postId, helpful });
  if (error) throw new Error(error.message);
  const o = obj(data, 'helpful');
  return { helpfulCount: int(o, 'helpful_count', 'helpful'), iHelpful: bool(o, 'i_helpful', 'helpful'), earned: int(o, 'earned', 'helpful') };
}

export async function reportComment(client: SupabaseClient, commentId: string, reason: ReportReason, details: string): Promise<void> {
  const { error } = await client.rpc('talk_report_comment', { comment_id: commentId, reason, details });
  if (error) throw new Error(error.message);
}

export async function reportPost(client: SupabaseClient, postId: string, reason: PostReportReason, details: string): Promise<void> {
  const { error } = await client.rpc('talk_report', { post_id: postId, reason, details });
  if (error) throw new Error(error.message);
}

/** Changes my own post; `photoIds` null leaves its photos alone (answers). `earned` is negative when Materials went back. */
export async function editPost(
  client: SupabaseClient,
  input: { postId: string; category: Post['category']; body: string; photoIds: string[] | null },
): Promise<{ post: Post; earned: number }> {
  const { data, error } = await client.rpc('talk_edit_post', {
    post_id: input.postId,
    category: input.category,
    body: input.body,
    photo_ids: input.photoIds,
  });
  if (error) throw new Error(error.message);
  const o = obj(data, 'edit post');
  return { post: parsePost(o.post), earned: int(o, 'earned', 'edit post') };
}

/** Under "Save": why it waits, or what the change does. */
export function editHint(before: string, after: string): string {
  if (!after.trim()) return 'Write a few words.';
  if (before.trim().length >= MIN_EARNING_CHARS && after.trim().length < MIN_EARNING_CHARS)
    return `Under ${MIN_EARNING_CHARS} characters, the Materials it earned are taken back.`;
  return 'It will say “Edited”.';
}

/** My own post or answer, with its comments and photos (requirement v2.35 §7.2). */
export async function deletePost(client: SupabaseClient, postId: string): Promise<void> {
  const { error } = await client.rpc('talk_delete_post', { post_id: postId });
  if (error) throw new Error(error.message);
}

/** My own comment (requirement v2.40 §7.2). */
export async function deleteComment(client: SupabaseClient, commentId: string): Promise<void> {
  const { error } = await client.rpc('talk_delete_comment', { comment_id: commentId });
  if (error) throw new Error(error.message);
}

/** The latest posts of some authors (public keys) — the favourite neighbours strip. */
export async function fetchByAuthors(client: SupabaseClient, authorKeys: string[], pageSize = 3): Promise<Post[]> {
  if (authorKeys.length === 0) return [];
  const { data, error } = await client.rpc('talk_by_authors', { author_keys: authorKeys, page_size: pageSize });
  if (error) throw new Error(error.message);
  return parsePosts(data);
}

/**
 * Where a new post shows, after "Everyone in Calgary can read this." (requirement v2.44 §7.4).
 * `myHall`: my community's hall once it has one; `fromHall`: another community's hall the sheet was opened from.
 */
export function audienceText(community: string, myHall: string | null, fromHall: string | null): string {
  return [
    `It shows your community: ${community}.`,
    myHall && `It also shows in ${myHall}.`,
    fromHall && `It won't show in ${fromHall}.`,
  ]
    .filter(Boolean)
    .join(' ');
}
