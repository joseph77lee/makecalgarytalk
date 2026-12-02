import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { assertResidency, type CheckResponse, type ServerResidency } from './api';
import { devLocationFromSearch, pointInside } from './devLocation';
import { getPosition, roundPosition, type LocationResult } from './geolocation';
import { createResidencyStore, needsCheckIn } from './store';
import { checkResultMessage, chipLabel, chooseProblemMessage, formatDay, moveAvailability, progressText, switchQuiet } from './text';

const MAH = { id: 'c-mah', name: 'Mahogany' };
const DNC = { id: 'c-dnc', name: 'Downtown Commercial Core' };

const status = (patch: Partial<ServerResidency> = {}): ServerResidency => ({
  calgary_day: '2026-12-01',
  status: 'new',
  community: null,
  my_community: null,
  play_community: null,
  visitor: false,
  move: null,
  can_move: { allowed: false, reason: 'not_verified' },
  checks_left: 20,
  ...patch,
});
/** A Visitor of Mahogany with `days` verification days. */
const verifying = (days: number, patch: Partial<ServerResidency> = {}) =>
  status({
    status: 'verifying',
    my_community: { ...MAH, since: '2026-12-01', visitor: true, days, needed: 3, checked_today: true },
    play_community: MAH,
    visitor: true,
    ...patch,
  });
const verified = () =>
  status({
    status: 'verified',
    community: { ...MAH, verified_on: '2026-11-01' },
    my_community: { ...MAH, since: '2026-11-01', visitor: false, days: null, needed: 3, checked_today: null },
    play_community: MAH,
    can_move: { allowed: true, free_correction: false },
  });
const check = (result: CheckResponse['result'], s: ServerResidency, checked: CheckResponse['checked_community'] = MAH): CheckResponse => ({
  ...s,
  result,
  checked_community: checked,
});

describe('residency API checks', () => {
  it('accepts every status shape the server sends', () => {
    expect(() => assertResidency(status())).not.toThrow();
    expect(() => assertResidency(verifying(2))).not.toThrow();
    expect(() => assertResidency(verified())).not.toThrow();
    expect(() =>
      assertResidency(
        status({
          status: 'moving',
          community: { ...MAH, verified_on: '2026-11-01' },
          my_community: { ...DNC, since: '2026-12-01', visitor: true, days: 1, needed: 3, checked_today: false },
          visitor: true,
          move: { started_on: '2026-12-01', last_day: '2026-12-07', free_correction: false },
          can_move: { allowed: false, reason: 'moving' },
        }),
      ),
    ).not.toThrow();
  });
  it('rejects broken responses', () => {
    expect(() => assertResidency(null)).toThrow(/residency/);
    expect(() => assertResidency({ ...status(), status: 'resident' })).toThrow();
    expect(() => assertResidency({ ...status(), my_community: { ...MAH, since: '2026-12-01', visitor: 'yes', days: 1, needed: 3 } })).toThrow();
    expect(() => assertResidency({ ...status(), visitor: undefined })).toThrow();
    expect(() => assertResidency({ ...status(), can_move: {} })).toThrow();
    expect(() => assertResidency({ ...status(), checks_left: 1.5 })).toThrow();
  });
});

describe('geolocation', () => {
  it('rounds the position to about 11 m and never claims more precision', () => {
    expect(roundPosition({ lat: 50.8951812, lon: -113.9289934, accuracy: 7.2 })).toEqual({ lat: 50.8952, lon: -113.929, accuracy: 19 });
  });
  it('needs a secure page and a browser that can locate', async () => {
    expect(await getPosition({ isSecureContext: false, geolocation: undefined })).toEqual({ ok: false, problem: 'insecure' });
    expect(await getPosition({ isSecureContext: true, geolocation: undefined })).toEqual({ ok: false, problem: 'unsupported' });
  });
  it('maps browser errors', async () => {
    const failing = (code: number) => ({
      getCurrentPosition: (_ok: PositionCallback, err?: PositionErrorCallback | null) => err?.({ code } as GeolocationPositionError),
    });
    expect(await getPosition({ isSecureContext: true, geolocation: failing(1) })).toEqual({ ok: false, problem: 'denied' });
    expect(await getPosition({ isSecureContext: true, geolocation: failing(2) })).toEqual({ ok: false, problem: 'unavailable' });
    expect(await getPosition({ isSecureContext: true, geolocation: failing(3) })).toEqual({ ok: false, problem: 'timeout' });
  });
  it('returns the rounded position', async () => {
    const geo = {
      getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 51.04471, longitude: -114.07194, accuracy: 30 } } as GeolocationPosition),
    };
    expect(await getPosition({ isSecureContext: true, geolocation: geo })).toEqual({ ok: true, position: { lat: 51.0447, lon: -114.0719, accuracy: 41 } });
  });
});

