/**
 * The email for one queued notification (pure: no Deno or network APIs, so it is unit-tested from
 * the frontend's Vitest). Plain text first; a small HTML part with the same words and one link.
 */
export interface Queued {
  id: string;
  to: string;
  subject: string;
  body: string;
  link: string;
  kind: string;
  /** The resident's own token and the settings kind this email belongs to. */
  unsubscribe_token: string;
  unsubscribe_kind: string;
}

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The site link: only a path on our own site, never somewhere else. */
export function siteLink(siteUrl: string, path: string): string {
  const base = siteUrl.replace(/\/+$/, '');
  const p = path.startsWith('/') && !path.startsWith('//') ? path : '/';
  return base + p;
}

/** The page that turns emails off without signing in. */
export const unsubscribePage = (siteUrl: string, token: string, kind: string): string =>
  siteLink(siteUrl, `/?unsubscribe=${encodeURIComponent(token)}&emails=${encodeURIComponent(kind)}`);

/** `apiUrl`: the public Supabase address, for the mail app's own Unsubscribe button (https only, RFC 8058). */
export function compose(q: Queued, siteUrl: string, apiUrl: string): Email {
  const url = siteLink(siteUrl, q.link);
  const unsubscribe = unsubscribePage(siteUrl, q.unsubscribe_token, q.unsubscribe_kind);
  const oneClick = `${apiUrl.replace(/\/+$/, '')}/functions/v1/notify-unsubscribe?token=${encodeURIComponent(q.unsubscribe_token)}&kind=${encodeURIComponent(q.unsubscribe_kind)}`;
  const headers: Record<string, string> = apiUrl.startsWith('https://')
    ? { 'List-Unsubscribe': `<${oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : {};
  // CASL: who sends it, how to reach us, and how to stop these emails.
  const footer =
    'Sent by MakeCalgaryTalk, Calgary, Alberta, Canada · hello@makecalgarytalk.com. You get this because of your MakeCalgaryTalk account.';
  const text = `${q.body}\n\nOpen MakeCalgaryTalk: ${url}\n\n—\n${footer}\nUnsubscribe: ${unsubscribe}\n`;
  const paras = q.body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${escape(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const html =
    `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.45;color:#222;max-width:520px">` +
    paras +
    `<p style="margin:16px 0"><a href="${escape(url)}" style="background:#c23b2c;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600">Open MakeCalgaryTalk</a></p>` +
    `<p style="margin:24px 0 0;font-size:12px;color:#777">${escape(footer)} <a href="${escape(unsubscribe)}" style="color:#777">Unsubscribe</a></p></div>`;
  return { to: q.to, subject: q.subject, text, html, headers };
}
