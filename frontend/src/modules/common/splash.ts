/**
 * The first-load splash in index.html (M32): it shows before any JS loads and stays until the
 * first island or map frame is drawn, so a slow phone never sees a blank screen. Screens that
 * draw no 3D (errors, admin) remove it when they show. A safety timer removes it anyway.
 */
const SAFETY_MS = 30000;
let gone = false;

export function hideSplash(): void {
  if (gone || typeof document === 'undefined') return;
  const el = document.getElementById('splash');
  gone = true;
  if (!el) return;
  el.classList.add('gone');
  setTimeout(() => el.remove(), 500);
}

if (typeof window !== 'undefined') setTimeout(hideSplash, SAFETY_MS);
