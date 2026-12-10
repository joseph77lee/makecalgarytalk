import type { SupabaseClient } from '@supabase/supabase-js';
import { formatCountdown } from '../common';

export interface VoteOption {
  key: string;
  name: string;
  votes: number;
}

export interface Vote {
  id: string;
  kind: 'building' | 'persona';
  closesAt: Date;
  closed: boolean;
  winner: string | null;
  total: number;
  myVote: string | null;
  options: VoteOption[];
}

export interface Project {
  id: string;
  key: string;
  name: string;
  assetKey: string;
  goal: number;
  earned: number;
  startedDay: string;
  completedDay: string | null;
  topContributor: string | null;
}

/** A polity's weekly vote, construction and finished buildings (requirement.md v2.1 §10.3, §12.2). */
export interface BuildState {
  polity: string;
  name: string | null;
  mine: boolean;
  vote: Vote | null;
  lastVote: Vote | null;
  project: Project | null;
  built: Project[];
}

/** A building on the map (built or under construction) and its lot. */
export interface MapBuilding extends Project {
  polity: string;
  done: boolean;
  lot: number;
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`construction: bad ${what}`);
};
const str = (o: Obj, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : fail(k));
const strOrNull = (o: Obj, k: string) => (o[k] === null || o[k] === undefined ? null : str(o, k));
const int = (o: Obj, k: string) => (typeof o[k] === 'number' && Number.isInteger(o[k]) ? (o[k] as number) : fail(k));

export function parseVote(raw: unknown): Vote | null {
  if (raw === null || raw === undefined) return null;
  const o = raw as Obj;
  if (!Array.isArray(o.options)) fail('vote options');
  const closesAt = new Date(str(o, 'closes_at'));
  if (Number.isNaN(closesAt.getTime())) fail('closes_at');
  return {
    id: str(o, 'id'),
    kind: o.kind === 'persona' ? 'persona' : 'building',
    closesAt,
    closed: o.closed === true,
    winner: strOrNull(o, 'winner'),
    total: int(o, 'total'),
    myVote: strOrNull(o, 'my_vote'),
    options: (o.options as Obj[]).map((x) => ({ key: str(x, 'key'), name: str(x, 'name'), votes: int(x, 'votes') })),
  };
}

export function parseProject(raw: unknown): Project {
  const o = raw as Obj;
  return {
    id: str(o, 'id'),
    key: str(o, 'key'),
    name: str(o, 'name'),
    assetKey: str(o, 'asset_key'),
    goal: int(o, 'goal'),
    earned: int(o, 'earned'),
    startedDay: str(o, 'started_day'),
    completedDay: strOrNull(o, 'completed_day'),
    topContributor: strOrNull(o, 'top_contributor'),
  };
}

export function parseState(raw: unknown): BuildState {
  if (typeof raw !== 'object' || raw === null) return fail('state');
  const o = raw as Obj;
  if (!Array.isArray(o.built)) fail('built');
  return {
    polity: str(o, 'polity'),
    name: strOrNull(o, 'name'),
    mine: o.mine === true,
    vote: parseVote(o.vote),
    lastVote: parseVote(o.last_vote),
    project: o.project ? parseProject(o.project) : null,
    built: (o.built as unknown[]).map(parseProject),
  };
}

export function parseMapBuildings(raw: unknown): MapBuilding[] {
  if (!Array.isArray(raw)) return fail('map');
  return raw.map((r) => {
    const o = r as Obj;
    return { ...parseProject(o), polity: str(o, 'polity'), done: o.done === true, lot: int(o, 'lot') };
  });
}

/** "2 days left", "5h 10m left", "closing" — measured between server-aligned instants. */
export function timeLeft(closesAt: Date, now: Date): string {
  const ms = closesAt.getTime() - now.getTime();
  if (ms <= 0) return 'closing';
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'} left`;
  return `${formatCountdown(ms)} left`;
}

/** Share of the goal, 0–100. */
export const percent = (p: Pick<Project, 'earned' | 'goal'>) => Math.min(100, Math.round((p.earned / Math.max(1, p.goal)) * 100));

export async function fetchState(client: SupabaseClient, polity: string | null): Promise<BuildState> {
  const { data, error } = await client.rpc('construction_state', { polity });
  if (error) throw new Error(error.message);
  return parseState(data);
}

export async function castVote(client: SupabaseClient, voteId: string, option: string): Promise<Vote> {
  const { data, error } = await client.rpc('construction_vote', { vote_id: voteId, option });
  if (error) throw new Error(error.message);
  return parseVote(data) ?? fail('vote');
}

export async function fetchMapBuildings(client: SupabaseClient): Promise<MapBuilding[]> {
  const { data, error } = await client.rpc('construction_map');
  if (error) throw new Error(error.message);
  return parseMapBuildings(data);
}
