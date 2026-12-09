import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useFeeds } from './feedStore';
import { PostCard } from './PostCard';
import type { Viewer } from './viewer';
import { PostSheet } from './PostSheet';
import { FEED_LABEL, type Feed } from './talk';

const FEEDS: Feed[] = ['fort_commons', 'square', 'mine', 'neighbours'];

const EMPTY_TEXT: Record<Feed, string> = {
  fort_commons: 'No posts in the settlement yet. Be the first to say hello.',
  square: 'Nothing in Calgary Square yet. Community posts with many Helpful show up here.',
  mine: 'No posts from your community yet.',
  neighbours: 'No posts from neighbouring communities yet.',
};

interface Props {
  client: SupabaseClient;
  viewer: Viewer;
  /** The feed to open on (requirement.md §7.3: Fort Commons while the community is in the settlement). */
  initialFeed?: Feed;
}

/** The feed tabs: Fort Commons, Calgary Square, My community, Neighbours. */
export function FeedScreen({ client, viewer, initialFeed = 'fort_commons' }: Props) {
  const [feed, setFeed] = useState<Feed>(initialFeed);
  const [openId, setOpenId] = useState<string | null>(null);
  const state = useFeeds((s) => s.feeds[feed]);
  const load = useFeeds((s) => s.load);
  const needsAccount = (feed === 'mine' || feed === 'neighbours') && viewer !== 'ready';

  useEffect(() => {
    if (!needsAccount && state.posts.length === 0 && !state.done && !state.loading && !state.error) void load(client, feed);
  }, [client, feed, needsAccount, state, load]);

  return (
    <div className="flex flex-col gap-2">
      <div className="panel flex gap-1.5 overflow-x-auto px-2 py-2 [scrollbar-width:none]" role="tablist" aria-label="Feeds">
        {FEEDS.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={f === feed}
            onClick={() => setFeed(f)}
            className={`min-h-9 flex-none whitespace-nowrap rounded-full border px-3 text-[13.5px] font-semibold ${
              f === feed ? 'border-transparent bg-ink text-white dark:text-black' : 'border-line bg-chip'
            }`}
          >
            {FEED_LABEL[f]}
          </button>
        ))}
      </div>

      {needsAccount ? (
        <p className="panel px-3 py-2.5 text-muted">
          {viewer === 'signedOut' ? 'Sign in on Home to see your community.' : 'Choose your community on Home to see it here.'}
        </p>
      ) : (
        <>
          {state.posts.map((p) => (
            <PostCard key={p.id} client={client} post={p} viewer={viewer} onOpen={setOpenId} />
          ))}
          {state.error && (
            <p className="panel px-3 py-2.5 text-sm text-accent" role="alert">
              Could not load posts: {state.error}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void load(client, feed, true)}>
                Try again
              </button>
            </p>
          )}
          {!state.loading && state.done && state.posts.length === 0 && <p className="panel px-3 py-2.5 text-muted">{EMPTY_TEXT[feed]}</p>}
          {state.loading && <p className="px-1 text-sm text-muted">Loading…</p>}
          {!state.loading && !state.done && state.posts.length > 0 && (
            <button
              type="button"
              onClick={() => void load(client, feed)}
              className="panel min-h-11 px-3 text-[13.5px] font-semibold"
            >
              Show more
            </button>
          )}
        </>
      )}

      {openId && <PostSheet client={client} postId={openId} viewer={viewer} onClose={() => setOpenId(null)} />}
    </div>
  );
}
