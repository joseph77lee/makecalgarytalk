import type { SupabaseClient } from '@supabase/supabase-js';

export interface Community {
  code: string;
  name: string;
  sector: string;
}

export function parseCommunities(raw: unknown): Community[] {
  if (!Array.isArray(raw)) throw new Error('communities: not a list');
  return raw.map((r) => {
    const c = r as Record<string, unknown>;
    if (typeof c.code !== 'string' || typeof c.name !== 'string' || typeof c.sector !== 'string') {
      throw new Error('communities: bad row');
    }
    return { code: c.code, name: c.name, sector: c.sector };
  });
}

export async function fetchCommunities(client: SupabaseClient): Promise<Community[]> {
  const { data, error } = await client.rpc('communities_list');
  if (error) throw new Error(error.message);
  return parseCommunities(data);
}

/** Lower-case without accents or punctuation, for forgiving search ("st. andrews" = "St Andrews"). */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Communities matching a search: names starting with the query first, then names containing it. */
export function filterCommunities(list: Community[], query: string): Community[] {
  const q = searchKey(query);
  if (!q) return list;
  const starts: Community[] = [];
  const contains: Community[] = [];
  for (const c of list) {
    const key = searchKey(c.name);
    if (key.startsWith(q) || key.split(' ').some((w) => w.startsWith(q))) starts.push(c);
    else if (key.includes(q)) contains.push(c);
  }
  return [...starts, ...contains];
}
