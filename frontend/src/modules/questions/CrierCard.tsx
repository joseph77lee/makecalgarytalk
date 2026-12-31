import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BottomSheet, errorMessage, newActionId, ReportedFold, showToast } from '../common';
import { rewardText, useMyMaterials } from '../materials';
import { ANSWER_MAX, answeredLine, crierCaption, fetchPicks, PLACE_MAX, sendAnswer, type Pick } from './questions';
import { suggestPlaces } from './communityPlaces';
import { useToday } from './store';

interface Props {
  client: SupabaseClient;
  /** Signed in with a name and a community (can answer). */
  canAnswer: boolean;
  /** Why answering is not possible yet (shown instead of the form). */
  blockedText: string | null;
  /** Reload key: the signed-in user. */
  userKey: string;
  /** Resident's community code & name for local public place suggestion chips. */
  communityCode?: string | null;
  communityName?: string | null;
  /** Hidden on the map until restored (stored per user and server Calgary day). */
  dismissed?: boolean;
  /** Hide today's question card on the map. */
  onDismiss?: () => void;
  /** Open sign-in or setup when a visitor / unfinished resident wants to answer. */
  onSignIn?: () => void;
  /** CTA label when blocked (e.g. "Sign in / Join" or "Finish setup"). */
  signInLabel?: string;
}

const inputClass =
  'w-full rounded-xl border border-line bg-chip px-3 py-2 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent';

function Picks({ client, code }: { client: SupabaseClient; code: string }) {
  const [picks, setPicks] = useState<Pick[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetchPicks(client, code)
      .then((p) => alive && setPicks(p))
      .catch(() => alive && setPicks([]));
    return () => {
      alive = false;
    };
  }, [client, code]);
  if (!picks) return <p className="text-sm text-muted">Loading answers…</p>;
  if (picks.length === 0) return <p className="text-sm text-muted">No answers yet.</p>;
  return (
    <ol className="space-y-1.5" aria-label="Resident picks">
      {picks.map((p) => (
        <li key={p.id} className="rounded-xl bg-chip px-3 py-2">
          <ReportedFold reported={p.iReported} what="answer">
            <p className="text-[12.5px] text-muted">
              <b className="text-ink">{p.mine ? 'You' : (p.authorName ?? 'A neighbour')}</b>
              {p.communityName && ` · ${p.communityName}`} · Helpful {p.helpfulCount}
            </p>
            <p className="whitespace-pre-wrap break-words">{p.body}</p>
            {p.placeName && <p className="text-xs font-semibold text-accent">Place: {p.placeName}</p>}
          </ReportedFold>
        </li>
      ))}
    </ol>
  );
}

