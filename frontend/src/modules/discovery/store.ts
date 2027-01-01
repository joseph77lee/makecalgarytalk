import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchJournal, findCat, findPlace, meetJob, type Journal } from './journal';
import type { HiddenPlace } from './places';

interface DiscoveryStore {
  journal: Journal | null;
  load: (client: SupabaseClient) => Promise<void>;
  /** Records meeting a job (once per job: later taps only show the NPC's line). Returns the journal after it. */
  meet: (client: SupabaseClient, job: string) => Promise<Journal | null>;
  findCat: (client: SupabaseClient) => Promise<Journal | null>;
  /** Records finding a hidden place (once per place: later taps only show what happens there). */
  findPlace: (client: SupabaseClient, place: HiddenPlace) => Promise<Journal | null>;
}

const pending = new Set<string>();

export const useDiscovery = create<DiscoveryStore>((set, get) => ({
  journal: null,
  load: async (client) => {
    try {
      set({ journal: await fetchJournal(client) });
    } catch {
      // The journal is optional on the map; the Home card shows its own error.
    }
  },
  meet: async (client, job) => {
    const j = get().journal;
    if ((j && j.met.includes(job)) || pending.has(job)) return null;
    pending.add(job);
    try {
      const next = await meetJob(client, job);
      set({ journal: next });
      return next;
    } finally {
      pending.delete(job);
    }
  },
  findCat: async (client) => {
    if (get().journal?.foundCat || pending.has('cat')) return null;
    pending.add('cat');
    try {
      const next = await findCat(client);
      set({ journal: next });
      return next;
    } finally {
      pending.delete('cat');
    }
  },
  findPlace: async (client, place) => {
    if (get().journal?.places.includes(place) || pending.has(place)) return null;
    pending.add(place);
    try {
      const next = await findPlace(client, place);
      set({ journal: next });
      return next;
    } finally {
      pending.delete(place);
    }
  },
}));
