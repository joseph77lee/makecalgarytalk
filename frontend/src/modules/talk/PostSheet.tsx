import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, showToast, SkeletonLines, useServerTime } from '../common';
import { rewardText, useMyMaterials } from '../materials';
import { useBoards } from './boardStore';
import { PostCard } from './PostCard';
import { viewerBlockedText, type Viewer } from './viewer';
import { addComment, COMMENT_MAX, dayLabel, earningHint, fetchPost, REPORT_REASONS, reportComment, reportPost, type Comment, type Post, type ReportReason } from './talk';
import { ReportLink } from './ReportLink';

interface Props {
  client: SupabaseClient;
  postId: string;
  viewer: Viewer;
  onClose: () => void;
}

export function PostSheet({ client, postId, viewer, onClose }: Props) {
  const patch = useBoards((s) => s.patch);
  const refreshMaterials = useMyMaterials((s) => s.refresh);
  const today = useServerTime((s) => s.value?.calgaryDay);
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [reporting, setReporting] = useState(false);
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

  const report = async (reason: ReportReason) => {
    const blocked = viewerBlockedText(viewer);
    if (blocked) return showToast(blocked);
    try {
      await reportPost(client, postId, reason);
      setReporting(false);
      showToast('Thanks. We will review it.');
    } catch (err) {
      showToast(errorMessage(err), 'error');
    }
  };

  return (
    <BottomSheet title="Post" onClose={onClose}>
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
          <form onSubmit={send} className="space-y-1.5">
            <textarea
              className="min-h-20 w-full resize-y rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
              placeholder={viewer === 'ready' ? 'Add a comment' : (viewerBlockedText(viewer) ?? '')}
              aria-label="Comment"
              maxLength={COMMENT_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted">{text.trim() ? earningHint(text) : ''}</span>
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="min-h-10 rounded-xl bg-accent px-4 font-semibold text-on-accent disabled:opacity-60"
              >
                {sending ? 'Sending…' : 'Comment'}
              </button>
            </div>
          </form>
          {!shown.mine && (
            <div className="border-t border-line pt-2">
              {!reporting ? (
                <button type="button" onClick={() => setReporting(true)} className="text-sm text-muted underline-offset-2 hover:underline">
                  Report this post
                </button>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold">What is wrong with it?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {REPORT_REASONS.map((r) => (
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
