import type { SupabaseClient } from '@supabase/supabase-js';

export type Stage = 'flag' | 'alley' | 'village' | 'growing' | 'town';
export const STAGES: Stage[] = ['flag', 'alley', 'village', 'growing', 'town'];

export const STAGE_NAME: Record<Stage, string> = {
  flag: 'Flag',
  alley: 'Alley',
  village: 'Independent village',
  growing: 'Growing village',
  town: 'Town',
};

/** A community's stage and counts (requirement.md v2.1 §10.1), from communities_stages. */
export interface CommunityStage {
  code: string;
  name: string;
  stage: Stage;
  residents: number;
  active: number;
  /** Active residents still needed for independence (null once independent). */
  toIndependence: number | null;
  nextStage: Stage | null;
  toNext: number | null;
}

type Obj = Record<string, unknown>;
const fail = (what: string): never => {
  throw new Error(`communities: bad ${what}`);
};
const isStage = (v: unknown): v is Stage => typeof v === 'string' && (STAGES as string[]).includes(v);
const numOrNull = (v: unknown, what: string): number | null => (v === null || v === undefined ? null : typeof v === 'number' ? v : fail(what));

export function parseStages(raw: unknown): CommunityStage[] {
  if (!Array.isArray(raw)) return fail('stages');
  return raw.map((r) => {
    const o = r as Obj;
    if (typeof o.code !== 'string' || typeof o.name !== 'string' || !isStage(o.stage)) fail('stage');
    if (typeof o.residents !== 'number' || typeof o.active !== 'number') fail('stage counts');
    return {
      code: o.code as string,
      name: o.name as string,
      stage: o.stage as Stage,
      residents: o.residents as number,
      active: o.active as number,
      toIndependence: numOrNull(o.to_independence, 'to_independence'),
      nextStage: o.next_stage === null || o.next_stage === undefined ? null : isStage(o.next_stage) ? o.next_stage : fail('next_stage'),
      toNext: numOrNull(o.to_next, 'to_next'),
    };
  });
}

export async function fetchStages(client: SupabaseClient): Promise<CommunityStage[]> {
  const { data, error } = await client.rpc('communities_stages');
  if (error) throw new Error(error.message);
  return parseStages(data);
}

/** "Mahogany independence: 7 to go" (requirement.md v2.1 §10.3), or the next step after that. */
export function progressLine(s: CommunityStage): string {
  if (s.toIndependence !== null) return `${s.name} independence: ${s.toIndependence} to go`;
  if (s.nextStage && s.toNext !== null) return `${STAGE_NAME[s.stage]} · ${s.toNext} to a ${STAGE_NAME[s.nextStage].toLowerCase()}`;
  return STAGE_NAME[s.stage];
}
