import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast, SkeletonLines, useServerTime } from '../common';
import { rewardText, useMyMaterials } from '../materials';
import { useBoards } from './boardStore';
import { PostCard } from './PostCard';
import { viewerBlockedText, type Viewer } from './viewer';
import { addComment, COMMENT_MAX, dayLabel, earningHint, deletePost, fetchPost, postReportReasons, reportComment, reportPost, type Comment, type Post, type PostReportReason } from './talk';
import { ReportLink } from './ReportLink';

/** What opens at the end of the sheet scrolls into view; on a small phone it would sit under the composer. */
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

interface DetailProps {
  client: SupabaseClient;
  postId: string;
  viewer: Viewer;
  /** Back to the board list (when rendered inside BoardSheet without a nested modal). */
  onBack?: () => void;
  /** The post was deleted, or its photos may now be hidden: lists that show it reload. */
  onChanged?: () => void;
  /** Close the entire sheet. */
  onClose: () => void;
}

/**
 * Full-height single-sheet post detail + sticky bottom comment composer (requirement.md v2.8).
 * Replaces the old nested modal-over-modal so reading and commenting feel comfortable on a phone.
 */
export function PostSheet({ client, postId, viewer, onBack, onChanged, onClose }: DetailProps) {
  const patch = useBoards((s) => s.patch);
  const refreshMaterials = useMyMaterials((s) => s.refresh);
  const today = useServerTime((s) => s.value?.calgaryDay);
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [deleting, setDeleting] = useState<'ask' | 'busy' | null>(null);
  const invalidate = useBoards((s) => s.invalidate);
  // One action ID per comment draft, so a retry after a network error is not posted twice.
  const actionId = useRef(newActionId());

  const apply = useCallback(
    (d: { post: Post; comments: Comment[] }) => {
      setPost(d.post);
      setComments(d.comments);
      patch(postId, { helpfulCount: d.post.helpfulCount, commentCount: d.post.commentCount, iHelpful: d.post.iHelpful });
    },
    [postId, patch],
  );
  const reload = useCallback(() => fetchPost(client, postId).then(apply), [client, postId, apply]);

  useEffect(() => {
    let alive = true;
    fetchPost(client, postId)
      .then((d) => alive && apply(d))
      .catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [client, postId, apply]);

  // Keep the card in step with Helpful pressed inside the sheet.
  const live = useBoards((s) => Object.values(s.boards).flatMap((b) => b.posts).find((p) => p.id === postId));
  const shown = post && live ? { ...post, helpfulCount: live.helpfulCount, iHelpful: live.iHelpful } : post;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const blocked = viewerBlockedText(viewer);
    if (blocked) return showToast(blocked);
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      const earned = await addComment(client, actionId.current, postId, body);
      actionId.current = newActionId();
      setText('');
      const reward = rewardText(earned);
      if (reward) showToast(reward, 'reward');
      if (earned) void refreshMaterials(client);
      await reload();
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  const report = async (reason: PostReportReason) => {
    const blocked = viewerBlockedText(viewer);
    if (blocked) return showToast(blocked);
    try {
      await reportPost(client, postId, reason);
      setReporting(false);
      showToast('Thanks. We will review it.');
      // An urgent report may have hidden the photos: show what others see now.
      const d = await fetchPost(client, postId).catch(() => null);
      if (d) {
        apply(d);
        patch(postId, { photos: d.post.photos, photosHidden: d.post.photosHidden });
        onChanged?.();
      }
    } catch (err) {
      showToast(errorMessage(err), 'error');
    }
  };

  const remove = async () => {
    setDeleting('busy');
    try {
      await deletePost(client, postId);
      invalidate();
      onChanged?.();
      void refreshMaterials(client);
      showToast('Your post is deleted.');
      (onBack ?? onClose)();
    } catch (err) {
      setDeleting('ask');
      showToast(errorMessage(err), 'error');
    }
  };

  const composer = shown ? (
    <form onSubmit={send} className="space-y-1">
      <div className="flex items-end gap-2">
        <textarea
          rows={1}
          className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
          placeholder={viewer === 'ready' ? 'Add a comment…' : (viewerBlockedText(viewer) ?? '')}
          aria-label="Comment"
          maxLength={COMMENT_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="min-h-10 shrink-0 rounded-xl bg-accent px-4 font-semibold text-on-accent disabled:opacity-60"
        >
          {sending ? 'Sending…' : 'Comment'}
        </button>
      </div>
      {text.trim() && <p className="text-[11.5px] text-muted">{earningHint(text)}</p>}
    </form>
  ) : undefined;

  return (
    <BottomSheet
      title="Post"
      size="tall"
      onClose={onClose}
      headerLeft={
        onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to board"
            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-line bg-chip px-2.5 text-[13px] font-semibold hover:border-accent/40"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            Back
          </button>
        )
      }
      footer={composer}
    >
      {error && (
        <p className="text-accent" role="alert">
          {error}
        </p>
      )}
      {!shown && !error && <SkeletonLines rows={2} label="Loading post…" />}
      {shown && (
        <div className="space-y-3">
          <PostCard client={client} post={shown} viewer={viewer} full />
          <section aria-label="Comments" className="space-y-2">
            <h3 className="text-sm font-semibold text-muted">
              {comments.length} comment{comments.length === 1 ? '' : 's'}
            </h3>
            {comments.length === 0 && <p className="text-sm text-muted">No comments yet. Start the conversation below.</p>}
            {comments.map((c) => (
              <div key={c.id} className="rounded-xl bg-chip px-3 py-2">
                <p className="text-[12.5px] text-muted">
                  <b className="text-ink">{c.mine ? 'You' : (c.authorName ?? 'A neighbour')}</b> · {dayLabel(c.day, c.daysAgo, today)}
                </p>
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
                {!c.mine && viewerBlockedText(viewer) === null && (
                  <ReportLink
                    onReport={(reason) =>
                      reportComment(client, c.id, reason)
                        .then(() => showToast('Thanks. We will review it.'))
                        .catch((err) => showToast(errorMessage(err), 'error'))
                    }
                  />
                )}
              </div>
            ))}
          </section>
          {shown.mine && (
            <div className="border-t border-line pt-2">
              {!deleting ? (
                <button type="button" onClick={() => setDeleting('ask')} className="min-h-9 text-sm text-muted underline-offset-2 hover:underline">
                  Delete post
                </button>
              ) : (
                <div ref={reveal} className="space-y-2 rounded-xl border border-line bg-chip p-3 text-[13px]" role="group" aria-label="Delete this post?">
                  <p className="font-semibold">Delete this post?</p>
                  <p>It goes away for everyone, with its comments{shown.photos.length > 0 && ' and photos'}. Materials it earned are taken back. This cannot be undone.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" autoFocus disabled={deleting === 'busy'} onClick={() => setDeleting(null)} className="min-h-9 rounded-full bg-panel px-3 font-semibold">
                      Keep it
                    </button>
                    <button type="button" disabled={deleting === 'busy'} onClick={() => void remove()} className="min-h-9 rounded-full bg-accent px-3 font-semibold text-on-accent disabled:opacity-60">
                      {deleting === 'busy' ? 'Deleting…' : 'Delete post'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          {!shown.mine && (
            <div className="border-t border-line pt-2">
              {!reporting ? (
                <button type="button" onClick={() => setReporting(true)} className="text-sm text-muted underline-offset-2 hover:underline">
                  Report this post
                </button>
              ) : (
                <div ref={reveal} className="space-y-1.5">
                  <p className="text-sm font-semibold">What is wrong with it?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {postReportReasons(shown.photos.length > 0).map((r) => (
                      <button
                        key={r.value}
                        type="button"
                        onClick={() => report(r.value)}
                        className="min-h-9 rounded-full border border-line bg-chip px-3 text-[13.5px]"
                      >
                        {r.label}
                      </button>
                    ))}
                    <button type="button" onClick={() => setReporting(false)} className="min-h-9 px-2 text-[13.5px] text-muted">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
