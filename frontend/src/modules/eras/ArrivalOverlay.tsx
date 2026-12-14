/**
 * Over the map while the Railway Era's arrival cutscene plays (requirement v2.5 §5.3): the title and
 * a skip button, then a card to share the clip (recorded from the map's own canvas while it played,
 * Reel-friendly) or close. The cutscene itself plays in the map (map module, CutsceneDirector).
 */
import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEras } from './store';

/** Picks a video type this browser can record (WebM where possible, MP4 on Safari). */
function recorderType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
}

export function ArrivalOverlay({ client }: { client: SupabaseClient }) {
  const playing = useEras((s) => s.playing);
  const playKey = useEras((s) => s.playKey);
  const done = useEras((s) => s.done);
  const auto = useEras((s) => s.auto);
  const status = useEras((s) => s.status);
  // The recorded clip, kept with the play it belongs to (a replay records a new one).
  const [recorded, setRecorded] = useState<{ key: number; blob: Blob } | null>(null);
  const clip = recorded && recorded.key === playKey ? recorded.blob : null;
  const recorder = useRef<MediaRecorder | null>(null);
  // Record the canvas for the length of the cutscene.
  useEffect(() => {
    if (playing === null) return;
    const canvas = document.querySelector('canvas');
    const type = recorderType();
    if (!canvas || !type || !('captureStream' in canvas)) return;
    const chunks: Blob[] = [];
    try {
      const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type });
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const key = playKey;
      rec.onstop = () => chunks.length && setRecorded({ key, blob: new Blob(chunks, { type: type.split(';')[0] }) });
      rec.start(500);
      recorder.current = rec;
    } catch {
      // No recording on this browser; the cutscene still plays.
    }
    return () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      recorder.current = null;
    };
  }, [playing, playKey]);
  useEffect(() => {
    if (done && recorder.current?.state === 'recording') recorder.current.stop();
  }, [done]);
  if (playing === null) return null;
  const era = status?.reached.find((r) => r.n === playing);
  const name = playing === 2 ? 'Railway & Town' : (status?.era.name ?? '');
  const close = () => {
    const s = useEras.getState();
    if (s.auto && s.playing !== null) void s.seen(client, s.playing);
    useEras.setState({ playing: null, done: false });
  };
  const share = async () => {
    if (!clip) return;
    const file = new File([clip], `calgary-railway-1883.${clip.type.includes('mp4') ? 'mp4' : 'webm'}`, { type: clip.type });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: 'The railway arrives in Calgary', text: 'MakeCalgaryTalk — the railway has arrived!' });
        return;
      } catch {
        // Cancelled: fall through to the download.
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-between px-3 pb-[max(16px,env(safe-area-inset-bottom))] pt-[max(16px,env(safe-area-inset-top))]">
      <div className="panel pointer-events-auto max-w-[440px] px-4 py-2.5 text-center">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">1883 · Chapter 2</p>
        <p className="text-[19px] font-bold">{name}</p>
        <p className="text-[13px] text-muted">The first train steams into Calgary{era ? ` · ${era.residents} residents made it happen` : ''}.</p>
      </div>
      {done ? (
        <div className="panel pointer-events-auto w-full max-w-[440px] space-y-2 px-4 py-3">
          <p className="font-semibold">The railway has arrived!</p>
          <p className="text-[13px] text-muted">The town has a station, a general store and a post office, and the market can open.{auto ? ' Fort Era residents get an Original resident badge.' : ''}</p>
          <div className="flex gap-2">
            {clip && (
              <button type="button" onClick={() => void share()} className="min-h-11 flex-1 rounded-xl bg-accent font-semibold text-on-accent">
                Share the clip
              </button>
            )}
            <button type="button" onClick={close} className="min-h-11 flex-1 rounded-xl bg-chip font-semibold">
              Close
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => useEras.getState().finish()} className="panel pointer-events-auto min-h-11 px-5 font-semibold">
          Skip
        </button>
      )}
    </div>
  );
}
