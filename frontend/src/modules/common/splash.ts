/**
 * The first-load splash in index.html (M32): a progress bar that shows before any JS loads and
 * stays until the first island or map frame is drawn, so a slow phone never sees a blank screen.
 * The app moves the bar at each loading step; screens that draw no 3D (errors, admin) remove it
 * when they show. A safety timer removes it anyway.
 */
const SAFETY_MS = 30000;
let gone = false;

type SplashApi = { to: (percent: number, next?: number) => void };
const api = (): SplashApi | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { __splash?: SplashApi }).__splash);

/**
 * Loading steps and their place on the bar: the app's code has loaded, the account is ready,
 * the map's or island's data has loaded, the first frame is drawn. `next` is where the bar creeps
 * to while the following step is under way.
 */
export const SPLASH_STEPS = {
  code: [40, 60],
  account: [60, 80],
  data: [85, 97],
} as const satisfies Record<string, readonly [number, number]>;

export function splashProgress(step: keyof typeof SPLASH_STEPS): void {
  if (gone) return;
  const [at, next] = SPLASH_STEPS[step];
  api()?.to(at, next);
}

export function hideSplash(): void {
  if (gone || typeof document === 'undefined') return;
  api()?.to(100);
  const el = document.getElementById('splash');
  gone = true;
  if (!el) return;
  // let the full bar show for a moment, then fade
  setTimeout(() => el.classList.add('gone'), 250);
  setTimeout(() => el.remove(), 800);
}

if (typeof window !== 'undefined') setTimeout(hideSplash, SAFETY_MS);