/** The Town Crier card (requirement.md v2.1 §6.2 step 4, §7.1, §8.1) and its answer sheet. */
export function CrierCard({
  client,
  canAnswer,
  blockedText,
  userKey,
  communityCode,
  communityName,
  dismissed = false,
  onDismiss,
  onSignIn,
  signInLabel = 'Sign in / Join',
}: Props) {
  const { today, load } = useToday();
  const refreshMaterials = useMyMaterials((s) => s.refresh);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [place, setPlace] = useState('');
  const [showPlace, setShowPlace] = useState(false);
  const [sending, setSending] = useState(false);
  const placeSuggestions = suggestPlaces(communityCode, communityName);
  // The question just answered stays on screen (with its picks) until the sheet is closed.
  const [justAnswered, setJustAnswered] = useState<{ code: string; prompt: string; welcome: boolean; lanterns: number } | null>(null);
  const actionId = useRef(newActionId());

  useEffect(() => void load(client), [client, load, userKey]);
  if (!today) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      const r = await sendAnswer(client, { actionId: actionId.current, code: today.code, body, place });
      actionId.current = newActionId();
      setJustAnswered({ code: today.code, prompt: today.prompt, welcome: today.welcome, lanterns: r.lanterns });
      setBody('');
      setPlace('');
      setShowPlace(false);
      showToast(rewardText(r.earned) ?? 'Answer posted', r.earned > 0 ? 'reward' : 'info');
      void refreshMaterials(client);
      await load(client);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {!dismissed && (
        <section className="panel relative flex items-center gap-2.5 px-3 py-2.5" aria-label="Today's question">
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true" className="flex-none">
            <circle cx="17" cy="17" r="17" fill="#c23b2c" />
            <path d="M9 15h5l7-5v14l-7-5H9z" fill="#fff" />
            <path d="M24 13c1.6 1.2 1.6 6.8 0 8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          </svg>
          <div className="min-w-0 flex-1">
            <small className="block text-[12.5px] text-muted">{crierCaption(today)}</small>
            <strong className="block text-[14.5px] leading-snug font-semibold">{today.prompt}</strong>
          </div>
          <div className="flex flex-none items-center gap-1">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="min-h-10 flex-none rounded-xl bg-accent px-3 font-semibold text-on-accent"
            >
              {today.answered ? 'Answers' : 'Answer'}
            </button>
            {onDismiss && (
              <button
                type="button"
                aria-label="Hide today's question"
                title="Hide for today"
                onClick={onDismiss}
                className="grid size-8 flex-none place-items-center rounded-full text-muted hover:bg-chip hover:text-ink"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            )}
          </div>
        </section>
      )}

      {open && justAnswered && (
        <BottomSheet
          title="Thanks for answering"
          onClose={() => {
            setOpen(false);
            setJustAnswered(null);
          }}
        >
          <div className="space-y-3">
            <p className="text-[15px] font-semibold">{justAnswered.prompt}</p>
            <p className="rounded-xl bg-chip px-3 py-2 text-sm" role="status">
              {justAnswered.welcome ? 'Your tent is now a cabin. Welcome to the settlement!' : 'Your answer is on the Fort Calgary board.'}
              {justAnswered.lanterns > 0 && (
                <>
                  {' '}
                  <b className="text-gold">✦</b> {justAnswered.lanterns}-day streak.
                </>
              )}
            </p>
            <div className="space-y-1.5">
              <h3 className="text-[12.5px] font-semibold text-muted">Resident picks</h3>
              <Picks client={client} code={justAnswered.code} />
            </div>
            {justAnswered.welcome && (
              <button type="button" onClick={() => setJustAnswered(null)} className="min-h-11 w-full rounded-xl border border-line bg-chip font-semibold">
                Next: today's question
              </button>
            )}
          </div>
        </BottomSheet>
      )}
      {open && !justAnswered && (
        <BottomSheet title={today.welcome ? 'Welcome question' : "Today's question"} onClose={() => setOpen(false)}>
          <div className="space-y-3">
            <p className="text-[15px] font-semibold">{today.prompt}</p>
            {today.welcome && !today.answered && (
              <p className="rounded-xl bg-chip px-3 py-2 text-sm">Answer once and your tent becomes a cabin.</p>
            )}
            {!today.answered &&
              (canAnswer ? (
                <form onSubmit={submit} className="space-y-2">
                  <textarea
                    className={`min-h-24 resize-y ${inputClass}`}
                    aria-label="Your answer"
                    placeholder="Your answer"
                    maxLength={ANSWER_MAX}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                  {!showPlace && !place ? (
                    <button
                      type="button"
                      onClick={() => setShowPlace(true)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-chip px-3 py-1.5 text-[12.5px] font-semibold text-muted hover:text-ink"
                    >
                      <span aria-hidden="true">+</span> Tag a neighbourhood place (optional)
                    </button>
                  ) : (
                    <div className="space-y-1.5 rounded-xl border border-line bg-chip/60 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-muted">
                          {communityName ? `Places in ${communityName}` : 'Tag a public place'} (optional)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPlace('');
                            setShowPlace(false);
                          }}
                          className="text-xs font-semibold text-muted underline hover:text-ink"
                        >
                          Hide
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested neighbourhood places">
                        {placeSuggestions.map((spot) => {
                          const selected = place.trim().toLowerCase() === spot.toLowerCase();
                          return (
                            <button
                              key={spot}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setPlace(selected ? '' : spot)}
                              className={`min-h-8 rounded-full border px-2.5 text-[12px] font-semibold ${
                                selected ? 'border-transparent bg-accent text-on-accent' : 'border-line bg-panel text-ink'
                              }`}
                            >
                              {spot}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        className={inputClass}
                        aria-label="Place"
                        placeholder="Or type another public place — no home addresses"
                        maxLength={PLACE_MAX}
                        value={place}
                        onChange={(e) => setPlace(e.target.value)}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">20+ characters earn Materials.</span>
                    <button type="submit" disabled={sending || !body.trim()} className="min-h-11 rounded-xl bg-accent px-5 font-semibold text-on-accent disabled:opacity-60">
                      {sending ? 'Posting…' : 'Answer'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-2 rounded-xl border border-line bg-chip p-3">
                  <p className="text-sm text-muted">{blockedText}</p>
                  {onSignIn && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onSignIn();
                      }}
                      className="min-h-11 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent"
                    >
                      {signInLabel}
                    </button>
                  )}
                </div>
              ))}
            {today.answered && today.lanterns > 0 && (
              <p className="text-sm">
                <b className="text-gold">✦</b> {today.lanterns}-day answer streak — {today.lanterns} lantern{today.lanterns === 1 ? '' : 's'} by your house.
              </p>
            )}
            <div className="space-y-1.5">
              <h3 className="text-[12.5px] font-semibold text-muted">Resident picks · {answeredLine(today.answerCount)}</h3>
              <Picks key={`${today.code}-${today.answerCount}`} client={client} code={today.code} />
            </div>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
