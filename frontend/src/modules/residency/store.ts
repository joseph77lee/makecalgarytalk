/**
 * Residency session (requirement.md v1.54 §5.1, §6.2–§6.4): status from the server, my community
 * (picked by the player), verification checks in my community, the switch question, "near me"
 * suggestions and moving. Dependencies are injected so the flow can be tested with fakes.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import { residencyApi, type CommunityRef, type ServerResidency } from './api';
import type { LocationResult } from './geolocation';
import { checkResultMessage, chooseProblemMessage, locationProblemMessage, switchQuiet, type Message } from './text';

export type ResidencyPhase = 'loading' | 'no-config' | 'ready' | 'error';

export interface ResidencyDeps {
  getClient: () => SupabaseClient | null;
  getPosition: () => Promise<LocationResult>;
  /** Whether location permission is already granted (then the app checks on open). */
  locationGranted: () => Promise<boolean>;
  /** Per-device memory of "no, keep my community" (the Calgary day it was said, from the server). */
  readDeclined: () => { communityId: string; day: string } | null;
  writeDeclined: (v: { communityId: string; day: string }) => void;
}

/** "Near me" result: the suggested community, or why there is none. */
export type Locate = { ok: true; community: CommunityRef } | { ok: false; message: Message };

export interface ResidencyState {
  phase: ResidencyPhase;
  error: string | null;
  status: ServerResidency | null;
  checking: boolean;
  message: Message | null;
  /** "You are in <community>. Make it your community?" after a check from another community. */
  switchOffer: CommunityRef | null;
  /** Result of an automatic check that counted a day or verified; the chip shows it briefly. */
  notice: string | null;
  init: () => Promise<void>;
  /** Verification check in my community (the chip, or automatically on open). */
  checkIn: (opts?: { auto?: boolean }) => Promise<void>;
  /** "📍 Find communities near me": a suggestion (the check counts as day 1 if the player starts there). */
  locate: () => Promise<Locate>;
  /** Pick or change my community. Returns an error message or null. */
  choose: (communityId: string) => Promise<string | null>;
  acceptSwitch: () => Promise<void>;
  declineSwitch: () => void;
  cancelMove: () => Promise<void>;
  clearMessage: () => void;
  clearNotice: () => void;
}

/** Statuses that still check location (a Visitor in my community, or moving). */
export function needsCheckIn(s: ServerResidency | null): boolean {
  return s?.status === 'verifying' || s?.status === 'moving';
}

export function createResidencyStore(deps: ResidencyDeps) {
  const client = (): SupabaseClient => {
    const c = deps.getClient();
    if (!c) throw new Error('Supabase is not configured');
    return c;
  };
  const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

  return create<ResidencyState>((set, get) => ({
    phase: 'loading',
    error: null,
    status: null,
    checking: false,
    message: null,
    switchOffer: null,
    notice: null,

    async init() {
      try {
        const c = deps.getClient();
        if (!c) return set({ phase: 'no-config' });
        const status = await residencyApi.getStatus(c);
        set({ status, phase: 'ready', error: null });
        // A Visitor who already allowed location is checked on every app open (a visit from home
        // later the same day counts, §6.3); the chip never pops up by itself.
        if (needsCheckIn(status) && (await deps.locationGranted())) await get().checkIn({ auto: true });
      } catch (e) {
        set({ phase: 'error', error: errorText(e) });
      }
    },

    async checkIn(opts) {
      if (get().checking) return;
      set({ checking: true, message: null, switchOffer: null });
      try {
        const loc = await deps.getPosition();
        if (!loc.ok) return set({ message: opts?.auto ? null : locationProblemMessage(loc.problem) });
        const { lat, lon, accuracy } = loc.position;
        const res = await residencyApi.checkLocation(client(), lat, lon, accuracy);
        if (res.result === 'other_community' && res.checked_community) {
          // An automatic check stays quiet for 7 days after "no" (§6.3); the chip always asks.
          const quiet = opts?.auto && switchQuiet(deps.readDeclined(), res.checked_community.id, res.calgary_day);
          return set({ status: res, switchOffer: quiet ? null : res.checked_community, message: null });
        }
        // Automatic checks only speak when something happened (a day counted, verified).
        const speak = !opts?.auto || res.result === 'counted' || res.result === 'verified';
        const message = speak ? checkResultMessage(res) : null;
        set({ status: res, message, notice: opts?.auto && message ? message.text : null });
      } catch (e) {
        set({ message: opts?.auto ? null : { tone: 'warn', text: `Could not check your location: ${errorText(e)}` } });
      } finally {
        set({ checking: false });
      }
    },

    async locate() {
      try {
        const loc = await deps.getPosition();
        if (!loc.ok) return { ok: false, message: locationProblemMessage(loc.problem) };
        const { lat, lon, accuracy } = loc.position;
        const res = await residencyApi.checkLocation(client(), lat, lon, accuracy);
        set({ status: res, phase: 'ready' });
        if (res.checked_community && res.result !== 'limit' && res.result !== 'inaccurate' && res.result !== 'no_community') {
          return { ok: true, community: res.checked_community };
        }
        return { ok: false, message: checkResultMessage(res) };
      } catch (e) {
        return { ok: false, message: { tone: 'warn', text: `Could not find your location: ${errorText(e)}` } };
      }
    },

    async choose(communityId) {
      try {
        const res = await residencyApi.chooseCommunity(client(), communityId);
        set({ status: res, phase: 'ready', switchOffer: null });
        if (!res.ok) {
          const text = chooseProblemMessage(res.problem, res.can_move);
          set({ message: { tone: 'warn', text } });
          return text;
        }
        set({
          message:
            res.status === 'moving'
              ? { tone: 'ok', text: `Moving to ${res.my_community?.name ?? 'your new community'}. Verify you live there on 3 different days within 7 days.` }
              : null,
        });
        return null;
      } catch (e) {
        const text = `Could not change your community: ${errorText(e)}`;
        set({ message: { tone: 'warn', text } });
        return text;
      }
    },

    async acceptSwitch() {
      const offer = get().switchOffer;
      if (!offer) return;
      const problem = await get().choose(offer.id);
      if (!problem) set({ message: { tone: 'ok', text: `${offer.name} is your community now. Today counts as day 1.` } });
    },

    declineSwitch() {
      const offer = get().switchOffer;
      const day = get().status?.calgary_day;
      if (offer && day) deps.writeDeclined({ communityId: offer.id, day });
      set({ switchOffer: null });
    },

    async cancelMove() {
      try {
        const res = await residencyApi.cancelMove(client());
        set({ status: res, message: res.ok ? { tone: 'ok', text: 'Move cancelled. Nothing was lost.' } : null });
      } catch (e) {
        set({ message: { tone: 'warn', text: `Could not cancel the move: ${errorText(e)}` } });
      }
    },

    clearMessage() {
      set({ message: null });
    },

    clearNotice() {
      set({ notice: null });
    },
  }));
}
