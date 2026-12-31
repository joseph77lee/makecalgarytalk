/**
 * The operator's admin screen (requirement.md v2.6 §20): parsers and calls for the ops_* RPCs, the
 * question import format, and the once-a-day visit counter. Every rule is enforced on the server
 * (operators only); these only shape the screen.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type QueueKind = 'post' | 'listing' | 'comment' | 'entry' | 'note';
export const QUEUE_LABEL: Record<QueueKind, string> = { post: 'Post', listing: 'Listing', comment: 'Comment', entry: 'Guestbook entry', note: 'Market 👍 note' };

export interface QueueItem {
  kind: QueueKind;
  id: string;
  body: string;
  authorName: string | null;
  communityName: string | null;
  day: string;
  hidden: boolean;
  reports: number;
  /** Urgent reports by residents who do not count toward hiding (requirement v2.38 §12.1). */
  otherReports: number;
  reasons: string[];
  /** What the reporters added in their own words; never who they are. */
  details: { reason: string; text: string }[];
  /** Posts changed since a report: the text the reporter saw. */
  reportedText: string | null;
  /** Listings and posts: the photo ids. */
  photos: string[];
  /** Posts and listings: only the photos are hidden, after an urgent report (requirement v2.35 §12.1). */
  photosHidden: boolean;
}

export type MarketMode = 'auto' | 'on' | 'off';
export interface MarketSwitch {
  mode: MarketMode;
  open: boolean;
  railwayReached: boolean;
}

export interface UpcomingDay {
  day: string;
  code: string;
  prompt: string;
  scheduled: boolean;
}
export interface BankQuestion {
  code: string;
  prompt: string;
  season: string;
}

export interface CatalogueItem {
  key: string;
  name: string;
  kind: string;
  goal: number;
  active: boolean;
  built: number;
}

export interface MetricsDay {
  day: string;
  visits: number;
  signups: number;
  seen: number;
  posts: number;
  answers: number;
  comments: number;
  marketPosts: number;
  /** Trades both sides confirmed (second answer that day). */
  trades: number;
  /** Trades closed that day (first answer or 48 hours). */
  /** Trades reviewed that day (requirement v2.17 §20.3). */
  tradesReviewed: number;
  writers: number;
}
/** A resident the operator may want to look at (requirement v2.13 §13.3). */
export interface MarketFlag {
  key: string;
  name: string | null;
  reason: 'small_group' | 'not_me' | 'no_shows';
  count: number;
}
export interface Metrics {
  today: string;
  residents: number;
  firstTalk: { signups: number; answered: number };
  return7: { cohort: number; returned: number };
  independentVillages: number;
  marketFlags: MarketFlag[];
  days: MetricsDay[];
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`ops: bad ${what}`);
};
const obj = (r: unknown, what: string): Obj => (typeof r === 'object' && r !== null && !Array.isArray(r) ? (r as Obj) : fail(what));
const arr = (r: unknown, what: string): unknown[] => (Array.isArray(r) ? r : fail(what));
const str = (x: Obj, k: string) => (typeof x[k] === 'string' ? (x[k] as string) : fail(k));
const strOrNull = (x: Obj, k: string) => (x[k] === null || x[k] === undefined ? null : str(x, k));
const num = (x: Obj, k: string) => (typeof x[k] === 'number' ? (x[k] as number) : fail(k));

export function parseQueue(raw: unknown): QueueItem[] {
  const o = obj(raw, 'queue');
  // Comments and guestbook entries came with requirement v2.7; older servers send none.
  const items = [...arr(o.posts, 'posts'), ...arr(o.listings, 'listings'), ...arr(o.comments ?? [], 'comments'), ...arr(o.entries ?? [], 'entries'), ...arr(o.notes ?? [], 'notes')];
  return items.map((r) => {
    const q = obj(r, 'item');
    return {
      kind: (['post', 'listing', 'comment', 'entry', 'note'] as QueueKind[]).includes(q.kind as QueueKind) ? (q.kind as QueueKind) : fail('kind'),
      id: str(q, 'id'),
      body: str(q, 'body'),
      authorName: strOrNull(q, 'author_name'),
      communityName: strOrNull(q, 'community_name'),
      day: str(q, 'day'),
      hidden: q.hidden === true,
      reports: num(q, 'reports'),
      otherReports: typeof q.other_reports === 'number' ? q.other_reports : 0,
      reasons: arr(q.reasons, 'reasons').filter((x): x is string => typeof x === 'string'),
      details: arr(q.details ?? [], 'details').map((d) => ({ reason: str(obj(d, 'detail'), 'reason'), text: str(obj(d, 'detail'), 'text') })),
      reportedText: strOrNull(q, 'reported_text'),
      photosHidden: q.photos_hidden === true,
      photos: arr(q.photos ?? [], 'photos').filter((x): x is string => typeof x === 'string'),
    };
  });
}

