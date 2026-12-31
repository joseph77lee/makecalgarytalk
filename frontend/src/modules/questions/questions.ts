import type { SupabaseClient } from '@supabase/supabase-js';

export interface Today {
  code: string;
  prompt: string;
  /** The welcome question (until answered once), shown before the daily question. */
  welcome: boolean;
  answered: boolean;
  answerCount: number;
  lanterns: number;
  /** 'community' once my community reaches the alley stage: its own question (requirement.md v2.1 §7.6). */
  scope: 'calgary' | 'community';
  communityName: string | null;
}

export interface Pick {
  id: string;
  body: string;
  authorName: string | null;
  communityName: string | null;
  placeName: string | null;
  helpfulCount: number;
  mine: boolean;
  iReported: boolean;
}

/** Answers of 20+ characters earn Materials, like posts. */
export const ANSWER_MAX = 500;
export const PLACE_MAX = 60;

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`question: bad ${what}`);
};
const str = (o: Obj, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : fail(k));
const strOrNull = (o: Obj, k: string) => (o[k] === null || o[k] === undefined ? null : str(o, k));
const int = (o: Obj, k: string) => (typeof o[k] === 'number' && Number.isInteger(o[k]) ? (o[k] as number) : fail(k));
const bool = (o: Obj, k: string) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : fail(k));

export function parseToday(raw: unknown): Today {
  if (typeof raw !== 'object' || raw === null) return fail('object');
  const o = raw as Obj;
  return {
    code: str(o, 'code'),
    prompt: str(o, 'prompt'),
    welcome: bool(o, 'welcome'),
    answered: bool(o, 'answered'),
    answerCount: int(o, 'answer_count'),
    lanterns: int(o, 'lanterns'),
    scope: o.scope === 'community' ? 'community' : 'calgary',
    communityName: strOrNull(o, 'community_name'),
  };
}

/** The crier card's caption line. */
export function crierCaption(t: { welcome: boolean; scope: Today['scope']; communityName: string | null }): string {
  if (t.welcome) return 'The town crier welcomes you';
  if (t.scope === 'community' && t.communityName) return `The town crier asks ${t.communityName}`;
  return 'The town crier asks';
}

export function parsePicks(raw: unknown): Pick[] {
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as Obj).answers)) return fail('picks');
  return ((raw as Obj).answers as unknown[]).map((a) => {
    const o = a as Obj;
    return {
      id: str(o, 'id'),
      body: str(o, 'body'),
      authorName: strOrNull(o, 'author_name'),
      communityName: strOrNull(o, 'community_name'),
      placeName: strOrNull(o, 'place_name'),
      helpfulCount: int(o, 'helpful_count'),
      mine: bool(o, 'mine'),
      iReported: o.i_reported === true,
    };
  });
}

/** "12 neighbours answered today", "Be the first to answer today". */
export function answeredLine(n: number): string {
  if (n <= 0) return 'Be the first to answer today.';
  return `${n} neighbour${n === 1 ? '' : 's'} answered today.`;
}

export async function fetchToday(client: SupabaseClient): Promise<Today> {
  const { data, error } = await client.rpc('questions_today');
  if (error) throw new Error(error.message);
  return parseToday(data);
}

export async function sendAnswer(
  client: SupabaseClient,
  input: { actionId: string; code: string; body: string; place: string },
): Promise<{ earned: number; lanterns: number }> {
  const { data, error } = await client.rpc('questions_answer', {
    action_id: input.actionId,
    question_code: input.code,
    body: input.body,
    place: input.place.trim() || null,
  });
  if (error) throw new Error(error.message);
  const o = data as Obj;
  return { earned: int(o, 'earned'), lanterns: int(o, 'lanterns') };
}

export async function fetchPicks(client: SupabaseClient, code: string): Promise<Pick[]> {
  const { data, error } = await client.rpc('questions_picks', { question_code: code, community: null });
  if (error) throw new Error(error.message);
  return parsePicks(data);
}
