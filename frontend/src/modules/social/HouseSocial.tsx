import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, newActionId, showToast } from '../common';
import { rewardText, useMyMaterials } from '../materials';
import { itemName } from './items';
import {
  blockAuthor,
  deleteEntry,
  fetchHouseSocial,
  fetchMine,
  giftItem,
  recordVisit,
  reportEntry,
  setFavourite,
  writeEntry,
  type HouseSocial as HouseSocialData,
  type Item,
} from './social';
import { useFavourites } from './store';
import { ReportLink } from '../talk';

interface Props {
  client: SupabaseClient;
  houseId: string;
  /** Is this my own house? */
  mine: boolean;
  /** Signed in with a name and a community. */
  canWrite: boolean;
}

function dayText(daysAgo: number, day: string): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return day;
}

/** The social side of a house sheet: guestbook, favourite, gift, yard (requirement.md v2.1 §14). */
export function HouseSocial({ client, houseId, mine, canWrite }: Props) {
  const [data, setData] = useState<HouseSocialData | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [gifting, setGifting] = useState<Item[] | null>(null);
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);
  const actionId = useRef(newActionId());
  const refreshMaterials = useMyMaterials((s) => s.refresh);
  const loadFavourites = useFavourites((s) => s.load);

  const reload = useCallback(() => fetchHouseSocial(client, houseId).then(setData), [client, houseId]);
  useEffect(() => {
    let alive = true;
    fetchHouseSocial(client, houseId)
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    // A visit leaves a footprint (counted per day, never shown by name).
    if (canWrite && !mine) void recordVisit(client, houseId).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, houseId, canWrite, mine]);

  const act = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      await reload();
      if (done) showToast(done);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    }
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      const earned = await writeEntry(client, actionId.current, houseId, text);
      actionId.current = newActionId();
      setText('');
      showToast(rewardText(earned) ?? 'Signed', earned > 0 ? 'reward' : 'info');
      if (earned) void refreshMaterials(client);
      await reload();
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  if (!data) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {data.wreath && <span className="rounded-full bg-chip px-2 py-0.5 font-semibold text-accent">Housewarming wreath</span>}
        {mine && (
          <span className="text-muted">
            {data.visitorsToday} visitor{data.visitorsToday === 1 ? '' : 's'} today
          </span>
        )}
        {!mine && canWrite && (
          <button
            type="button"
            aria-pressed={data.favourite}
            onClick={() => void act(() => setFavourite(client, houseId, !data.favourite).then(() => loadFavourites(client)), data.favourite ? 'Removed from favourites' : 'Added to favourites')}
            className={`min-h-9 rounded-full border px-3 font-semibold ${data.favourite ? 'border-transparent bg-gold text-black' : 'border-line bg-chip'}`}
          >
            {data.favourite ? '★ Favourite' : '☆ Favourite'}
          </button>
        )}
        {!mine && data.canGift && (
          <button
            type="button"
            onClick={() => void fetchMine(client).then((m) => setGifting(m.items))}
            className="min-h-9 rounded-full border border-line bg-chip px-3 font-semibold"
          >
            Give a gift
          </button>
        )}
      </div>

      {gifting && (
        <div className="rounded-xl bg-chip p-2 text-sm">
          {gifting.length === 0 ? (
            <p className="text-muted">You have no decorations to give yet. Badges bring them.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {gifting.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => void act(() => giftItem(client, i.id, houseId), `${itemName(i.item)} given`).then(() => setGifting(null))}
                  className="min-h-9 rounded-full border border-line bg-panel px-3"
                >
                  {itemName(i.item)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {data.yard.length > 0 && (
        <p className="text-sm">
          <span className="text-muted">Yard: </span>
          {data.yard.map((y) => `${itemName(y.item)}${y.from ? ` (from ${y.from})` : ''}`).join(', ')}
        </p>
      )}

      <section aria-label="Guestbook" className="space-y-1.5">
        <h3 className="text-sm font-semibold text-muted">Guestbook</h3>
        {data.guestbook.length === 0 && <p className="text-sm text-muted">No notes yet.</p>}
        {data.guestbook.map((g) => (
          <div key={g.id} className="rounded-xl bg-chip px-3 py-2">
            <p className="text-[12.5px] text-muted">
              <b className="text-ink">{g.mine ? 'You' : (g.authorName ?? 'A neighbour')}</b> · {dayText(g.daysAgo, g.day)}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm">{g.body}</p>
            {!g.mine && canWrite && (
              <ReportLink
                onReport={(reason) =>
                  reportEntry(client, g.id, reason)
                    .then(() => showToast('Thanks. We will review it.'))
                    .catch((e) => showToast(errorMessage(e), 'error'))
                }
              />
            )}
            {g.canDelete && (
              <div className="mt-1 space-y-1.5 text-xs">
                <div className="flex gap-3">
                  <button type="button" className="text-muted underline" onClick={() => void act(() => deleteEntry(client, g.id), 'Note removed')}>
                    Remove
                  </button>
                  {mine && !g.mine && confirmBlockId !== g.id && (
                    <button type="button" className="text-accent underline" onClick={() => setConfirmBlockId(g.id)}>
                      Block this person
                    </button>
                  )}
                </div>
                {mine && !g.mine && confirmBlockId === g.id && (
                  <div className="space-y-1.5 rounded-lg border border-accent/40 bg-panel p-2 text-[12px]" role="alert">
                    <p className="text-ink">
                      Block <b>{g.authorName ?? 'this neighbour'}</b>? Their notes on your house will be removed and they won’t be able to sign your guestbook. They are not notified — you can unblock them anytime in <b>Home → Account</b>.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void act(async () => {
                            await blockAuthor(client, g.id);
                            setConfirmBlockId(null);
                          }, 'Blocked quietly — manage in Home → Account')
                        }
                        className="min-h-8 rounded-lg bg-accent px-3 font-semibold text-on-accent"
                      >
                        Confirm block
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBlockId(null)}
                        className="min-h-8 rounded-lg border border-line bg-chip px-3 font-semibold text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {!mine && canWrite && !data.blockedMe && (
          <form onSubmit={send} className="flex gap-2">
            <input
              className="w-full rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
              aria-label="Guestbook note"
              placeholder="Leave a note"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" disabled={sending || !text.trim()} className="min-h-10 flex-none rounded-xl bg-accent px-3 font-semibold text-on-accent disabled:opacity-60">
              Sign
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
