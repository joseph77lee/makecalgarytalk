import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchFeed, type Feed, type Post } from './talk';

export const PAGE_SIZE = 20;

export interface FeedState {
  posts: Post[];
  loading: boolean;
  done: boolean;
  error: string | null;
}

const EMPTY: FeedState = { posts: [], loading: false, done: false, error: null };

/** Appends a page, dropping posts already shown (a new post can shift pages). */
export function mergePage(posts: Post[], page: Post[]): Post[] {
  const seen = new Set(posts.map((p) => p.id));
  return [...posts, ...page.filter((p) => !seen.has(p.id))];
}

export function patchPosts(posts: Post[], id: string, patch: Partial<Post>): Post[] {
  return posts.map((p) => (p.id === id ? { ...p, ...patch } : p));
}

interface FeedsStore {
  feeds: Record<Feed, FeedState>;
  load: (client: SupabaseClient, feed: Feed, reset?: boolean) => Promise<void>;
  /** Updates a post wherever it is shown (Helpful, comment count). */
  patch: (id: string, patch: Partial<Post>) => void;
  /** Drops every feed so they reload (after posting or changing community). */
  invalidate: () => void;
}

export const useFeeds = create<FeedsStore>((set, get) => ({
  feeds: { fort_commons: EMPTY, square: EMPTY, mine: EMPTY, neighbours: EMPTY },
  load: async (client, feed, reset = false) => {
    const current = get().feeds[feed];
    if (current.loading || (!reset && current.done)) return;
    const before = reset ? null : (current.posts.at(-1)?.id ?? null);
    set((s) => ({ feeds: { ...s.feeds, [feed]: { ...(reset ? EMPTY : current), loading: true, error: null } } }));
    try {
      const page = await fetchFeed(client, feed, before, PAGE_SIZE);
      set((s) => {
        const base = reset ? [] : s.feeds[feed].posts;
        return { feeds: { ...s.feeds, [feed]: { posts: mergePage(base, page), loading: false, done: page.length < PAGE_SIZE, error: null } } };
      });
    } catch (e) {
      set((s) => ({ feeds: { ...s.feeds, [feed]: { ...s.feeds[feed], loading: false, error: e instanceof Error ? e.message : String(e) } } }));
    }
  },
  patch: (id, patch) =>
    set((s) => ({
      feeds: Object.fromEntries(
        Object.entries(s.feeds).map(([k, f]) => [k, { ...f, posts: patchPosts(f.posts, id, patch) }]),
      ) as Record<Feed, FeedState>,
    })),
  invalidate: () => set({ feeds: { fort_commons: EMPTY, square: EMPTY, mine: EMPTY, neighbours: EMPTY } }),
}));
