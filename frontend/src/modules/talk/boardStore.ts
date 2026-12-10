import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { boardKey, fetchBoard, type BoardQuery, type Post } from './talk';

export const PAGE_SIZE = 20;

export interface BoardState {
  posts: Post[];
  loading: boolean;
  done: boolean;
  error: string | null;
}

export const EMPTY_BOARD: BoardState = { posts: [], loading: false, done: false, error: null };

/** Appends a page, dropping posts already shown (a new post can shift pages). */
export function mergePage(posts: Post[], page: Post[]): Post[] {
  const seen = new Set(posts.map((p) => p.id));
  return [...posts, ...page.filter((p) => !seen.has(p.id))];
}

export function patchPosts(posts: Post[], id: string, patch: Partial<Post>): Post[] {
  return posts.map((p) => (p.id === id ? { ...p, ...patch } : p));
}

interface BoardsStore {
  boards: Record<string, BoardState>;
  load: (client: SupabaseClient, q: BoardQuery, reset?: boolean) => Promise<void>;
  /** Updates a post wherever it is shown (Helpful, comment count). */
  patch: (id: string, patch: Partial<Post>) => void;
  /** Drops every loaded board so they reload (after posting or changing community). */
  invalidate: () => void;
}

/** Loaded pages of each board window (Fort Calgary, a hall, each category). */
export const useBoards = create<BoardsStore>((set, get) => ({
  boards: {},
  load: async (client, q, reset = false) => {
    const key = boardKey(q);
    const current = get().boards[key] ?? EMPTY_BOARD;
    if (current.loading || (!reset && current.done)) return;
    const before = reset ? null : (current.posts.at(-1)?.id ?? null);
    set((s) => ({ boards: { ...s.boards, [key]: { ...(reset ? EMPTY_BOARD : current), loading: true, error: null } } }));
    try {
      const page = await fetchBoard(client, q, before, PAGE_SIZE);
      set((s) => {
        const base = reset ? [] : (s.boards[key]?.posts ?? []);
        return { boards: { ...s.boards, [key]: { posts: mergePage(base, page), loading: false, done: page.length < PAGE_SIZE, error: null } } };
      });
    } catch (e) {
      set((s) => ({
        boards: { ...s.boards, [key]: { ...(s.boards[key] ?? EMPTY_BOARD), loading: false, error: e instanceof Error ? e.message : String(e) } },
      }));
    }
  },
  patch: (id, patch) =>
    set((s) => ({
      boards: Object.fromEntries(Object.entries(s.boards).map(([k, b]) => [k, { ...b, posts: patchPosts(b.posts, id, patch) }])),
    })),
  invalidate: () => set({ boards: {} }),
}));
