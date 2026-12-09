import { useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, newActionId, showToast } from '../common';
import { rewardText, SQUARE_MATERIALS, useMyMaterials } from '../materials';
import { useFeeds } from './feedStore';
import { createPost, earningHint, POST_MAX, type Destination, type PostType } from './talk';

const TYPES: { value: PostType; label: string }[] = [
  { value: 'news', label: 'News' },
  { value: 'question', label: 'Question' },
  { value: 'event', label: 'Event' },
];

interface Props {
  client: SupabaseClient;
  communityName: string;
  onPosted: () => void;
}

const chip = (on: boolean) =>
  `min-h-9 rounded-full border px-3 text-[13.5px] font-semibold disabled:opacity-50 ${
    on ? 'border-transparent bg-ink text-white dark:text-black' : 'border-line bg-chip'
  }`;

/** One write button: type, then destination (requirement.md §7.2). */
export function Composer({ client, communityName, onPosted }: Props) {
  const invalidate = useFeeds((s) => s.invalidate);
  const { mine, refresh } = useMyMaterials();
  const [type, setType] = useState<PostType>('news');
  const [destination, setDestination] = useState<Destination>('community');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  // One action ID per draft: a retry after a network error never posts twice.
  const actionId = useRef(newActionId());
  const squareOpen = (mine?.total ?? 0) >= SQUARE_MATERIALS;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      const r = await createPost(client, { actionId: actionId.current, type, destination, body });
      actionId.current = newActionId();
      setBody('');
      invalidate();
      void refresh(client);
      showToast(rewardText(r.earned) ?? 'Posted', r.earned > 0 ? 'reward' : 'info');
      onPosted();
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="panel space-y-3 px-3 py-2.5">
      <h1 className="text-[17px] font-bold">Write</h1>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-[12.5px] font-semibold text-muted">What is it?</legend>
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((t) => (
            <button key={t.value} type="button" aria-pressed={type === t.value} onClick={() => setType(t.value)} className={chip(type === t.value)}>
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-[12.5px] font-semibold text-muted">Where?</legend>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={destination === 'community'} onClick={() => setDestination('community')} className={chip(destination === 'community')}>
            {communityName}
          </button>
          <button
            type="button"
            aria-pressed={destination === 'square'}
            disabled={!squareOpen}
            onClick={() => setDestination('square')}
            className={chip(destination === 'square')}
          >
            Calgary Square
          </button>
        </div>
        {!squareOpen && <p className="text-xs text-muted">Calgary Square opens at house level 3 ({SQUARE_MATERIALS} Materials).</p>}
      </fieldset>
      <textarea
        className="min-h-32 w-full resize-y rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
        placeholder={type === 'question' ? 'Ask your neighbours…' : type === 'event' ? 'What, where and when?' : 'What is new in the neighbourhood?'}
        aria-label="Post text"
        maxLength={POST_MAX}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted">
          {body.trim() ? earningHint(body) : 'Be kind. No personal information.'} · {body.length}/{POST_MAX}
        </span>
        <button type="submit" disabled={sending || !body.trim()} className="min-h-11 rounded-xl bg-accent px-5 font-semibold text-on-accent disabled:opacity-60">
          {sending ? 'Posting…' : 'Post'}
        </button>
      </div>
    </form>
  );
}
