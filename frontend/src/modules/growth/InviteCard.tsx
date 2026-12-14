import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorMessage, showToast } from '../common';
import { useEras } from '../eras';
import { contributionLine, fetchGrowthMe, inviteUrl, type GrowthMe } from './growth';
import { cardText, drawCard } from './shareCard';

/**
 * On Home (requirement §6.2, §11, §14): my invite link (copy or share), my contribution this era,
 * and the era share card image with the link.
 */
export function InviteCard({ client, userKey }: { client: SupabaseClient; userKey: string }) {
  const [me, setMe] = useState<GrowthMe | null>(null);
  const status = useEras((s) => s.status);
  useEffect(() => {
    let alive = true;
    fetchGrowthMe(client)
      .then((m) => alive && setMe(m))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client, userKey]);
  if (!me) return null;
  const url = inviteUrl(window.location.origin, me.code);
  const copy = () =>
    navigator.clipboard
      .writeText(url)
      .then(() => showToast('Invite link copied.'))
      .catch(() => showToast(url));
  const share = async () => {
    const text = `Join me${me.communityName ? ` in ${me.communityName}` : ''} on MakeCalgaryTalk`;
    try {
      if (navigator.share) await navigator.share({ title: 'MakeCalgaryTalk', text, url });
      else copy();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') showToast(errorMessage(e), 'error');
    }
  };
  const shareCard = async () => {
    try {
      const t = cardText({ residents: status?.residents ?? 0, nextName: status?.next?.name ?? null, left: status?.next?.left ?? null, communityName: me.communityName, link: url });
      const blob = await drawCard(t);
      const file = new File([blob], 'makecalgarytalk.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'MakeCalgaryTalk', text: `${t.headline} ${url}` });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'makecalgarytalk.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        showToast('Card saved. Post it with your invite link.');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') showToast(errorMessage(e), 'error');
    }
  };
  return (
    <section className="panel space-y-2 px-3 py-2.5" aria-label="Invite neighbours">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">Invite neighbours</h2>
        <span className="text-[12.5px] text-muted">
          {me.joinedAndTalked} of {me.invited} joined
        </span>
      </div>
      <p className="text-[12.5px] text-muted">{contributionLine(me)}. You earn 20 Materials when a friend you invited writes their first Talk.</p>
      <p className="truncate rounded-lg bg-chip px-2 py-1.5 font-mono text-[12.5px]">{url}</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => void share()} className="min-h-10 rounded-xl bg-accent px-3 text-[13px] font-semibold text-on-accent">
          Share invite
        </button>
        <button type="button" onClick={copy} className="min-h-10 rounded-xl bg-chip px-3 text-[13px] font-semibold">
          Copy link
        </button>
        <button type="button" onClick={() => void shareCard()} className="min-h-10 rounded-xl bg-chip px-3 text-[13px] font-semibold">
          Share era card
        </button>
      </div>
    </section>
  );
}
