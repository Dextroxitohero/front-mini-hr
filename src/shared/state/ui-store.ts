import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { isThemePreference, type ThemePreference } from '@/shared/ui/theme';

/**
 * Estado local de la interfaz (Zustand).
 *
 * Regla (spec 01-foundation): aquí solo vive estado de UI que no viene del servidor.
 * Nada de datos remotos (usuarios, tenants, empleados, sesión): eso pertenece a TanStack
 * Query (FE-01-005) y se consulta desde su caché, no se copia a este store.
 */
export interface UiState {
  themePreference: ThemePreference;
  sidebarOpen: boolean;
  setThemePreference: (preference: ThemePreference) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
}

/** Subconjunto que se guarda en localStorage. Solo preferencias, nunca datos sensibles. */
type PersistedUiState = Pick<UiState, 'themePreference'>;

export const UI_STORE_STORAGE_KEY = 'mini-hr:ui';
export const UI_STORE_VERSION = 1;

export const initialUiState: Pick<UiState, 'themePreference' | 'sidebarOpen'> = {
  themePreference: 'system',
  sidebarOpen: false,
};

/** Valida lo leído de localStorage: si está corrupto o fue manipulado, se usa el valor por defecto. */
export function sanitizePersistedUiState(persisted: unknown): PersistedUiState {
  if (typeof persisted === 'object' && persisted !== null && 'themePreference' in persisted) {
    const { themePreference } = persisted as { themePreference: unknown };
    if (isThemePreference(themePreference)) {
      return { themePreference };
    }
  }
  return { themePreference: initialUiState.themePreference };
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      ...initialUiState,
      setThemePreference: (themePreference) => set({ themePreference }),
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
    }),
    {
      name: UI_STORE_STORAGE_KEY,
      version: UI_STORE_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedUiState => ({ themePreference: state.themePreference }),
      migrate: (persisted) => sanitizePersistedUiState(persisted),
      merge: (persisted, current) => ({ ...current, ...sanitizePersistedUiState(persisted) }),
    },
  ),
);