export function parseSwitch(raw: unknown): MarketSwitch {
  const o = obj(raw, 'switch');
  const mode = o.mode === 'on' || o.mode === 'off' ? o.mode : o.mode === 'auto' ? 'auto' : fail('mode');
  return { mode, open: o.open === true, railwayReached: o.railway_reached === true };
}

export function parseQuestions(raw: unknown): { upcoming: UpcomingDay[]; bank: BankQuestion[] } {
  const o = obj(raw, 'questions');
  return {
    upcoming: arr(o.upcoming, 'upcoming').map((r) => {
      const d = obj(r, 'day');
      return { day: str(d, 'day'), code: str(d, 'code'), prompt: str(d, 'prompt'), scheduled: d.scheduled === true };
    }),
    bank: arr(o.bank, 'bank').map((r) => {
      const b = obj(r, 'question');
      return { code: str(b, 'code'), prompt: str(b, 'prompt'), season: str(b, 'season') };
    }),
  };
}

export function parseCatalogue(raw: unknown): CatalogueItem[] {
  return arr(raw, 'catalogue').map((r) => {
    const c = obj(r, 'building');
    return { key: str(c, 'key'), name: str(c, 'name'), kind: str(c, 'kind'), goal: num(c, 'goal'), active: c.active === true, built: num(c, 'built') };
  });
}

export function parseMetrics(raw: unknown): Metrics {
  const o = obj(raw, 'metrics');
  const ft = obj(o.first_talk, 'first_talk');
  const r7 = obj(o.return_7, 'return_7');
  return {
    today: str(o, 'today'),
    residents: num(o, 'residents'),
    firstTalk: { signups: num(ft, 'signups'), answered: num(ft, 'answered') },
    return7: { cohort: num(r7, 'cohort'), returned: num(r7, 'returned') },
    independentVillages: num(o, 'independent_villages'),
    marketFlags: arr(o.market_flags ?? [], 'market_flags').map((r) => {
      const f = obj(r, 'market flag');
      return { key: str(f, 'key'), name: strOrNull(f, 'name'), reason: f.reason === 'not_me' ? 'not_me' : f.reason === 'no_shows' ? 'no_shows' : 'small_group', count: num(f, 'count') };
    }),
    days: arr(o.days, 'days').map((r) => {
      const d = obj(r, 'metrics day');
      return {
        day: str(d, 'day'),
        visits: num(d, 'visits'),
        signups: num(d, 'signups'),
        seen: num(d, 'seen'),
        posts: num(d, 'posts'),
        answers: num(d, 'answers'),
        comments: num(d, 'comments'),
        marketPosts: num(d, 'market_posts'),
        trades: num(d, 'trades'),
        tradesReviewed: typeof d.trades_reviewed === 'number' ? d.trades_reviewed : 0,
        writers: num(d, 'writers'),
      };
    }),
  };
}

/** "62%" or "—" when there is no one to count yet. */
export function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';
}

const SEASONS = ['winter', 'spring', 'summer', 'autumn', 'any'];

/**
 * Reviewed drafts, one per line: `prompt`, or `YYYY-MM-DD | prompt`, or `YYYY-MM-DD | season | prompt`
 * (the day is optional; season defaults to any). Returns the rows for ops_import_questions, or the
 * first line that cannot be read.
 */
export function parseImport(text: string): { rows: { prompt: string; season: string; day?: string }[] } | { error: string } {
  const rows: { prompt: string; season: string; day?: string }[] = [];
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const parts = line.split('|').map((p) => p.trim());
    let day: string | undefined;
    let season = 'any';
    if (/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) day = parts.shift();
    if (parts.length > 1 && SEASONS.includes(parts[0].toLowerCase())) season = (parts.shift() as string).toLowerCase();
    const prompt = parts.join(' | ').trim();
    if (prompt.length < 5 || prompt.length > 200) return { error: `Line ${i + 1}: a question is 5 to 200 characters.` };
    rows.push(day ? { prompt, season, day } : { prompt, season });
  }
  if (rows.length === 0) return { error: 'Paste at least one question.' };
  if (rows.length > 100) return { error: 'Import at most 100 questions at a time.' };
  return { rows };
}

async function rpc<T>(c: SupabaseClient, fn: string, args: Record<string, unknown> | undefined, parse: (raw: unknown) => T): Promise<T> {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(error.message);
  return parse(data);
}

