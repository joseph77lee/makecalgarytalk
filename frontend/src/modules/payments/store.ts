import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchPaymentsMe, type PaymentsMe } from './payments';

interface PaymentsStore {
  me: PaymentsMe | null;
  load: (client: SupabaseClient) => Promise<void>;
}

export const usePayments = create<PaymentsStore>((set) => ({
  me: null,
  load: async (client) => {
    try {
      set({ me: await fetchPaymentsMe(client) });
    } catch {
      set({ me: null });
    }
  },
}));
