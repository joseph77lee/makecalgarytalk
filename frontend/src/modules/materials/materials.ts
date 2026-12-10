import type { SupabaseClient } from '@supabase/supabase-js';

export interface MyMaterials {
  total: number;
  /** Materials earned today per reason (`post`, `comment`, `helpful_given`, …). */
  today: Record<string, number>;
}

export function parseMyMaterials(raw: unknown): MyMaterials {
  if (typeof raw !== 'object' || raw === null) throw new Error('materials: not an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.total !== 'number' || !Number.isInteger(r.total)) throw new Error('materials: bad total');
  if (typeof r.today !== 'object' || r.today === null) throw new Error('materials: bad today');
  const today: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.today as Record<string, unknown>)) {
    if (typeof v !== 'number') throw new Error('materials: bad today value');
    today[k] = v;
  }
  return { total: r.total, today };
}

export async function fetchMyMaterials(client: SupabaseClient): Promise<MyMaterials> {
  const { data, error } = await client.rpc('materials_me');
  if (error) throw new Error(error.message);
  return parseMyMaterials(data);
}

/** House level 3 needs 30 Materials (requirement.md §9); Calgary Square opens there. */
export const SQUARE_MATERIALS = 30;

export function sumToday(today: Record<string, number>): number {
  return Object.values(today).reduce((a, b) => a + b, 0);
}

/** Toast text for Materials earned by one action, or null when nothing was earned. */
export function rewardText(earned: number): string | null {
  if (earned > 0) return `+${earned} Material${earned === 1 ? '' : 's'}`;
  return null;
}