export const fetchIsOperator = (c: SupabaseClient) => rpc(c, 'ops_me', undefined, (r) => obj(r, 'me').operator === true);
export const fetchQueue = (c: SupabaseClient) => rpc(c, 'ops_queue', undefined, parseQueue);
export const moderate = (c: SupabaseClient, kind: QueueItem['kind'], id: string, action: 'restore' | 'remove' | 'remove_photos', note = '') =>
  rpc(c, 'ops_moderate', { kind, item_id: id, action, note }, parseQueue);
export const sanction = (c: SupabaseClient, a: { kind: QueueItem['kind']; id: string; sanction: 'warn' | 'suspend' | 'ban'; reason: string; days: number | null }) =>
  rpc(c, 'ops_sanction', { kind: a.kind, item_id: a.id, sanction: a.sanction, reason: a.reason, days: a.days }, (r) => strOrNull(obj(r, 'sanction'), 'author_name'));
export interface SanctionInForce {
  id: string;
  kind: 'suspend' | 'ban';
  reason: string;
  untilDay: string | null;
  day: string;
  authorName: string | null;
}
export function parseSanctions(raw: unknown): SanctionInForce[] {
  return arr(raw, 'sanctions').map((r) => {
    const s = obj(r, 'sanction');
    return { id: str(s, 'id'), kind: s.kind === 'ban' ? 'ban' : 'suspend', reason: str(s, 'reason'), untilDay: strOrNull(s, 'until_day'), day: str(s, 'day'), authorName: strOrNull(s, 'author_name') };
  });
}
export const fetchSanctions = (c: SupabaseClient) => rpc(c, 'ops_sanctions', undefined, parseSanctions);
export const liftSanction = (c: SupabaseClient, id: string) => rpc(c, 'ops_lift', { sanction_id: id }, parseSanctions);
export interface ServerCost {
  monthlyCostCents: number;
  percent: number;
  thisMonthCents: number;
}
export function parseServerCost(raw: unknown): ServerCost {
  const o = obj(raw, 'server cost');
  return { monthlyCostCents: num(o, 'monthly_cost_cents'), percent: num(obj(o.covered, 'covered'), 'percent'), thisMonthCents: num(o, 'this_month_cents') };
}
export const fetchServerCost = (c: SupabaseClient, cents?: number) => rpc(c, 'ops_server_cost', cents ? { cents } : {}, parseServerCost);
export const fetchSwitch = (c: SupabaseClient, mode?: MarketMode) => rpc(c, 'ops_market', mode ? { mode } : {}, parseSwitch);
export const fetchQuestions = (c: SupabaseClient) => rpc(c, 'ops_questions', { days: 14 }, parseQuestions);
export const importQuestions = (c: SupabaseClient, rows: { prompt: string; season: string; day?: string }[]) =>
  rpc(c, 'ops_import_questions', { rows }, (r) => ({ added: num(obj(r, 'import'), 'added'), scheduled: num(obj(r, 'import'), 'scheduled'), ...parseQuestions(r) }));
export const scheduleQuestion = (c: SupabaseClient, day: string, code: string | null) => rpc(c, 'ops_schedule_question', { day, code }, parseQuestions);
export const postToday = (c: SupabaseClient, body: string, sourceUrl: string) => rpc(c, 'ops_post_today', { body, source_url: sourceUrl }, () => true);
export const postNotice = (c: SupabaseClient, body: string) => rpc(c, 'ops_post_notice', { body }, () => true);
export const removeNotice = (c: SupabaseClient, id: string) => rpc(c, 'ops_remove_notice', { notice_id: id }, () => true);
export const fetchCatalogue = (c: SupabaseClient) => rpc(c, 'ops_catalogue', undefined, parseCatalogue);
export const updateCatalogue = (c: SupabaseClient, b: Pick<CatalogueItem, 'key' | 'name' | 'goal' | 'active'>) =>
  rpc(c, 'ops_catalogue_update', { key: b.key, name: b.name, goal: b.goal, active: b.active }, parseCatalogue);
export const fetchMetrics = (c: SupabaseClient) => rpc(c, 'ops_metrics', { days: 14 }, parseMetrics);

const VISIT_KEY = 'mct.visit-day';

/**
 * Counts one visit per browser and Calgary day (own day-level analytics, requirement §20.3). The
 * Calgary day comes from the server; storage may be unavailable, then the visit is simply counted.
 */
export function trackVisit(c: SupabaseClient, calgaryDay: string): void {
  try {
    if (localStorage.getItem(VISIT_KEY) === calgaryDay) return;
    localStorage.setItem(VISIT_KEY, calgaryDay);
  } catch {
    // Private mode: count it anyway.
  }
  // The query builder only sends when awaited or then-ed; a bare `void c.rpc(...)` never runs.
  c.rpc('ops_track', { kind: 'visit' }).then(
    () => {},
    () => {},
  );
}
