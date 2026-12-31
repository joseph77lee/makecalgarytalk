import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'reward' | 'error';
}

interface ToastState {
  toasts: Toast[];
  /** Bottom sheets open now: while any is open, toasts show at the top so they never cover its buttons. */
  sheets: number;
  sheetOpened: () => void;
  sheetClosed: () => void;
  show: (text: string, tone?: Toast['tone']) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;
const SHOW_MS = 3_500;

/** Short messages above the bottom navigation ("+3 Materials", errors), or at the top while a sheet is open. */
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  sheets: 0,
  sheetOpened: () => set((s) => ({ sheets: s.sheets + 1 })),
  sheetClosed: () => set((s) => ({ sheets: Math.max(0, s.sheets - 1) })),
  show: (text, tone = 'info') => {
    const id = nextId++;
    // A success replaces earlier errors (an old "cannot be listed" next to "Listed!" reads as both).
    // Keep the last three so a burst never covers the screen.
    set((s) => {
      const kept = tone === 'error' ? s.toasts : s.toasts.filter((t) => t.tone !== 'error');
      return { toasts: [...kept.slice(-2), { id, text, tone }] };
    });
    setTimeout(() => get().dismiss(id), SHOW_MS);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function showToast(text: string, tone: Toast['tone'] = 'info'): void {
  useToasts.getState().show(text, tone);
}

/** Message of an error from Supabase or our own code. */
export function errorMessage(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  // A signed-out request: Postgres and the API name functions and tokens, which mean nothing to a resident.
  if (/^(permission denied for function|sign in first$|JWT )/i.test(text)) return 'Please sign in again.';
  // No answer at all: Chrome, Safari and Firefox each have their own technical words for it.
  if (/failed to fetch|load failed|networkerror/i.test(text)) return 'Could not connect. Check your internet and try again.';
  // Server errors are lower-case ("this item cannot be listed…"); toasts read as sentences.
  return text.charAt(0).toUpperCase() + text.slice(1);
}
