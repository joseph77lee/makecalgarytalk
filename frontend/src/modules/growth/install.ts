/**
 * "Add to Home Screen" (requirement §14 PWA): which kind of prompt this browser can show. Pure, so
 * the choice is tested; the component reads the real browser.
 */
export type InstallWay = 'native' | 'ios' | 'none';

/** A captured `beforeinstallprompt` event means the browser can install the app with one tap. */
export function installWay(a: { standalone: boolean; userAgent: string; canPrompt: boolean }): InstallWay {
  if (a.standalone) return 'none';
  if (a.canPrompt) return 'native';
  // iPhone and iPad Safari (iPadOS reports a Mac with touch): install through Share → Add to Home Screen.
  const ios = /iPhone|iPad|iPod/.test(a.userAgent) || (/Macintosh/.test(a.userAgent) && /Mobile\//.test(a.userAgent));
  const safari = /Safari\//.test(a.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(a.userAgent);
  return ios && safari ? 'ios' : 'none';
}

export const INSTALL_SEEN_KEY = 'mct.install-prompt-seen';
