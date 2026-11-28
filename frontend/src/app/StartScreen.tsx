import { useState } from 'react';
import { TogetherBanner } from '../modules/community-state';
import { useIdentity } from '../modules/identity';
import { InviteLandingBanner, useInvites } from '../modules/invites';
import { useResidency } from '../modules/residency';
import { WorldMap } from '../modules/world-map';

/**
 * First visit (requirement.md v1.54 §5.1): the Calgary World Map behind one card. The player finds
 * their community by name (the map's search), by tapping it, or with "📍 near me", then starts.
 * `onPick` makes the account and villager if needed and picks the community; it returns an error
 * message or null.
 */
export function StartScreen({ onPick }: { onPick: (communityId: string) => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [nearId, setNearId] = useState<string | null>(null);
  // An invite link pre-picks the inviter's community (§5.1).
  const invitedTo = useInvites((s) => s.landing?.community ?? null);

  const nearMe = async () => {
    setLocating(true);
    setProblem(null);
    // Location needs an account (anonymous, after the bot check); nothing else is saved yet.
    const signIn = await useIdentity.getState().ensureSession();
    const found = signIn ? { ok: false as const, message: { text: signIn } } : await useResidency.getState().locate();
    setLocating(false);
    if (found.ok) setNearId(found.community.id);
    else setProblem(found.message.text);
  };

  const pick = async (id: string) => {
    setBusy(true);
    setProblem(null);
    const p = await onPick(id);
    setBusy(false);
    if (p) setProblem(p);
  };

  const legal = (
    <p className="mt-2 text-center text-[11px] text-slate-400">
      For Calgary residents aged 13+. By tapping Start you confirm you are 13 or older and agree to the{' '}
      <a href="/terms.html" target="_blank" rel="noreferrer" className="underline">
        Terms
      </a>{' '}
      and{' '}
      <a href="/privacy.html" target="_blank" rel="noreferrer" className="underline">
        Privacy Policy
      </a>
      .
    </p>
  );

  return (
    <>
      <WorldMap
        myCommunityId={null}
        pick={{
          actionLabel: 'Start with this community',
          onPick: (id) => void pick(id),
          busy,
          selectId: nearId,
          selectName: nearId ? null : invitedTo,
          footer: (
            <>
              {problem && <p className="mt-2 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{problem}</p>}
              {legal}
            </>
          ),
          intro: (
            <div className="rounded-3xl bg-white/95 p-4 shadow-xl backdrop-blur">
              <InviteLandingBanner />
              <TogetherBanner title="Let's build Calgary together" tag="🏘️ MakeCalgaryTalk">
                <p className="mt-2 text-sm text-sky-900">Every neighbourhood starts as a small island. Neighbours grow it, a few taps a day. You can't finish it alone.</p>
              </TogetherBanner>
              <p className="mt-3 text-sm font-semibold text-slate-700">Find your community: search above or tap it on the map.</p>
              <button
                type="button"
                onClick={() => void nearMe()}
                disabled={locating}
                className="mt-2 w-full rounded-2xl bg-slate-100 py-2 text-sm text-slate-700 active:scale-[0.98] disabled:opacity-60"
              >
                {locating ? 'Finding communities near you…' : '📍 Find communities near me'}
              </button>
              {problem && <p className="mt-2 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{problem}</p>}
            </div>
          ),
        }}
      />
    </>
  );
}
