import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast, SkeletonLines } from '../common';
import { HouseIcon } from './HouseIcon';
import {
  COLOUR_HEX,
  COLOURS,
  SKIN_COLOURS,
  fetchMyHouse,
  progress,
  saveColour,
  saveHouseName,
  saveStatus,
  type HouseColour,
  type MyHouse,
} from './houses';

const UNLOCK_LINES: { level: number; text: string }[] = [
  { level: 2, text: 'Name plate and community flag' },
  { level: 3, text: 'Choose a house colour' },
  { level: 4, text: 'A yard decoration slot' },
  { level: 5, text: 'Customise your house page' },
  { level: 6, text: 'Three yard slots and a house name' },
  { level: 7, text: 'Crest flag and manor decorations' },
  { level: 8, text: 'Shown large on the community map' },
];

const inputClass =
  'w-full rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent';

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}

/** My house on Home (requirement.md v2.8 §9): level, progress, settings by unlock, clickable my posts. */
export function MyHouseCard({
  client,
  skins = [],
  onOpenPost,
}: {
  client: SupabaseClient;
  skins?: string[];
  onOpenPost?: (postId: string) => void;
}) {
  const [house, setHouse] = useState<MyHouse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [name, setName] = useState('');

  const apply = useCallback((h: MyHouse) => {
    setHouse(h);
    setStatus(h.statusLine ?? '');
    setName(h.houseName ?? '');
  }, []);
  const reload = useCallback(() => fetchMyHouse(client).then(apply), [client, apply]);

  useEffect(() => {
    let alive = true;
    fetchMyHouse(client)
      .then((h) => alive && apply(h))
      .catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [client, apply]);

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      await reload();
      showToast(done);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };

  if (error) {
    return (
      <p className="panel px-3 py-2.5 text-accent" role="alert">
        Could not load your house: {error}
      </p>
    );
  }
  if (!house) {
    return (
      <section className="panel px-3 py-2.5" aria-label="My house">
        <SkeletonLines rows={2} label="Loading your house…" />
      </section>
    );
  }

  const p = progress(house);
  const saveStatusForm = (e: FormEvent) => {
    e.preventDefault();
    void run(() => saveStatus(client, status), 'Status saved');
  };
  const saveNameForm = (e: FormEvent) => {
    e.preventDefault();
    void run(() => saveHouseName(client, name), 'House name saved');
  };

  return (
    <section className="panel space-y-3 px-3 py-2.5" aria-label="My house">
      <div className="flex items-center gap-3">
        <HouseIcon level={house.level} colour={house.colour} dormant={house.dormant} />
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] text-muted">
            Level {house.level} · {house.communityName}
          </p>
          <h1 className="text-[17px] font-bold">{house.houseName ?? `${house.ownerName ?? 'My'}'s ${house.levelName.toLowerCase()}`}</h1>
          <p className="text-sm">
            <b className="text-gold">◆</b> {house.materials} Materials
            {house.lanterns > 0 && (
              <span className="text-muted">
                {' '}
                · <b className="text-gold">✦</b> {house.lanterns} lantern{house.lanterns === 1 ? '' : 's'}
              </span>
            )}
          </p>
        </div>
      </div>

      {house.dormant && (
        <p className="rounded-lg bg-chip px-2 py-1 text-sm">Vines are growing on your house. Write a post to clear them.</p>
      )}

      <div>
        <div className="h-2 overflow-hidden rounded-full bg-chip" role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to the next level">
          <i className="block h-full rounded-full bg-gradient-to-r from-gold to-accent" style={{ width: `${p.pct}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">{p.text}</p>
      </div>

      <form onSubmit={saveStatusForm} className="space-y-1">
        <label className="block text-[12.5px] font-semibold text-muted" htmlFor="status-line">
          Status line (shown on your house sign)
        </label>
        <div className="flex gap-2">
          <input id="status-line" className={inputClass} maxLength={50} placeholder="e.g. Out walking the dog" value={status} onChange={(e) => setStatus(e.target.value)} />
          <button type="submit" className="min-h-10 flex-none rounded-xl border border-line bg-chip px-3 text-sm font-semibold">
            Save
          </button>
        </div>
      </form>

      {house.unlocks.colour && (
        <div className="space-y-1">
          <p className="text-[12.5px] font-semibold text-muted">House colour</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="House colour">
            {[...COLOURS, ...SKIN_COLOURS.filter((s) => skins.includes(s))].map((c: HouseColour) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                aria-pressed={house.colour === c}
                onClick={() => void run(() => saveColour(client, c), 'Colour saved')}
                className={`size-9 rounded-full border-2 ${house.colour === c ? 'border-ink' : 'border-line'}`}
                style={{ background: COLOUR_HEX[c] }}
              />
            ))}
          </div>
        </div>
      )}

      {house.unlocks.houseName && (
        <form onSubmit={saveNameForm} className="space-y-1">
          <label className="block text-[12.5px] font-semibold text-muted" htmlFor="house-name">
            House name
          </label>
          <div className="flex gap-2">
            <input id="house-name" className={inputClass} maxLength={24} placeholder="e.g. Rose Cottage" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="min-h-10 flex-none rounded-xl border border-line bg-chip px-3 text-sm font-semibold">
              Save
            </button>
          </div>
        </form>
      )}

      <details className="rounded-xl bg-chip px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold">What each level unlocks</summary>
        <ul className="mt-1 space-y-0.5 text-sm">
          {UNLOCK_LINES.map((u) => (
            <li key={u.level} className={u.level <= house.level ? '' : 'text-muted'}>
              {u.level <= house.level ? '✓' : '·'} Lv{u.level}: {u.text}
            </li>
          ))}
        </ul>
      </details>

      <div className="space-y-1.5">
        <h2 className="text-sm font-semibold text-muted">My Talk</h2>
        {house.posts.length === 0 && <p className="text-sm text-muted">Nothing yet. Tap + to write your first post.</p>}
        {house.posts.map((post) =>
          onOpenPost ? (
            <button
              key={post.id}
              type="button"
              onClick={() => onOpenPost(post.id)}
              className="block w-full rounded-xl border border-transparent bg-chip px-3 py-2 text-left text-sm hover:border-accent/40"
            >
              <span className="line-clamp-2 block">{post.body}</span>
              <span className="text-xs text-muted">
                {dayText(post.daysAgo, post.day)} · Helpful {post.helpfulCount} · Open →
              </span>
            </button>
          ) : (
            <p key={post.id} className="rounded-xl bg-chip px-3 py-2 text-sm">
              <span className="line-clamp-2">{post.body}</span>
              <span className="text-xs text-muted">
                {dayText(post.daysAgo, post.day)} · Helpful {post.helpfulCount}
              </span>
            </p>
          ),
        )}
      </div>
    </section>
  );
}
