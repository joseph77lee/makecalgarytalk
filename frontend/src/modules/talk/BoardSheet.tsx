import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, SkeletonLines } from '../common';
import { EMPTY_BOARD, useBoards } from './boardStore';
import { PostCard } from './PostCard';
import { PostSheet } from './PostSheet';
import { boardKey, CATEGORIES, CATEGORY_LABEL, fetchByAuthors, fetchPopular, type BoardQuery, type Category, type Post } from './talk';
import type { Viewer } from './viewer';

export interface MyCommunity {
  code: string;
  name: string;
}

interface Props {
  client: SupabaseClient;
  viewer: Viewer;
  /** Null = Fort Calgary (every post); a code = that community's hall. */
  community: string | null;
  title: string;
  subtitle: string;
  myCommunity: MyCommunity | null;
  /** A post to outline (just written). */
  highlightId?: string | null;
  /** A post to open right away (a shared link). */
  openPostId?: string | null;
  /** Communities whose posts the board shows (one; chips appear only if there are several). */
  members?: MyCommunity[];
  /** Shown above the posts (the building vote and construction, quick polls). */
  header?: ReactNode;
  /** Public keys of my favourite neighbours: their latest posts show in a strip. */
  favouriteKeys?: string[];
  onWrite: () => void;
  onClose: () => void;
}

const chip = (on: boolean) =>
  `min-h-9 flex-none whitespace-nowrap rounded-full border px-3 text-[13.5px] font-semibold ${
    on ? 'border-transparent bg-ink text-white dark:text-black' : 'border-line bg-chip'
  }`;

/** A building's board: a window onto the stream (requirement.md v2.1 §7.3). */
export function BoardSheet({ client, viewer, community, title, subtitle, myCommunity, highlightId, openPostId, members, header, favouriteKeys, onWrite, onClose }: Props) {
  // On Fort Calgary the scope chip can narrow to my community; a hall is always one community.
  const [onlyMine, setOnlyMine] = useState(false);
  const [category, setCategory] = useState<Category | null>(null);
  const [openId, setOpenId] = useState<string | null>(openPostId ?? null);
  const [popular, setPopular] = useState<Post[]>([]);
  const [member, setMember] = useState<string | null>(null);
  const hall = member ?? community;
  const scope = hall ?? (onlyMine && myCommunity ? myCommunity.code : null);
  const query: BoardQuery = useMemo(() => ({ community: scope, category }), [scope, category]);
  const key = boardKey(query);
  const state = useBoards((s) => s.boards[key] ?? EMPTY_BOARD);
  const load = useBoards((s) => s.load);

  useEffect(() => {
    if (state.posts.length === 0 && !state.done && !state.loading && !state.error) void load(client, query);
  }, [client, query, state, load]);

  useEffect(() => {
    let alive = true;
    fetchPopular(client, scope)
      .then((p) => alive && setPopular(p))
      .catch(() => alive && setPopular([]));
    return () => {
      alive = false;
    };
  }, [client, scope]);

  const [favPosts, setFavPosts] = useState<Post[]>([]);
  const favKey = (favouriteKeys ?? []).join(',');
  useEffect(() => {
    let alive = true;
    fetchByAuthors(client, favKey ? favKey.split(',') : [])
      .then((p) => alive && setFavPosts(p))
      .catch(() => alive && setFavPosts([]));
    return () => {
      alive = false;
    };
  }, [client, favKey]);
  const showFavourites = category === null && community === null && scope === null && favPosts.length > 0;

  const popularIds = new Set(popular.map((p) => p.id));
  // A post shows once: in the favourites strip, else in Popular, else in Latest.
  const favIds = new Set(showFavourites ? favPosts.map((p) => p.id) : []);
  const showPopular = category === null && popular.some((p) => !favIds.has(p.id));

  return (
    <BottomSheet title={title} onClose={onClose}>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">{subtitle}</p>
          <button type="button" onClick={onWrite} className="min-h-9 flex-none rounded-full bg-accent px-3 text-[13.5px] font-semibold text-on-accent">
            Write here
          </button>
        </div>

        {header}

        {community === null && myCommunity && (
          <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Whose posts">
            <button type="button" aria-pressed={!onlyMine} onClick={() => setOnlyMine(false)} className={chip(!onlyMine)}>
              All Calgary
            </button>
            <button type="button" aria-pressed={onlyMine} onClick={() => setOnlyMine(true)} className={chip(onlyMine)}>
              {myCommunity.name}
            </button>
          </div>
        )}
        {members && members.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Community">
            {members.map((m) => (
              <button key={m.code} type="button" aria-pressed={hall === m.code} onClick={() => setMember(m.code)} className={chip(hall === m.code)}>
                {m.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Category">
          <button type="button" aria-pressed={category === null} onClick={() => setCategory(null)} className={chip(category === null)}>
            All
          </button>
          {CATEGORIES.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c)}>
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>

        {showFavourites && (
          <section aria-label="Favourite neighbours" className="space-y-2">
            <h3 className="text-[12.5px] font-semibold text-muted">★ Favourite neighbours</h3>
            {favPosts.map((p) => (
              <PostCard key={p.id} client={client} post={p} viewer={viewer} onOpen={setOpenId} />
            ))}
          </section>
        )}

        {showPopular && (
          <section aria-label="Popular" className="space-y-2">
            <h3 className="text-[12.5px] font-semibold text-muted">Popular this week</h3>
            {popular.filter((p) => !favIds.has(p.id)).map((p) => (
              <PostCard key={p.id} client={client} post={p} viewer={viewer} onOpen={setOpenId} />
            ))}
            <h3 className="pt-1 text-[12.5px] font-semibold text-muted">Latest</h3>
          </section>
        )}

        {state.posts
          .filter((p) => !(showPopular && popularIds.has(p.id)) && !(showFavourites && favIds.has(p.id)))
          .map((p) => (
            <PostCard key={p.id} client={client} post={p} viewer={viewer} onOpen={setOpenId} highlight={p.id === highlightId} />
          ))}
        {state.error && (
          <p className="text-sm text-accent" role="alert">
            Could not load posts: {state.error}{' '}
            <button type="button" className="font-semibold underline" onClick={() => void load(client, query, true)}>
              Try again
            </button>
          </p>
        )}
        {!state.loading && state.done && state.posts.length === 0 && (
          <p className="text-muted">No posts here yet. Be the first to say hello.</p>
        )}
        {state.loading && <SkeletonLines rows={3} label="Loading posts…" />}
        {!state.loading && !state.done && state.posts.length > 0 && (
          <button type="button" onClick={() => void load(client, query)} className="min-h-11 w-full rounded-xl border border-line bg-chip text-[13.5px] font-semibold">
            Show more
          </button>
        )}
      </div>
      {openId && <PostSheet client={client} postId={openId} viewer={viewer} onClose={() => setOpenId(null)} />}
    </BottomSheet>
  );
}
