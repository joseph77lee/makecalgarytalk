import { describe, expect, it } from 'vitest';
import { compose, siteLink } from '../../../../supabase/functions/notify-send/compose';
import { parsePrefs } from './notify';

const q = { id: '1', to: 'ann@example.com', subject: 'Ben wrote in your guestbook', body: 'Ben wrote:\n\n“<b>hi</b> & bye”', link: '/', kind: 'guestbook' };

describe('notify-send email', () => {
  it('links only to our own site', () => {
    expect(siteLink('https://makecalgarytalk.com/', '/')).toBe('https://makecalgarytalk.com/');
    expect(siteLink('https://makecalgarytalk.com', '//evil.example/x')).toBe('https://makecalgarytalk.com/');
    expect(siteLink('https://makecalgarytalk.com', 'https://evil.example')).toBe('https://makecalgarytalk.com/');
    expect(siteLink('https://makecalgarytalk.com', '/?post=abc')).toBe('https://makecalgarytalk.com/?post=abc');
  });
  it('writes text and escaped HTML with the way to turn emails off', () => {
    const m = compose(q, 'https://makecalgarytalk.com');
    expect(m.text).toContain('Open MakeCalgaryTalk: https://makecalgarytalk.com/');
    expect(m.text).toContain('Turn these emails off');
    expect(m.text).toContain('Sent by MakeCalgaryTalk, Calgary, Alberta, Canada · hello@makecalgarytalk.com');
    expect(m.html).toContain('&lt;b&gt;hi&lt;/b&gt; &amp; bye');
    expect(m.html).not.toContain('<b>hi</b>');
    expect(m.to).toBe('ann@example.com');
  });
});


describe('notification settings', () => {
  it('reads the server settings and refuses bad data', () => {
    expect(parsePrefs({ guestbook: true, trade_reminder: false, daily_cap: 3 })).toEqual({ guestbook: true, tradeReminder: false, dailyCap: 3 });
    expect(() => parsePrefs({ guestbook: 'yes' })).toThrow();
  });
});
