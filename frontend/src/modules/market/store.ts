import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchListings, fetchMe, fetchMyTrades, fetchStalls, type Listing, type ListingKind, type MarketMe, type Stall, type Trade } from './market';

interface MarketStore {
  me: MarketMe | null;
  scope: 'near' | 'calgary';
  kind: ListingKind | null;
  listings: Listing[] | null;
  trades: Trade[];
  stalls: Stall[];
  error: string | null;
  /** The open listing sheet (id), or null. */
  openId: string | null;
  loadMe: (client: SupabaseClient) => Promise<void>;
  loadListings: (client: SupabaseClient) => Promise<void>;
  loadTrades: (client: SupabaseClient) => Promise<void>;
  loadStalls: (client: SupabaseClient) => Promise<void>;
  setScope: (client: SupabaseClient, scope: 'near' | 'calgary') => void;
  setKind: (client: SupabaseClient, kind: ListingKind | null) => void;
  setMe: (me: MarketMe) => void;
  open: (id: string | null) => void;
}

export const useMarket = create<MarketStore>((set, get) => ({
  me: null,
  scope: 'near',
  kind: null,
  listings: null,
  trades: [],
  stalls: [],
  error: null,
  openId: null,
  loadMe: async (client) => {
    try {
      set({ me: await fetchMe(client) });
    } catch {
      // The tab stays hidden when the market state cannot be read.
    }
  },
  loadListings: async (client) => {
    const { scope, kind } = get();
    try {
      const listings = await fetchListings(client, scope, kind);
      // A newer filter may have been chosen meanwhile.
      if (get().scope === scope && get().kind === kind) set({ listings, error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Could not load the market.' });
    }
  },
  loadTrades: async (client) => {
    try {
      set({ trades: await fetchMyTrades(client) });
    } catch {
      set({ trades: [] });
    }
  },
  loadStalls: async (client) => {
    try {
      set({ stalls: await fetchStalls(client) });
    } catch {
      set({ stalls: [] });
    }
  },
  setScope: (client, scope) => {
    set({ scope, listings: null });
    void get().loadListings(client);
  },
  setKind: (client, kind) => {
    set({ kind, listings: null });
    void get().loadListings(client);
  },
  setMe: (me) => set({ me }),
  open: (id) => set({ openId: id }),
}));
