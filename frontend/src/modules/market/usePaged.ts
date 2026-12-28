import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../common';

interface PageState<T> {
  key: string;
  items: T[];
  loading: boolean;
  error: string | null;
}

/**
 * A list that loads one page at a time ("Load more", requirement v2.29). `fetchPage(offset)` returns the
 * next page; `total` (from the record's counts) says whether more exist. Changing `key` starts over.
 * `enabled` false keeps it idle (e.g. until "See all" is tapped).
 */
export function usePaged<T>(key: string, fetchPage: (offset: number) => Promise<T[]>, total: number, enabled = true) {
  const [state, setState] = useState<PageState<T>>({ key: '', items: [], loading: false, error: null });
  const fetchRef = useRef(fetchPage);
  useEffect(() => {
    fetchRef.current = fetchPage;
  });

  const run = (k: string, offset: number) => {
    fetchRef
      .current(offset)
      .then((page) =>
        setState((s) => (s.key === k ? { key: k, items: offset === 0 ? page : [...s.items, ...page], loading: false, error: null } : s)),
      )
      .catch((e: unknown) => setState((s) => (s.key === k ? { ...s, loading: false, error: errorMessage(e) } : s)));
  };

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchRef
      .current(0)
      .then((page) => alive && setState({ key, items: page, loading: false, error: null }))
      .catch((e: unknown) => alive && setState({ key, items: [], loading: false, error: errorMessage(e) }));
    return () => {
      alive = false;
    };
  }, [key, enabled]);

  const current = state.key === key ? state : { key, items: [] as T[], loading: enabled, error: null };
  return {
    items: current.items,
    loading: current.loading,
    error: current.error,
    more: current.items.length < total,
    loadMore: () => {
      setState((s) => ({ ...s, loading: true }));
      run(key, current.items.length);
    },
  };
}
