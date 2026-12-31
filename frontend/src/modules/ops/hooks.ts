import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { errorMessage, showToast } from '../common';

/** Whether a section is on screen, and a number that grows when its data should be read again. */
export interface View {
  active: boolean;
  tick: number;
}

/** Runs an operator action with a toast on failure. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async <T,>(f: () => Promise<T>, ok?: (v: T) => void) => {
    setBusy(true);
    try {
      const v = await f();
      ok?.(v);
    } catch (e) {
      showToast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/**
 * Data of a section: read when the section comes on screen and on every tick while it is there.
 * `set` stores the answer of an action; a slower read that started before it is then ignored.
 * `fetcher` must be stable (useCallback).
 */
export function useLoaded<T>(fetcher: () => Promise<T>, { active, tick }: View) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const has = useRef(false);
  const set = useCallback((v: T) => {
    latest.current += 1;
    has.current = true;
    setData(v);
    setError(null);
  }, []);
  const load = useCallback(() => {
    const mine = ++latest.current;
    fetcher().then(
      (v) => {
        if (mine !== latest.current) return;
        has.current = true;
        setData(v);
        setError(null);
      },
      (e) => {
        if (mine !== latest.current) return;
        // What is on screen (and being written there) stays when only a refresh failed.
        if (has.current) showToast(errorMessage(e), 'error');
        else setError(errorMessage(e));
      },
    );
  }, [fetcher]);
  useEffect(() => {
    if (active) load();
  }, [active, tick, load]);
  return { data, error, set, load };
}

/** Names of the forms that hold something unsaved; the dashboard asks before the tab closes. */
export const UnsavedContext = createContext<Set<string>>(new Set());

export function useUnsaved(name: string, unsaved: boolean): void {
  const names = useContext(UnsavedContext);
  useEffect(() => {
    if (!unsaved) return;
    names.add(name);
    return () => {
      names.delete(name);
    };
  }, [names, name, unsaved]);
}
