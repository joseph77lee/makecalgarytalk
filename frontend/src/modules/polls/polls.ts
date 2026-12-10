import type { SupabaseClient } from '@supabase/supabase-js';

export interface PollOption {
  label: string;
  /** Null until I vote (results stay hidden so they do not sway answers). */
  votes: number | null;
}

/** A one-line poll on the Fort Calgary board (requirement.md v2.1 §12.2). No rewards. */
export interface Poll {
  id: string;
  question: string;
  authorName: string | null;
  communityName: string | null;
  mine: boolean;
  daysAgo: number;
  closed: boolean;
  myVote: number | null;
  total: number;
  options: PollOption[];
}

export const QUESTION_MAX = 120;
export const OPTION_MAX = 40;

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`poll: bad ${what}`);
};
const str = (o: Obj, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : fail(k));
const strOrNull = (o: Obj, k: string) => (o[k] === null || o[k] === undefined ? null : str(o, k));
const int = (o: Obj, k: string) => (typeof o[k] === 'number' && Number.isInteger(o[k]) ? (o[k] as number) : fail(k));

export function parsePoll(raw: unknown): Poll {
  if (typeof raw !== 'object' || raw === null) return fail('poll');
  const o = raw as Obj;
  if (!Array.isArray(o.options)) fail('options');
  return {
    id: str(o, 'id'),
    question: str(o, 'question'),
    authorName: strOrNull(o, 'author_name'),
    communityName: strOrNull(o, 'community_name'),
    mine: o.mine === true,
    daysAgo: int(o, 'days_ago'),
    closed: o.closed === true,
    myVote: o.my_vote === null || o.my_vote === undefined ? null : int(o, 'my_vote'),
    total: int(o, 'total'),
    options: (o.options as Obj[]).map((x) => ({ label: str(x, 'label'), votes: x.votes === null || x.votes === undefined ? null : int(x, 'votes') })),
  };
}

export const parsePolls = (raw: unknown): Poll[] => (Array.isArray(raw) ? raw.map(parsePoll) : fail('list'));

/** The answers a draft will send: trimmed, blanks dropped. */
export function cleanOptions(options: string[]): string[] {
  return options.map((o) => o.trim()).filter((o) => o.length > 0);
}

/** Why a draft cannot be sent yet, or null. */
export function draftProblem(question: string, options: string[]): string | null {
  const q = question.trim();
  const opts = cleanOptions(options);
  if (q.length < 5) return 'Ask a question (5+ characters).';
  if (q.length > QUESTION_MAX) return `Keep the question under ${QUESTION_MAX} characters.`;
  if (opts.length < 2) return 'Give at least two answers.';
  if (opts.some((o) => o.length > OPTION_MAX)) return `Answers are up to ${OPTION_MAX} characters.`;
  if (new Set(opts.map((o) => o.toLowerCase())).size < opts.length) return 'Answers must differ.';
  return null;
}

export async function fetchPolls(client: SupabaseClient): Promise<Poll[]> {
  const { data, error } = await client.rpc('polls_list', { page_size: 3 });
  if (error) throw new Error(error.message);
  return parsePolls(data);
}

export async function createPoll(client: SupabaseClient, actionId: string, question: string, options: string[]): Promise<Poll> {
  const { data, error } = await client.rpc('polls_create', { action_id: actionId, question, options: cleanOptions(options) });
  if (error) throw new Error(error.message);
  return parsePoll(data);
}

export async function votePoll(client: SupabaseClient, pollId: string, option: number): Promise<Poll> {
  const { data, error } = await client.rpc('polls_vote', { poll_id: pollId, option });
  if (error) throw new Error(error.message);
  return parsePoll(data);
}

export async function removePoll(client: SupabaseClient, pollId: string): Promise<void> {
  const { error } = await client.rpc('polls_remove', { poll_id: pollId });
  if (error) throw new Error(error.message);
}
