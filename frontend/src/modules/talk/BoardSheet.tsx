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
  /** Shown in a dedicated secondary tab (e.g. "Votes & Polls" or "Village Build") so Talk leads immediately. */
  secondaryTab?: { label: string; content: ReactNode };
  /** Public keys of my favourite neighbours: their latest posts show in a strip. */
  favouriteKeys?: string[];
  /** A post was deleted or its photos hidden here: other places that show posts reload. */
  onPostsChanged?: () => void;
  onWrite: () => void;
  onClose: () => void;
}

const chip = (on: boolean, isSafety = false) =>
  `min-h-9 flex-none whitespace-nowrap rounded-full border px-3 text-[13.5px] font-semibold ${
    on
      ? isSafety
        ? 'border-transparent bg-amber-600 text-white'
        : 'border-transparent bg-ink text-on-ink'
      : isSafety
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
        : 'border-line bg-chip'
  }`;

/**
 * A building's board: a window onto the stream (requirement.md v2.8 §7.3).
 * Uses a single full-height sheet with in-sheet List ↔ Detail navigation (no nested popups),
 * server-side search, Safety category, and optional Talk / Votes tabs.
 */
export function BoardSheet({
  client,
  viewer,
  community,
  title,
  subtitle,
  myCommunity,
  highlightId,
  openPostId,
  members,
  secondaryTab,
  favouriteKeys,
  onPostsChanged,
  onWrite,
  onClose,
}: Props) {
  // On Fort Calgary the scope chip can narrow to my community; a hall is always one community.
  const [onlyMine, setOnlyMine] = useState(false);
  const [category, setCategory] = useState<Category | null>(null);
  const [openId, setOpenId] = useState<string | null>(openPostId ?? null);
  const [activeTab, setActiveTab] = useState<'talk' | 'secondary'>('talk');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [popular, setPopular] = useState<Post[]>([]);
  // Popular and favourites are loaded here, not in the store: reload them when a post changed.
  const [changes, setChanges] = useState(0);
  const [member, setMember] = useState<string | null>(null);

  // Debounce server search slightly while typing so we don't fire an RPC on every keystroke.
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === search) return;
    const t = window.setTimeout(() => setSearch(trimmed), trimmed ? 260 : 0);
    return () => window.clearTimeout(t);
  }, [searchDraft, search]);

  const hall = member ?? community;
  const scope = hall ?? (onlyMine && myCommunity ? myCommunity.code : null);
  const query: BoardQuery = useMemo(() => ({ community: scope, category, search: search || undefined }), [scope, category, search]);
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
  }, [client, scope, changes]);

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
  }, [client, favKey, changes]);

  const searching = search.length > 0;
  const showFavourites = !searching && category === null && community === null && scope === null && favPosts.length > 0;
  const popularIds = new Set(popular.map((p) => p.id));
  // A post shows once: in the favourites strip, else in Popular, else in Latest.
  const favIds = new Set(showFavourites ? favPosts.map((p) => p.id) : []);
  const showPopular = !searching && category === null && popular.some((p) => !favIds.has(p.id));

  // In-sheet navigation: render PostSheet directly instead of nesting a second dialog over the board.
  if (openId) {
    return (
      <PostSheet
        client={client}
        postId={openId}
        viewer={viewer}
        onBack={() => setOpenId(null)}
        onChanged={() => {
          setChanges((n) => n + 1);
          onPostsChanged?.();
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <BottomSheet
      title={title}
      size="tall"
      onClose={onClose}
      headerRight={
        activeTab === 'talk' && (
          <button
            type="button"
            aria-label={searchOpen ? 'Close search' : 'Search posts'}
            aria-pressed={searchOpen}
            title="Search posts"
            onClick={() => {
              if (searchOpen) {
                setSearchOpen(false);
                setSearchDraft('');
                setSearch('');
              } else {
                setSearchOpen(true);
              }
            }}
            className={`grid size-9 place-items-center rounded-full border ${
              searchOpen || searching ? 'border-accent bg-accent/15 text-accent' : 'border-line bg-chip text-ink'
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
          </button>
        )
      }
    >
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">{subtitle}</p>
          <button type="button" onClick={onWrite} className="min-h-9 flex-none rounded-full bg-accent px-3 text-[13.5px] font-semibold text-on-accent">
            Write here
          </button>
        </div>

        {secondaryTab && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-chip p-1" role="tablist" aria-label="Board sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'talk'}
              onClick={() => setActiveTab('talk')}
              className={`min-h-9 rounded-lg px-3 text-[13.5px] font-semibold transition-colors ${
                activeTab === 'talk' ? 'bg-panel text-ink shadow-sm' : 'text-muted'
              }`}
            >
              Talk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'secondary'}
              onClick={() => setActiveTab('secondary')}
              className={`min-h-9 rounded-lg px-3 text-[13.5px] font-semibold transition-colors ${
                activeTab === 'secondary' ? 'bg-panel text-ink shadow-sm' : 'text-muted'
              }`}
            >
              {secondaryTab.label}
            </button>
          </div>
        )}

        {activeTab === 'secondary' && secondaryTab ? (
          <div className="space-y-3">{secondaryTab.content}</div>
        ) : (
          <>
            {searchOpen && (
              <div className="relative">
                <input
                  id="board-search"
                  name="board-search"
                  type="search"
                  autoFocus
                  aria-label="Search posts"
                  placeholder="Search posts, places, or questions…"
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-line bg-chip py-2 pl-3 pr-9 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
                />
                {searchDraft && (
                  <button
                    type="button"
                    aria-label="Clear post search"
                    onClick={() => {
                      setSearchDraft('');
                      setSearch('');
                    }}
                    className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-panel hover:text-ink"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                )}
              </div>
            )}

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
                <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c, c === 'safety')}>
                  {c === 'safety' ? `⚠ ${CATEGORY_LABEL[c]}` : CATEGORY_LABEL[c]}
                </button>
              ))}
            </div>

            {searching && (
              <p className="text-xs text-muted">
                Searching for <b className="text-ink">“{search}”</b>
              </p>
            )}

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
              <p className="text-muted">
                {searching ? `No posts matching “${search}”.` : 'No posts here yet. Be the first to say hello.'}
              </p>
            )}
            {state.loading && <SkeletonLines rows={3} label="Loading posts…" />}
            {!state.loading && !state.done && state.posts.length > 0 && (
              <button type="button" onClick={() => void load(client, query)} className="min-h-11 w-full rounded-xl border border-line bg-chip text-[13.5px] font-semibold">
                Show more
              </button>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
