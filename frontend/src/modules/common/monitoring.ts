/**
 * Error monitoring with Sentry (requirement §20.2), only when VITE_SENTRY_DSN is set.
 * It sends what broke, never who: no user, IP, page query, breadcrumbs (they hold typed text and
 * request URLs) or session counts, and message text is scrubbed (privacy.html describes this).
 */
import type { ErrorEvent } from '@sentry/browser';

const MAX_PER_PAGE = 10;

/** Takes out what could identify someone: emails, sign-in tokens, link parameters, coordinates, long numbers. */
export function scrubText(text: string): string {
  return text
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g, '[email]')
    .replace(/\beyJ[\w-]+(?:\.[\w-]+)*/g, '[token]')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"')]*/g, '$1')
    .replace(/-?\b\d{1,3}\.\d{4,}/g, '[number]')
    .replace(/(?<![\w-])\+?\(?\d(?:[\s().-]{0,2}\d){6,}(?![\w-])/g, '[number]')
    .slice(0, 500);
}

export function scrubEvent(event: ErrorEvent, page: { origin: string; pathname: string }, userAgent: string): ErrorEvent {
  const clean: ErrorEvent = {
    ...event,
    request: { url: page.origin + page.pathname, headers: { 'User-Agent': userAgent } },
  };
  delete clean.user;
  delete clean.breadcrumbs;
  delete clean.extra;
  if (clean.message) clean.message = scrubText(clean.message);
  if (clean.exception?.values) {
    clean.exception = { values: clean.exception.values.map((v) => ({ ...v, ...(v.value ? { value: scrubText(v.value) } : {}) })) };
  }
  return clean;
}

let capture: ((error: unknown) => void) | null = null;
let waiting: unknown[] | null = null;

/** Reports an error the app caught itself (an error screen). Does nothing when monitoring is off. */
export function reportError(error: unknown): void {
  if (capture) capture(error);
  else if (waiting && waiting.length < MAX_PER_PAGE) waiting.push(error);
}

/** Loads Sentry after the first screen; errors before it is ready are kept and sent then. */
export async function startMonitoring(dsn: string | undefined, load = () => import('./sentry')): Promise<void> {
  if (!dsn || waiting || capture) return;
  waiting = [];
  const onError = (e: Event) => reportError((e as globalThis.ErrorEvent).error ?? (e as globalThis.ErrorEvent).message);
  const onRejection = (e: Event) => reportError((e as PromiseRejectionEvent).reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  try {
    const { init, captureException, eventFiltersIntegration, functionToStringIntegration, globalHandlersIntegration, linkedErrorsIntegration, dedupeIntegration } = await load();
    let sent = 0;
    init({
      dsn,
      // Named one by one: the defaults also record clicks, console text, request URLs and sessions.
      defaultIntegrations: false,
      integrations: [eventFiltersIntegration(), functionToStringIntegration(), globalHandlersIntegration(), linkedErrorsIntegration(), dedupeIntegration()],
      dataCollection: { userInfo: false, cookies: false, httpHeaders: { request: false, response: false }, httpBodies: [], urlQueryParams: false },
      // A phone losing its connection is not a bug; a missing file of the site itself is.
      ignoreErrors: [/Failed to fetch(?! dynamically)/, /Load failed/, /NetworkError/, /ResizeObserver loop/, /AbortError/],
      beforeSend: (event) => (++sent > MAX_PER_PAGE ? null : scrubEvent(event, window.location, navigator.userAgent)),
    });
    capture = captureException;
    waiting.forEach((e) => captureException(e));
  } catch {
    // Blocked or offline: the site works the same without monitoring.
  } finally {
    waiting = null;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  }
}
