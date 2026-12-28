import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchListings, fetchMe, fetchMyListings, fetchMyTrades, fetchStalls, fetchUnreadCount, type Listing, type ListingKind, type MarketMe, type MyListing, type Stall, type Trade } from './market';

interface MarketStore {
  me: MarketMe | null;
  scope: 'near' | 'calgary';
  kind: ListingKind | null;
  listings: Listing[] | null;
  trades: Trade[];
  /** My own listings with their state (requirement v2.15), null until loaded. */
  myListings: MyListing[] | null;
  stalls: Stall[];
  unreadCount: number;
  error: string | null;
  /** The open listing sheet (id), or null. */
  openId: string | null;
  /** The open 1:1 trade chat sheet (trade id), or null. */
  openTradeId: string | null;
  loadMe: (client: SupabaseClient) => Promise<void>;
  loadUnread: (client: SupabaseClient) => Promise<void>;
  loadListings: (client: SupabaseClient) => Promise<void>;
  loadTrades: (client: SupabaseClient) => Promise<void>;
  loadMyListings: (client: SupabaseClient) => Promise<void>;
  loadStalls: (client: SupabaseClient) => Promise<void>;
  setScope: (client: SupabaseClient, scope: 'near' | 'calgary') => void;
  setKind: (client: SupabaseClient, kind: ListingKind | null) => void;
  setMe: (me: MarketMe) => void;
  open: (id: string | null) => void;
  openTrade: (id: string | null) => void;
  /** Last live signal (trade id, or null = everything); the open chat re-reads its messages at once. */
  liveTick: { tradeId: string | null; n: number };
  /** Puts an updated trade into the list at once (the server reload follows). */
  patchTrade: (trade: Trade) => void;
  /** A live trade signal arrived (trade id, or null = catch up on everything): reload trades, coalesced. */
  liveSignal: (client: SupabaseClient, tradeId: string | null) => void;
  /** The Browse list changed: re-read it, at most every few seconds and at a random moment. */
  browseSignal: (client: SupabaseClient) => void;
  /** Signed out: forget everything that belonged to the resident. */
  clearMine: () => void;
}

// Bursts of signals (a message plus its trade update) collapse into one reload.
const LIVE_COALESCE_MS = 250;
let liveTimer: ReturnType<typeof setTimeout> | null = null;

// Everyone looking at the list gets the same signal: spread the re-reads out and cap them (requirement v2.33 §19.4).
const BROWSE_JITTER_MS = 800;
const BROWSE_GAP_MS = 3_000;
let browseTimer: ReturnType<typeof setTimeout> | null = null;
let browseReadAt = -Infinity;

export const useMarket = create<MarketStore>((set, get) => ({
  me: null,
  scope: 'near',
  kind: null,
  listings: null,
  trades: [],
  myListings: null,
  stalls: [],
  unreadCount: 0,
  error: null,
  openId: null,
  openTradeId: null,
  liveTick: { tradeId: null, n: 0 },
  loadMe: async (client) => {
    try {
      const me = await fetchMe(client);
      set({ me, unreadCount: me.unreadCount });
    } catch {
      // The tab stays hidden when the market state cannot be read.
    }
  },
  loadUnread: async (client) => {
    try {
      set({ unreadCount: await fetchUnreadCount(client) });
    } catch {
      set({ unreadCount: 0 });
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
  loadMyListings: async (client) => {
    try {
      set({ myListings: await fetchMyListings(client) });
    } catch {
      // The section stays hidden when it cannot be read.
    }
  },
  loadTrades: async (client) => {
    try {
      const trades = await fetchMyTrades(client);
      set({ trades, unreadCount: trades.filter((t) => t.unread).length });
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
  setMe: (me) => set({ me, unreadCount: me.unreadCount }),
  open: (id) => set({ openId: id }),
  openTrade: (id) => set({ openTradeId: id }),
  patchTrade: (trade) =>
    set((st) => {
      const trades = st.trades.some((t) => t.id === trade.id) ? st.trades.map((t) => (t.id === trade.id ? trade : t)) : [trade, ...st.trades];
      return { trades, unreadCount: trades.filter((t) => t.unread).length };
    }),
  liveSignal: (client, tradeId) => {
    set((st) => ({ liveTick: { tradeId, n: st.liveTick.n + 1 } }));
    if (liveTimer) return;
    liveTimer = setTimeout(() => {
      liveTimer = null;
      void get().loadTrades(client);
      // A trade change can move one of my listings (Pending, Sold, open again).
      if (get().myListings) void get().loadMyListings(client);
    }, LIVE_COALESCE_MS);
  },
  browseSignal: (client) => {
    if (browseTimer) return;
    const wait = Math.max(0, browseReadAt + BROWSE_GAP_MS - Date.now()) + Math.random() * BROWSE_JITTER_MS;
    browseTimer = setTimeout(() => {
      browseTimer = null;
      browseReadAt = Date.now();
      void get().loadListings(client);
    }, wait);
  },
  clearMine: () => set({ me: null, trades: [], myListings: null, unreadCount: 0, openTradeId: null }),
}));
