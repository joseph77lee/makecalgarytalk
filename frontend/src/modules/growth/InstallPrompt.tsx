import { useEffect, useState } from 'react';
import { INSTALL_SEEN_KEY, installWay, type InstallWay } from './install';

interface PromptEvent extends Event {
  prompt: () => Promise<void>;
}

let captured: PromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    captured = e as PromptEvent;
  });
}

const seen = () => {
  try {
    return localStorage.getItem(INSTALL_SEEN_KEY) === '1';
  } catch {
    return true;
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(INSTALL_SEEN_KEY, '1');
  } catch {
    // Storage unavailable: the prompt shows again next time, which is harmless.
  }
};

/** Once, after the resident has joined: offer to add the site to the home screen. */
export function InstallPrompt({ ready }: { ready: boolean }) {
  const [way, setWay] = useState<InstallWay>('none');
  useEffect(() => {
    if (!ready || seen()) return;
    // Give the browser a moment to fire beforeinstallprompt.
    const t = window.setTimeout(() => {
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      setWay(installWay({ standalone, userAgent: navigator.userAgent, canPrompt: captured !== null }));
    }, 2500);
    return () => window.clearTimeout(t);
  }, [ready]);
  if (way === 'none') return null;
  const close = () => {
    markSeen();
    setWay('none');
  };
  return (
    <section className="panel space-y-1.5 px-3 py-2.5" aria-label="Add to Home Screen">
      <h2 className="text-[15px] font-bold">Keep Calgary one tap away</h2>
      {way === 'ios' ? (
        <p className="text-[13px]">
          Tap <b>Share</b> <span aria-hidden="true">⎋</span> at the bottom of Safari, then <b>Add to Home Screen</b>.
        </p>
      ) : (
        <p className="text-[13px]">Add MakeCalgaryTalk to your home screen to open the town like an app.</p>
      )}
      <div className="flex gap-1.5">
        {way === 'native' && (
          <button
            type="button"
            onClick={() => {
              void captured?.prompt();
              captured = null;
              close();
            }}
            className="min-h-10 rounded-xl bg-accent px-3 text-[13px] font-semibold text-on-accent"
          >
            Add to Home Screen
          </button>
        )}
        <button type="button" onClick={close} className="min-h-10 rounded-xl bg-chip px-3 text-[13px] font-semibold">
          {way === 'ios' ? 'Got it' : 'Not now'}
        </button>
      </div>
    </section>
  );
}
