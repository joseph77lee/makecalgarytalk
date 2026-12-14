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
}

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The site link: only a path on our own site, never somewhere else. */
export function siteLink(siteUrl: string, path: string): string {
  const base = siteUrl.replace(/\/+$/, '');
  const p = path.startsWith('/') && !path.startsWith('//') ? path : '/';
  return base + p;
}

export function compose(q: Queued, siteUrl: string): Email {
  const url = siteLink(siteUrl, q.link);
  // CASL: who sends it, how to reach us, and how to stop these emails.
  const footer =
    'Sent by MakeCalgaryTalk, Calgary, Alberta, Canada · hello@makecalgarytalk.com. You get this because of your MakeCalgaryTalk account. Turn these emails off any time on Home → Account → Email notifications.';
  const text = `${q.body}\n\nOpen MakeCalgaryTalk: ${url}\n\n—\n${footer}\n`;
  const paras = q.body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${escape(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const html =
    `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.45;color:#222;max-width:520px">` +
    paras +
    `<p style="margin:16px 0"><a href="${escape(url)}" style="background:#c23b2c;color:#fff;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:600">Open MakeCalgaryTalk</a></p>` +
    `<p style="margin:24px 0 0;font-size:12px;color:#777">${escape(footer)}</p></div>`;
  return { to: q.to, subject: q.subject, text, html };
}
