import { act } from '@testing-library/react';
import { initialUiState, syncThemeWithDocument, useUiStore } from '@/shared/state';

type ChangeListener = () => void;

function mockMatchMedia(initialMatches: boolean) {
  const listeners = new Set<ChangeListener>();
  const query = { matches: initialMatches };
  const mql = {
    get matches() {
      return query.matches;
    },
    addEventListener: jest.fn((_: string, cb: ChangeListener) => listeners.add(cb)),
    removeEventListener: jest.fn((_: string, cb: ChangeListener) => listeners.delete(cb)),
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: jest.fn().mockReturnValue(mql),
  });
  return {
    mql,
    setSystemDark(matches: boolean) {
      query.matches = matches;
      listeners.forEach((cb) => cb());
    },
  };
}

describe('syncThemeWithDocument', () => {
  let root: HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState(initialUiState);
    root = document.createElement('html');
  });

  it('aplica el tema del sistema cuando la preferencia es "system" y sigue sus cambios', () => {
    const media = mockMatchMedia(true);
    const stop = syncThemeWithDocument(root);

    expect(root).toHaveClass('dark');
    media.setSystemDark(false);
    expect(root).not.toHaveClass('dark');

    stop();
    expect(media.mql.removeEventListener).toHaveBeenCalled();
  });

  it('reacciona a cambios de preferencia en el store', () => {
    mockMatchMedia(false);
    const stop = syncThemeWithDocument(root);

    act(() => useUiStore.getState().setThemePreference('dark'));
    expect(root.dataset.theme).toBe('dark');

    act(() => useUiStore.getState().setThemePreference('light'));
    expect(root.dataset.theme).toBe('light');

    stop();
    act(() => useUiStore.getState().setThemePreference('dark'));
    expect(root.dataset.theme).toBe('light');
  });
});