describe('dev location', () => {
  it('reads ?devloc=CODE only for plausible codes', () => {
    expect(devLocationFromSearch('?devloc=MAH')).toBe('MAH');
    expect(devLocationFromSearch('?devloc=<x>')).toBeNull();
    expect(devLocationFromSearch('')).toBeNull();
  });
  it('finds a point inside a concave shape (not its centre)', () => {
    // A "U": the centroid of the ring lies in the empty middle.
    const u: [number, number][] = [
      [0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3], [0, 0],
    ];
    const p = pointInside(u)!;
    const inLeft = p.lon < 1 && p.lat < 3;
    const inRight = p.lon > 2 && p.lat < 3;
    const inBottom = p.lat < 1;
    expect(inLeft || inRight || inBottom).toBe(true);
  });
});

describe('residency texts', () => {
  it('formats Calgary days without time zone math', () => {
    expect(formatDay('2026-12-07')).toBe('Dec 7');
    expect(formatDay('2027-01-31')).toBe('Jan 31');
  });
  it('describes verification and move progress', () => {
    expect(progressText(verifying(1))).toBe('Mahogany: day 1 of 3. Check in from Mahogany on 2 more days within a week.');
    expect(progressText(verifying(2))).toMatch(/on 1 more day within a week/);
    expect(
      progressText(
        status({
          status: 'moving',
          my_community: { ...DNC, since: '2026-12-01', visitor: true, days: 2, needed: 3, checked_today: true },
          move: { started_on: '2026-12-01', last_day: '2026-12-07', free_correction: false },
        }),
      ),
    ).toBe('Downtown Commercial Core: day 2 of 3. Open the game there on 1 more day by Dec 7.');
    expect(progressText(status())).toBeNull();
    expect(progressText(verified())).toBeNull();
  });
  it('explains every check result', () => {
    expect(checkResultMessage(check('counted', verifying(1))).text).toBe('Verified from Mahogany: day 1 of 3. 2 more days to become a Verified Resident.');
    expect(checkResultMessage(check('verified', verified())).text).toBe('Welcome home, Mahogany resident! Your house is on the island now.');
    expect(checkResultMessage(check('found', status())).text).toBe('You are in Mahogany.');
    for (const r of ['not_needed', 'limit', 'inaccurate', 'no_community', 'current_community', 'other_community'] as const) {
      const m = checkResultMessage(check(r, status(), r === 'other_community' ? DNC : null));
      expect(m.text.length).toBeGreaterThan(10);
      expect(m.tone).toBe(r === 'not_needed' ? 'ok' : 'warn');
    }
    // the phone hint only comes with an inaccurate check (§6.2)
    expect(checkResultMessage(check('inaccurate', status(), null)).text).toMatch(/try on your phone/);
    expect(checkResultMessage(check('no_community', status(), null)).text).not.toMatch(/phone/);
  });
  it('says when a move is possible, and why picking failed', () => {
    expect(moveAvailability({ allowed: true, free_correction: false })).toBe('You can move to another community.');
    expect(moveAvailability({ allowed: true, free_correction: true, correction_until: '2026-12-14' })).toMatch(/Free correction.*Dec 14/);
    expect(moveAvailability({ allowed: false, reason: 'cooldown', available_on: '2027-03-01' })).toBe('You can move again on Mar 1.');
    expect(moveAvailability({ allowed: false, reason: 'moving' })).toMatch(/already moving/);
    expect(chooseProblemMessage('cooldown', { allowed: false, reason: 'cooldown', available_on: '2027-03-01' })).toBe('You can move again on Mar 1.');
    expect(chooseProblemMessage('not_residential', { allowed: false, reason: 'not_verified' })).toMatch(/not a residential community/);
  });
  it('chip labels: only for Visitors of my community and moves (never a pop-up)', () => {
    expect(chipLabel(verifying(2))).toBe('Verify I live here (2/3)');
    expect(chipLabel(status())).toBeNull();
    expect(chipLabel(status({ status: 'moving' }))).toBe('Moving');
    expect(chipLabel(verified())).toBeNull();
    expect(needsCheckIn(verified())).toBe(false);
    expect(needsCheckIn(status())).toBe(false);
    expect(needsCheckIn(verifying(1))).toBe(true);
  });
  it('automatic checks stay quiet about a community for 7 days after "no"', () => {
    const declined = { communityId: DNC.id, day: '2026-12-01' };
    expect(switchQuiet(null, DNC.id, '2026-12-01')).toBe(false);
    expect(switchQuiet(declined, DNC.id, '2026-12-01')).toBe(true);
    expect(switchQuiet(declined, DNC.id, '2026-12-07')).toBe(true);
    expect(switchQuiet(declined, DNC.id, '2026-12-08')).toBe(false);
    expect(switchQuiet(declined, MAH.id, '2026-12-02')).toBe(false);
    // across a month and a year end (calendar days, no time zones)
    expect(switchQuiet({ communityId: DNC.id, day: '2026-12-28' }, DNC.id, '2027-01-03')).toBe(true);
    expect(switchQuiet({ communityId: DNC.id, day: '2026-12-28' }, DNC.id, '2027-01-04')).toBe(false);
  });
});

