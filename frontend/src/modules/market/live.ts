import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Live trade chat (requirement v2.12 §13.3, §19.4.4): each resident listens on their own private
 * Supabase Realtime Broadcast channel `market:user:<id>`. The server sends only "trade <id> changed"
 * (events `trade_message` / `trade_update`); the app then re-reads through the usual RPCs.
 * `onSignal(null)` means "catch up on everything": sent when the channel (re)connects and when the
 * page becomes visible again, because phones drop sockets in the background.
 */
export const LIVE_EVENTS = ['trade_message', 'trade_update'] as const;

export function liveTopic(userId: string): string {
  return `market:user:${userId}`;
}

/** The trade id of a live signal payload, or null when it is malformed. */
export function liveTradeId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const id = (payload as { trade_id?: unknown }).trade_id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function subscribeTradeLive(client: SupabaseClient, userId: string, onSignal: (tradeId: string | null) => void): () => void {
  let closed = false;
  const channel = client.channel(liveTopic(userId), { config: { private: true } });
  for (const event of LIVE_EVENTS) {
    channel.on('broadcast', { event }, (message: { payload?: unknown }) => {
      const id = liveTradeId(message.payload);
      if (id) onSignal(id);
    });
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') onSignal(null);
  };
  document.addEventListener('visibilitychange', onVisible);

  // Private channels need the signed-in user's token on the socket before joining.
  void client.realtime
    .setAuth()
    .catch(() => undefined)
    .then(() => {
      if (closed) return;
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') onSignal(null);
      });
    });

  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', onVisible);
    void client.removeChannel(channel);
  };
}

/** The shared "the Browse list changed" topic (requirement v2.33 §19.4): an empty signal, for visitors too. */
export const BROWSE_TOPIC = 'market:listings';

// supabase-js hands back an existing channel for the same topic, so a new one waits until the last has closed.
let browseClosed: Promise<unknown> = Promise.resolve();

/** Listens while the Market tab is open. Also signals on (re)connect and when the page is shown again, to catch up. */
export function subscribeBrowseLive(client: SupabaseClient, onSignal: () => void): () => void {
  let closed = false;
  let channel: ReturnType<SupabaseClient['channel']> | null = null;
  const onVisible = () => {
    if (document.visibilityState === 'visible') onSignal();
  };
  document.addEventListener('visibilitychange', onVisible);
  void Promise.all([client.realtime.setAuth().catch(() => undefined), browseClosed]).then(() => {
    if (closed) return;
    channel = client.channel(BROWSE_TOPIC, { config: { private: true } });
    channel.on('broadcast', { event: 'listings_changed' }, () => onSignal());
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') onSignal();
    });
  });
  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', onVisible);
    if (channel) browseClosed = client.removeChannel(channel).catch(() => undefined);
  };
}
