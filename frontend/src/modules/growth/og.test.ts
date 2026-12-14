import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { injectMeta, metaTags, ogTarget } from './og';

describe('link previews', () => {
  it('finds what a shared link points to, and ignores anything else', () => {
    expect(ogTarget('?post=0bb5991f-516a-4379-ac3b-3ead3aed304f')).toEqual({ kind: 'post', id: '0bb5991f-516a-4379-ac3b-3ead3aed304f' });
    expect(ogTarget('?community=mah')).toEqual({ kind: 'community', id: 'MAH' });
    expect(ogTarget('?invite=abcdef12')).toEqual({ kind: 'invite', id: 'ABCDEF12' });
    expect(ogTarget('?post=1;drop')).toBeNull();
    expect(ogTarget('?community=<script>')).toBeNull();
    expect(ogTarget('')).toBeNull();
  });
  it('replaces the title and tags and escapes the text', () => {
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');
    const out = injectMeta(html, metaTags({ title: 'Ann in Mahogany · MakeCalgaryTalk', description: 'Rink "open" <again>' }, 'https://makecalgarytalk.com/?post=x', 'https://makecalgarytalk.com/og.png'));
    expect(out.match(/<title>/g)?.length).toBe(1);
    expect(out).toContain('<title>Ann in Mahogany · MakeCalgaryTalk</title>');
    expect(out.match(/property="og:title"/g)?.length).toBe(1);
    expect(out.match(/name="description"/g)?.length).toBe(1);
    expect(out).toContain('content="Rink &quot;open&quot; &lt;again&gt;"');
    expect(out).toContain('<div id="root"></div>');
  });
});