// --- Store flow with fakes ----------------------------------------------------------

function setup(opts: { status?: ServerResidency; granted?: boolean; position?: LocationResult; check?: CheckResponse; declined?: { communityId: string; day: string } } = {}) {
  let current = opts.status ?? status();
  let declined = opts.declined ?? null;
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    switch (fn) {
      case 'residency_get_status':
        return { data: current, error: null };
      case 'residency_check_location':
        current = opts.check ?? check('counted', verifying(1));
        return { data: current, error: null };
      case 'residency_choose_community': {
        const id = args.p_community_id;
        if (id === 'cooldown') return { data: { ...current, can_move: { allowed: false, reason: 'cooldown', available_on: '2027-03-01' }, ok: false, problem: 'cooldown' }, error: null };
        const ref = id === DNC.id ? DNC : MAH;
        current =
          current.status === 'verified'
            ? status({ status: 'moving', community: current.community, my_community: { ...ref, since: '2026-12-01', visitor: true, days: 0, needed: 3, checked_today: false }, visitor: true })
            : status({ status: 'verifying', my_community: { ...ref, since: '2026-12-01', visitor: true, days: 1, needed: 3, checked_today: true }, play_community: ref, visitor: true });
        return { data: { ...current, ok: true }, error: null };
      }
      case 'residency_cancel_move':
        current = { ...verified(), ok: true } as ServerResidency;
        return { data: current, error: null };
      default:
        throw new Error(`unexpected rpc ${fn}`);
    }
  });
  const getPosition = vi.fn(async (): Promise<LocationResult> => opts.position ?? { ok: true, position: { lat: 50.8952, lon: -113.929, accuracy: 20 } });
  const useStore = createResidencyStore({
    getClient: () => ({ rpc }) as unknown as SupabaseClient,
    getPosition,
    locationGranted: async () => opts.granted ?? false,
    readDeclined: () => declined,
    writeDeclined: (v) => {
      declined = v;
    },
  });
  return { useStore, rpc, getPosition, declined: () => declined };
}

