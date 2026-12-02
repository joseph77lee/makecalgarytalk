import { afterEach, describe, expect, it, vi } from 'vitest';

const memoryStorage = (initial: Record<string, string> = {}) => {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  return store;
};

describe('island label switches', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('shows both by default and remembers each choice on its own', async () => {
    memoryStorage();
    const { useIslandUi } = await import('./uiStore');
    expect(useIslandUi.getState()).toMatchObject({ showBuildingLabels: true, showBubbles: true });
    useIslandUi.getState().setShowBubbles(false);
    expect(useIslandUi.getState()).toMatchObject({ showBuildingLabels: true, showBubbles: false });
    vi.resetModules();
    const again = await import('./uiStore');
    expect(again.useIslandUi.getState()).toMatchObject({ showBuildingLabels: true, showBubbles: false });
    again.useIslandUi.getState().setShowBuildingLabels(false);
    again.useIslandUi.getState().setShowBubbles(true);
    vi.resetModules();
    const third = await import('./uiStore');
    expect(third.useIslandUi.getState()).toMatchObject({ showBuildingLabels: false, showBubbles: true });
  });

  it('turns both off for a viewer who had switched the old single toggle off', async () => {
    memoryStorage({ 'mct.island.showLabels': 'false' });
    const { useIslandUi } = await import('./uiStore');
    expect(useIslandUi.getState()).toMatchObject({ showBuildingLabels: false, showBubbles: false });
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
    expect(useIslandUi.getState().showBubbles).toBe(true);
    useIslandUi.getState().setShowBubbles(false);
    expect(useIslandUi.getState().showBubbles).toBe(false);
  });
});
