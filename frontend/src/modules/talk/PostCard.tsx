import { useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast, useServerTime, photosHiddenText, ReportedFold } from '../common';
import { rewardText, useMyMaterials } from '../materials';
import { PhotoCover, PhotoStrip } from '../photos';
import { useBoards } from './boardStore';
import { CATEGORY_LABEL, dayLabel, setHelpful, type Post } from './talk';
import { viewerBlockedText, type Viewer } from './viewer';

interface Props {
  client: SupabaseClient;
  post: Post;
  viewer: Viewer;
  onOpen?: (id: string) => void;
  /** Show the whole text (in the post sheet) instead of a few lines. */
  full?: boolean;
  /** Just posted: briefly outlined so the writer finds it. */
  highlight?: boolean;
  /** Buttons at the end of the Helpful row (Edit and Delete, or Report). */
  actions?: ReactNode;
}

/** The site name of a source link ("newsroom.calgary.ca"). */
function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'link';
  }
}

/** A post in a list or, with `full`, opened. In lists, one I reported is folded. */
export function PostCard(props: Props) {
  return (
    <ReportedFold reported={!props.full && props.post.iReported && !props.post.mine} className="panel px-3 py-2">
      <Card {...props} />
    </ReportedFold>
  );
}

function Card({ client, post, viewer, onOpen, full, highlight, actions }: Props) {
  const patch = useBoards((s) => s.patch);
  const refreshMaterials = useMyMaterials((s) => s.refresh);
  const today = useServerTime((s) => s.value?.calgaryDay);
  const [busy, setBusy] = useState(false);

  const toggleHelpful = async () => {
    const blocked = viewerBlockedText(viewer);
    if (blocked) return showToast(blocked);
    setBusy(true);
    const want = !post.iHelpful;
    // Optimistic; the server's answer replaces it.
    patch(post.id, { iHelpful: want, helpfulCount: post.helpfulCount + (want ? 1 : -1) });
    try {
      const r = await setHelpful(client, post.id, want);
      patch(post.id, { iHelpful: r.iHelpful, helpfulCount: r.helpfulCount });
      const reward = rewardText(r.earned);
      if (reward) showToast(reward, 'reward');
      if (r.earned !== 0) void refreshMaterials(client);
    } catch (e) {
      patch(post.id, { iHelpful: post.iHelpful, helpfulCount: post.helpfulCount });
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`panel px-3 py-2.5 ${highlight ? 'outline-2 outline-accent' : ''}`}>
      <header className="mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] text-muted">
        {post.crier ? (
          <span className="rounded-full bg-accent px-2 py-0.5 font-semibold text-on-accent">Calgary Today</span>
        ) : post.category === 'safety' ? (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
            ⚠ {CATEGORY_LABEL[post.category]}
          </span>
        ) : (
          <span className="rounded-full bg-chip px-2 py-0.5 font-semibold text-ink">{CATEGORY_LABEL[post.category]}</span>
        )}
        {post.popular && <span className="rounded-full bg-gold px-2 py-0.5 font-semibold text-black">Popular</span>}
        <span>
          <b className="text-ink">{post.mine ? 'You' : (post.authorName ?? 'A neighbour')}</b>
          {post.communityName && ` · ${post.communityName}`} · {dayLabel(post.day, post.daysAgo, today)}
          {post.edited && ' · Edited'}
        </span>
      </header>
      {post.question && <p className="mb-0.5 text-[12.5px] italic text-muted">Answer to “{post.question}”</p>}
      {post.hidden && (
        <p className="mb-1 rounded-lg bg-chip px-2 py-1 text-xs text-accent">Your post was reported. Only you see it until we have checked it.</p>
      )}
      {/* The open post: photos first, then the words, as on a market listing. */}
      {full && post.photos.length > 0 && (
        <div className="mt-1.5 mb-2">
          <PhotoStrip client={client} photos={post.photos} title="Post" />
        </div>
      )}
      {onOpen ? (
        <button type="button" onClick={() => onOpen(post.id)} className="flex w-full items-start gap-2.5 text-left">
          <p className={`min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] ${full ? '' : 'line-clamp-6'}`}>{post.body}</p>
          <PhotoCover client={client} photos={post.photos} count />
        </button>
      ) : (
        <p className={`whitespace-pre-wrap break-words ${full ? '' : 'line-clamp-6'}`}>{post.body}</p>
      )}
      {post.photosHidden && (
        <p className="mt-1.5 rounded-lg bg-chip px-2 py-1 text-xs text-muted">
          {photosHiddenText(post.mine)}
        </p>
      )}
      {post.placeName && <p className="mt-1 text-xs font-semibold text-accent">Place: {post.placeName}</p>}
      {post.sourceUrl && (
        <p className="mt-1 text-xs">
          Source:{' '}
          <a href={post.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-accent underline">
            {sourceHost(post.sourceUrl)}
          </a>
        </p>
      )}
      <footer className="mt-2 flex items-center gap-2">
        {!post.mine ? (
          <button
            type="button"
            disabled={busy}
            aria-pressed={post.iHelpful}
            onClick={toggleHelpful}
            className={`min-h-9 rounded-full border px-3 text-[13.5px] font-semibold disabled:opacity-70 ${
              post.iHelpful ? 'border-transparent bg-ink text-on-ink' : 'border-line bg-chip'
            }`}
          >
            Helpful · {post.helpfulCount}
          </button>
        ) : (
          <span className="px-1 text-[13.5px] text-muted">Helpful · {post.helpfulCount}</span>
        )}
        {onOpen && (
          <button
            type="button"
            onClick={() => onOpen(post.id)}
            className="min-h-9 rounded-full border border-line bg-chip px-3 text-[13.5px] font-semibold"
          >
            Comments · {post.commentCount}
          </button>
        )}
        {actions && <span className="ml-auto flex gap-1.5">{actions}</span>}
      </footer>
    </article>
  );
}
