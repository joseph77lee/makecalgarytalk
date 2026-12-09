import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'reward' | 'error';
}

interface ToastState {
  toasts: Toast[];
  show: (text: string, tone?: Toast['tone']) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;
const SHOW_MS = 3_500;

/** Short messages above the bottom navigation ("+3 Materials", errors). */
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  show: (text, tone = 'info') => {
    const id = nextId++;
    // Keep the last three so a burst never covers the screen.
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
    setTimeout(() => get().dismiss(id), SHOW_MS);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function showToast(text: string, tone: Toast['tone'] = 'info'): void {
  useToasts.getState().show(text, tone);
}

/** Message of an error from Supabase or our own code. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
