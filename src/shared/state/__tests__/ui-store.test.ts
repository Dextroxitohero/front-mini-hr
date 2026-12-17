import { act } from '@testing-library/react';
import {
  UI_STORE_STORAGE_KEY,
  initialUiState,
  sanitizePersistedUiState,
  useUiStore,
} from '@/shared/state';

function resetStore() {
  localStorage.clear();
  useUiStore.setState(initialUiState);
}

describe('useUiStore', () => {
  beforeEach(resetStore);

  it('parte de los valores por defecto', () => {
    const state = useUiStore.getState();
    expect(state.themePreference).toBe('system');
    expect(state.sidebarOpen).toBe(false);
  });

  it('cambia la preferencia de tema y la persiste en localStorage', () => {
    act(() => useUiStore.getState().setThemePreference('dark'));

    expect(useUiStore.getState().themePreference).toBe('dark');
    const stored = JSON.parse(localStorage.getItem(UI_STORE_STORAGE_KEY) ?? '{}');
    expect(stored.state).toEqual({ themePreference: 'dark' });
  });

  it('no persiste el estado efímero del sidebar', () => {
    act(() => useUiStore.getState().toggleSidebar());

    expect(useUiStore.getState().sidebarOpen).toBe(true);
    const stored = JSON.parse(localStorage.getItem(UI_STORE_STORAGE_KEY) ?? '{}');
    expect(stored.state).not.toHaveProperty('sidebarOpen');
  });

  it('abre y cierra el sidebar explícitamente', () => {
    act(() => useUiStore.getState().setSidebarOpen(true));
    expect(useUiStore.getState().sidebarOpen).toBe(true);
    act(() => useUiStore.getState().setSidebarOpen(false));
    expect(useUiStore.getState().sidebarOpen).toBe(false);
  });

  it('al rehidratar ignora un valor de tema manipulado', async () => {
    localStorage.setItem(
      UI_STORE_STORAGE_KEY,
      JSON.stringify({ state: { themePreference: 'javascript:alert(1)' }, version: 1 }),
    );

    await useUiStore.persist.rehydrate();

    expect(useUiStore.getState().themePreference).toBe('system');
  });

  it('al rehidratar recupera una preferencia válida', async () => {
    localStorage.setItem(
      UI_STORE_STORAGE_KEY,
      JSON.stringify({ state: { themePreference: 'light' }, version: 1 }),
    );

    await useUiStore.persist.rehydrate();

    expect(useUiStore.getState().themePreference).toBe('light');
  });
});

describe('sanitizePersistedUiState', () => {
  it.each([null, undefined, 'texto', 42, {}, { themePreference: 'azul' }])(
    'devuelve el valor por defecto con %p',
    (input) => {
      expect(sanitizePersistedUiState(input)).toEqual({ themePreference: 'system' });
    },
  );

  it('descarta campos extra y conserva solo la preferencia válida', () => {
    expect(sanitizePersistedUiState({ themePreference: 'dark', token: 'x' })).toEqual({
      themePreference: 'dark',
    });
  });
});