describe('residency store', () => {
  it('loads the status without asking for location when permission is not granted yet', async () => {
    const t = setup({ status: verifying(1) });
    await t.useStore.getState().init();
    expect(t.useStore.getState().phase).toBe('ready');
    expect(t.getPosition).not.toHaveBeenCalled();
  });
  it('never checks location for a player without a community (the first-visit card has "near me")', async () => {
    const t = setup({ granted: true });
    await t.useStore.getState().init();
    expect(t.getPosition).not.toHaveBeenCalled();
  });
  it('a Visitor who allowed location is checked on open; a counted day is announced', async () => {
    const t = setup({ status: verifying(1), granted: true, check: check('counted', verifying(2)) });
    await t.useStore.getState().init();
    expect(t.rpc).toHaveBeenCalledWith('residency_check_location', { p_lat: 50.8952, p_lon: -113.929, p_accuracy: 20 });
    expect(t.useStore.getState().status?.my_community?.days).toBe(2);
    expect(t.useStore.getState().message?.tone).toBe('ok');
    expect(t.useStore.getState().notice).toMatch(/day 2 of 3/);
  });
  it('an automatic check on the third day announces the verification (the chip shows the notice)', async () => {
    const t = setup({ status: verifying(2), granted: true, check: check('verified', verified()) });
    await t.useStore.getState().init();
    expect(t.useStore.getState().notice).toMatch(/Welcome home/);
    t.useStore.getState().clearNotice();
    expect(t.useStore.getState().notice).toBeNull();
  });
  it('a check from the chip leaves no notice (its sheet shows the result)', async () => {
    const t = setup({ status: verifying(1), check: check('counted', verifying(2)) });
    await t.useStore.getState().init();
    await t.useStore.getState().checkIn();
    expect(t.useStore.getState().notice).toBeNull();
  });
  it('an automatic check that fails says nothing (the chip never pops up by itself)', async () => {
    const t = setup({ status: verifying(1), granted: true, position: { ok: false, problem: 'timeout' } });
    await t.useStore.getState().init();
    expect(t.useStore.getState().message).toBeNull();
  });
  it('never asks a Verified Resident for location', async () => {
    const t = setup({ status: verified(), granted: true });
    await t.useStore.getState().init();
    expect(t.getPosition).not.toHaveBeenCalled();
  });
  it('a check from another community asks whether to switch; yes picks it, no remembers the day', async () => {
    const t = setup({ status: verifying(1), check: check('other_community', verifying(1), DNC) });
    await t.useStore.getState().init();
    await t.useStore.getState().checkIn();
    expect(t.useStore.getState().switchOffer).toEqual(DNC);
    t.useStore.getState().declineSwitch();
    expect(t.useStore.getState().switchOffer).toBeNull();
    expect(t.declined()).toEqual({ communityId: DNC.id, day: '2026-12-01' });
    await t.useStore.getState().checkIn();
    await t.useStore.getState().acceptSwitch();
    expect(t.rpc).toHaveBeenCalledWith('residency_choose_community', { p_community_id: DNC.id });
    expect(t.useStore.getState().status?.my_community?.name).toBe('Downtown Commercial Core');
    expect(t.useStore.getState().message?.text).toMatch(/Today counts as day 1/);
  });
  it('automatic checks do not ask again within 7 days of "no"; the chip still asks', async () => {
    const t = setup({ status: verifying(1), granted: true, check: check('other_community', verifying(1), DNC), declined: { communityId: DNC.id, day: '2026-11-28' } });
    await t.useStore.getState().init();
    expect(t.useStore.getState().switchOffer).toBeNull();
    await t.useStore.getState().checkIn();
    expect(t.useStore.getState().switchOffer).toEqual(DNC);
  });
  it('"near me" suggests the community the player is in', async () => {
    const t = setup({ check: check('found', status(), MAH) });
    expect(await t.useStore.getState().locate()).toEqual({ ok: true, community: MAH });
    const far = setup({ check: check('no_community', status(), null) });
    const r = await far.useStore.getState().locate();
    expect(r.ok).toBe(false);
    const denied = setup({ position: { ok: false, problem: 'denied' } });
    expect(await denied.useStore.getState().locate()).toEqual({ ok: false, message: expect.objectContaining({ text: expect.stringMatching(/blocked/) }) });
    expect(denied.rpc).not.toHaveBeenCalled();
  });
  it('picking my community, changing it (a move for a Verified Resident) and refusals', async () => {
    const t = setup();
    expect(await t.useStore.getState().choose(MAH.id)).toBeNull();
    expect(t.useStore.getState().status?.status).toBe('verifying');
    const v = setup({ status: verified() });
    await v.useStore.getState().init();
    expect(await v.useStore.getState().choose(DNC.id)).toBeNull();
    expect(v.useStore.getState().status?.status).toBe('moving');
    expect(v.useStore.getState().message?.text).toMatch(/Moving to Downtown Commercial Core/);
    await v.useStore.getState().cancelMove();
    expect(v.useStore.getState().status?.status).toBe('verified');
    expect(await v.useStore.getState().choose('cooldown')).toBe('You can move again on Mar 1.');
  });
  it('a blocked location shows how to fix it and sends nothing', async () => {
    const t = setup({ status: verifying(1), position: { ok: false, problem: 'denied' } });
    await t.useStore.getState().init();
    await t.useStore.getState().checkIn();
    expect(t.useStore.getState().message?.text).toMatch(/blocked/);
    expect(t.rpc).not.toHaveBeenCalledWith('residency_check_location', expect.anything());
    expect(t.useStore.getState().checking).toBe(false);
  });
  it('a server error is shown, not thrown', async () => {
    const t = setup({ status: verifying(1) });
    await t.useStore.getState().init();
    t.rpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'boom' } }) as never);
    await t.useStore.getState().checkIn();
    expect(t.useStore.getState().message?.text).toMatch(/boom/);
  });
});
