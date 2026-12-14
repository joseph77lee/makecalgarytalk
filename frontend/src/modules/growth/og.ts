/**
 * Link previews (requirement §14, §20.2): which page a shared link points to, and the Open Graph
 * tags for it. Pure (string in, string out) so the Cloudflare Pages middleware
 * (`frontend/functions/_middleware.ts`) and the unit tests share it.
 */
export type OgKind = 'post' | 'house' | 'community' | 'invite';

export interface OgMeta {
  title: string;
  description: string;
}

/** The thing a shared link points to (`?post=`, `?house=`, `?community=`, `?invite=`), if any. */
export function ogTarget(search: string): { kind: OgKind; id: string } | null {
  const q = new URLSearchParams(search);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const post = q.get('post');
  if (post && uuid.test(post)) return { kind: 'post', id: post };
  const house = q.get('house');
  if (house && uuid.test(house)) return { kind: 'house', id: house };
  const community = q.get('community');
  if (community && /^[A-Za-z]{2,4}$/.test(community)) return { kind: 'community', id: community.toUpperCase() };
  const invite = q.get('invite');
  if (invite && /^[0-9A-Fa-f]{8}$/.test(invite)) return { kind: 'invite', id: invite.toUpperCase() };
  return null;
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The tags for a page (the image is the site's card unless given). */
export function metaTags(m: OgMeta, url: string, image: string): string {
  const t = escape(m.title.slice(0, 120));
  const d = escape(m.description.replace(/\s+/g, ' ').trim().slice(0, 200));
  return [
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="MakeCalgaryTalk" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${escape(url)}" />`,
    `<meta property="og:image" content="${escape(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');
}

/** Replaces the page's title, description and OG/Twitter tags with these. */
export function injectMeta(html: string, tags: string): string {
  const cleaned = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\s+(?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[^>]*>\s*/gi, '');
  return cleaned.replace(/<\/head>/i, `    ${tags}\n  </head>`);
}
