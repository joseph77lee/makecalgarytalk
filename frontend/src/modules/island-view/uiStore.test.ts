import { afterEach, describe, expect, it, vi } from 'vitest';

const memoryStorage = (initial: Record<string, string> = {}) => {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  return store;
};

describe('island building labels switch (requirement v1.63 §10)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('shows the labels by default and remembers the choice; there is no bubbles switch any more', async () => {
    memoryStorage({ 'mct.island.bubbles': 'false' });
    const { useIslandUi } = await import('./uiStore');
    expect(useIslandUi.getState().showBuildingLabels).toBe(true);
    expect('showBubbles' in useIslandUi.getState()).toBe(false);
    useIslandUi.getState().setShowBuildingLabels(false);
    vi.resetModules();
    const again = await import('./uiStore');
    expect(again.useIslandUi.getState().showBuildingLabels).toBe(false);
  });

  it('keeps the labels off for a viewer who had switched the old single toggle off', async () => {
    memoryStorage({ 'mct.island.showLabels': 'false' });
    const { useIslandUi } = await import('./uiStore');
    expect(useIslandUi.getState().showBuildingLabels).toBe(false);
  });

  it('still works when storage throws (private mode)', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const { useIslandUi } = await import('./uiStore');
    expect(useIslandUi.getState().showBuildingLabels).toBe(true);
    useIslandUi.getState().setShowBuildingLabels(false);
    expect(useIslandUi.getState().showBuildingLabels).toBe(false);
  });
});
