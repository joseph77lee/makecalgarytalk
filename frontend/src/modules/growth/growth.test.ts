import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureInvite, contributionLine, forgetInvite, inviteUrl, isInviteCode, parseMe, parsePreview } from './growth';
import { cardText } from './shareCard';
import { installWay } from './install';

// Node has no (or an experimental) sessionStorage; use the same small in-memory one everywhere.
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => {
  forgetInvite();
  vi.unstubAllGlobals();
});

describe('invite links', () => {
  it('accepts only 8-character codes', () => {
    expect(isInviteCode('ABCDEF12')).toBe(true);
    expect(isInviteCode('abcdef12')).toBe(true);
    expect(isInviteCode('ABCDEF1')).toBe(false);
    expect(isInviteCode('<script>')).toBe(false);
    expect(isInviteCode(null)).toBe(false);
  });
  it('captures the code from the link and keeps it for the visit', () => {
    expect(captureInvite('?invite=abcdef12&x=1')).toBe('ABCDEF12');
    expect(captureInvite('')).toBe('ABCDEF12');
    forgetInvite();
    expect(captureInvite('')).toBeNull();
    expect(captureInvite('?invite=bad')).toBeNull();
  });
  it('builds my link and contribution line', () => {
    expect(inviteUrl('https://makecalgarytalk.com/', 'ABCDEF12')).toBe('https://makecalgarytalk.com/?invite=ABCDEF12');
    expect(contributionLine({ eraTalks: 12, eraInvited: 1 })).toBe('This era: 12 Talks, 1 resident invited');
  });
  it('reads the preview and my numbers', () => {
    expect(parsePreview(null)).toBeNull();
    expect(parsePreview({ inviter_name: 'Ann', community_code: 'MAH', community_name: 'Mahogany', to_independence: 7 })).toEqual({
      inviterName: 'Ann', communityCode: 'MAH', communityName: 'Mahogany', toIndependence: 7,
    });
    expect(parseMe({ code: 'ABCDEF12', invited: 2, joined_and_talked: 1, era_talks: 5, era_invited: 2, community_name: 'Mahogany' }).eraTalks).toBe(5);
    expect(() => parseMe({})).toThrow();
  });
});

describe('era share card', () => {
  it('says how many residents until the next era, or how many there are', () => {
    expect(cardText({ residents: 27, nextName: 'Railway & Town', left: 23, communityName: 'Mahogany', link: 'https://makecalgarytalk.com/?invite=X' })).toEqual({
      headline: 'Calgary: 23 residents until Railway & Town',
      sub: 'Join me in Mahogany on MakeCalgaryTalk',
      link: 'makecalgarytalk.com/?invite=X',
    });
    expect(cardText({ residents: 69, nextName: null, left: null, communityName: null, link: 'x' }).headline).toBe('Calgary: 69 residents and growing');
  });
});


describe('add to home screen', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const chromeIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
  const android = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  it('offers the right way, and nothing once installed', () => {
    expect(installWay({ standalone: false, userAgent: iphone, canPrompt: false })).toBe('ios');
    expect(installWay({ standalone: false, userAgent: chromeIos, canPrompt: false })).toBe('none');
    expect(installWay({ standalone: false, userAgent: android, canPrompt: true })).toBe('native');
    expect(installWay({ standalone: false, userAgent: android, canPrompt: false })).toBe('none');
    expect(installWay({ standalone: true, userAgent: iphone, canPrompt: true })).toBe('none');
  });
});
