import { applyTheme, resolveTheme, systemPrefersDark } from '@/shared/ui/theme';
import { useUiStore } from './ui-store';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

/**
 * Mantiene la clase de tema de `root` sincronizada con la preferencia del store y,
 * si la preferencia es 'system', con los cambios del sistema operativo.
 * Devuelve una función para cancelar la suscripción.
 */
export function syncThemeWithDocument(root: HTMLElement = document.documentElement): () => void {
  const apply = () => {
    applyTheme(root, resolveTheme(useUiStore.getState().themePreference, systemPrefersDark()));
  };

  apply();
  const unsubscribeStore = useUiStore.subscribe((state, previous) => {
    if (state.themePreference !== previous.themePreference) {
      apply();
    }
  });

  const media = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_MEDIA_QUERY) : undefined;
  media?.addEventListener('change', apply);

  return () => {
    unsubscribeStore();
    media?.removeEventListener('change', apply);
  };
}
