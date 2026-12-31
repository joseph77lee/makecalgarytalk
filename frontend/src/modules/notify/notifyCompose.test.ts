import { describe, expect, it } from 'vitest';
import { compose, siteLink } from '../../../../supabase/functions/notify-send/compose';
import { parseKindsOn, parsePrefs, unsubscribeLink } from './notify';

const TOKEN = '0b6f3c1e-1111-4222-8333-444455556666';
const q = { id: '1', to: 'ann@example.com', subject: 'Ben wrote in your guestbook', body: 'Ben wrote:\n\n“<b>hi</b> & bye”', link: '/', kind: 'guestbook', unsubscribe_token: TOKEN, unsubscribe_kind: 'guestbook' };
const SITE = 'https://makecalgarytalk.com';
const API = 'https://ref.supabase.co';

describe('notify-send email', () => {
  it('links only to our own site', () => {
    expect(siteLink('https://makecalgarytalk.com/', '/')).toBe('https://makecalgarytalk.com/');
    expect(siteLink('https://makecalgarytalk.com', '//evil.example/x')).toBe('https://makecalgarytalk.com/');
    expect(siteLink('https://makecalgarytalk.com', 'https://evil.example')).toBe('https://makecalgarytalk.com/');
    expect(siteLink('https://makecalgarytalk.com', '/?post=abc')).toBe('https://makecalgarytalk.com/?post=abc');
  });
  it('writes text and escaped HTML with the way to turn emails off', () => {
    const m = compose(q, SITE, API);
    expect(m.text).toContain('Open MakeCalgaryTalk: https://makecalgarytalk.com/');
    expect(m.text).toContain(`Unsubscribe: ${SITE}/?unsubscribe=${TOKEN}&emails=guestbook`);
    expect(m.html).toContain(`<a href="${SITE}/?unsubscribe=${TOKEN}&amp;emails=guestbook"`);
    expect(m.text).toContain('Sent by MakeCalgaryTalk, Calgary, Alberta, Canada · hello@makecalgarytalk.com');
    expect(m.html).toContain('&lt;b&gt;hi&lt;/b&gt; &amp; bye');
    expect(m.html).not.toContain('<b>hi</b>');
    expect(m.to).toBe('ann@example.com');
  });
});


describe('unsubscribe', () => {
  it('gives mail apps a one-click address, on https only', () => {
    expect(compose(q, SITE, API).headers).toEqual({
      'List-Unsubscribe': `<${API}/functions/v1/notify-unsubscribe?token=${TOKEN}&kind=guestbook>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(compose(q, SITE, 'http://kong:8000').headers).toEqual({});
  });
  it('reads the link the email carries', () => {
    const url = /Unsubscribe: (\S+)/.exec(compose(q, SITE, API).text)?.[1] ?? '';
    expect(unsubscribeLink(new URL(url).search)).toEqual({ token: TOKEN, kind: 'guestbook' });
    expect(unsubscribeLink('?post=abc')).toBeNull();
    expect(unsubscribeLink('?unsubscribe=cut-off&emails=other')).toEqual({ token: '', kind: null });
  });
  it('tells an unknown link from a bad answer', () => {
    expect(parseKindsOn(null)).toBeNull();
    expect(parseKindsOn({ guestbook: false, trade_reminder: true })).toEqual({ guestbook: false, trade_reminder: true });
    expect(() => parseKindsOn({ guestbook: 1 })).toThrow();
  });
});

describe('notification settings', () => {
  it('reads the server settings and refuses bad data', () => {
    expect(parsePrefs({ guestbook: true, trade_reminder: false, daily_cap: 3 })).toEqual({ guestbook: true, tradeReminder: false, dailyCap: 3 });
    expect(() => parsePrefs({ guestbook: 'yes' })).toThrow();
  });
});
