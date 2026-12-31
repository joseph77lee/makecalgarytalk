import { useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, reveal, showToast } from '../common';
import { rewardText, useMyMaterials } from '../materials';
import { PhotoPicker, photoHint, usePhotoPicker } from '../photos';
import { useBoards } from './boardStore';
import { CATEGORIES, CATEGORY_LABEL, createPost, earningHint, editHint, editPost, POST_MAX, type Category, type Post } from './talk';

interface Props {
  client: SupabaseClient;
  /** My community's hall, once it exists (M6); null until then. */
  hallName: string | null;
  /** My own post to change instead of a new one (requirement v2.36 §7.2); an answer keeps its question and has no photos. */
  edit?: Post;
  onPosted: (postId: string) => void;
  onClose: () => void;
}

const PLACEHOLDER: Record<Category, string> = {
  general: 'What is new in the neighbourhood?',
  question: 'Ask your neighbours…',
  event: 'What, where and when?',
  safety: 'Road hazards, wildlife, outages, or neighbourhood safety alerts…',
};

const chip = (on: boolean, isSafety = false) =>
  `min-h-9 rounded-full border px-3 text-[13.5px] font-semibold ${
    on
      ? isSafety
        ? 'border-transparent bg-amber-600 text-white'
        : 'border-transparent bg-ink text-on-ink'
      : isSafety
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
        : 'border-line bg-chip'
  }`;

/** The write sheet (requirement.md v2.1 §7.4): no place to choose; it says who reads the post. */
export function WriteSheet({ client, hallName, edit, onPosted, onClose }: Props) {
  const invalidate = useBoards((s) => s.invalidate);
  const refresh = useMyMaterials((s) => s.refresh);
  const [category, setCategory] = useState<Category>(edit && edit.category !== 'market' ? edit.category : 'general');
  const [body, setBody] = useState(edit?.body ?? '');
  const [sending, setSending] = useState(false);
  // One action ID per draft: a retry after a network error never posts twice.
  const actionId = useRef(newActionId());

  const picker = usePhotoPicker(client, 'post', edit?.photos);
  const answer = !!edit?.question;
  const photoIds = picker.photos.flatMap((p) => p.id ?? []);
  const waiting = photoHint(picker.photos.map((p) => p.state));

  const changed = !edit || body.trim() !== edit.body || category !== edit.category || photoIds.join() !== edit.photos.join();

  // Closing by accident (a tap beside the sheet, Escape) must not lose what was written (requirement v2.40 §7.4).
  const [leaving, setLeaving] = useState(false);
  const unsaved = edit ? changed || picker.photos.some((p) => !p.id) : body.trim() !== '' || picker.photos.length > 0;
  const close = () => (unsaved && !sending ? setLeaving(true) : onClose());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim() || waiting || !changed) return;
    setSending(true);
    try {
      if (edit) {
        const r = await editPost(client, { postId: edit.id, category: answer ? edit.category : category, body, photoIds: answer ? null : photoIds });
        if (r.earned !== 0) void refresh(client);
        showToast('Saved');
        onPosted(edit.id);
        return;
      }
      const r = await createPost(client, { actionId: actionId.current, category, body, photoIds });
      actionId.current = newActionId();
      invalidate();
      void refresh(client);
      showToast(rewardText(r.earned) ?? 'Posted', r.earned > 0 ? 'reward' : 'info');
      onPosted(r.post.id);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <BottomSheet title={edit ? 'Edit post' : 'Write'} onClose={close}>
      <form onSubmit={submit} className="space-y-3">
        {!edit && (
          <p className="rounded-xl bg-chip px-3 py-2 text-sm" data-testid="audience">
            <b>Everyone in Calgary can read this</b> on the Fort Calgary board.
            {hallName && <> It also shows in {hallName}.</>}
          </p>
        )}
        {edit?.question && <p className="text-[13px] italic text-muted">Answer to “{edit.question}”</p>}
        {!answer && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c, c === 'safety')}>
              {c === 'safety' ? `⚠ ${CATEGORY_LABEL[c]}` : CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>}
        <textarea
          className="min-h-32 w-full resize-y rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
          placeholder={PLACEHOLDER[category]}
          aria-label="Post text"
          maxLength={POST_MAX}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {!answer && <PhotoPicker {...picker} />}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted">
            {waiting ?? (picker.photos.length > 0 && !body.trim() ? 'Add a few words to post your photos.' : <>{edit ? editHint(edit.body, body) : body.trim() ? earningHint(body) : 'Be kind. No personal information.'} · {body.length}/{POST_MAX}</>)}
          </span>
          <button type="submit" disabled={sending || !body.trim() || waiting !== null || !changed} className="min-h-11 flex-none rounded-xl bg-accent px-5 font-semibold text-on-accent disabled:opacity-60">
            {edit ? (sending ? 'Saving…' : 'Save') : sending ? 'Posting…' : 'Post'}
          </button>
        </div>
        {leaving && unsaved && (
          <div ref={reveal} className="space-y-2 rounded-xl border border-line bg-chip p-3 text-[13px]" role="group" aria-label={edit ? 'Discard your changes?' : 'Discard this post?'}>
            <p className="font-semibold">{edit ? 'Discard your changes?' : 'Discard this post?'}</p>
            <p>{edit ? 'Your post stays as it was.' : 'What you wrote is not saved.'}</p>
            <div className="flex flex-wrap justify-end gap-1.5">
              <button type="button" onClick={() => setLeaving(false)} className="min-h-9 rounded-full bg-panel px-3 font-semibold">
                Keep writing
              </button>
              <button type="button" onClick={onClose} className="min-h-9 rounded-full bg-accent px-3 font-semibold text-on-accent">
                Discard
              </button>
            </div>
          </div>
        )}
      </form>
    </BottomSheet>
  );
}
