import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { captureInvite, fetchPreview, type InvitePreview } from './growth';

interface GrowthStore {
  /** The invite code this visit arrived with (kept until claimed). */
  code: string | null;
  preview: InvitePreview | null;
  /** Reads `?invite=` (once per page load) and loads who invited. */
  start: (client: SupabaseClient) => void;
  clear: () => void;
}

let started = false;

export const useGrowth = create<GrowthStore>((set) => ({
  code: null,
  preview: null,
  start: (client) => {
    if (started) return;
    started = true;
    const code = captureInvite(window.location.search);
    if (!code) return;
    set({ code });
    fetchPreview(client, code)
      .then((preview) => set({ preview }))
      .catch(() => set({ preview: null }));
  },
  clear: () => set({ code: null, preview: null }),
}));
