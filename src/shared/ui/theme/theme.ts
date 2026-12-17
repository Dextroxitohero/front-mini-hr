/** Preferencia elegida por la persona usuaria. 'system' sigue al sistema operativo. */
export type ThemePreference = 'light' | 'dark' | 'system';

/** Tema efectivo que se aplica al documento. */
export type ResolvedTheme = 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'];

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}

/** Lee la preferencia de color del sistema; si matchMedia no existe, asume claro. */
export function systemPrefersDark(win: Pick<Window, 'matchMedia'> | undefined = globalThis.window): boolean {
  if (!win || typeof win.matchMedia !== 'function') {
    return false;
  }
  return win.matchMedia(DARK_MEDIA_QUERY).matches;
}

/** Aplica el tema efectivo al elemento raíz (normalmente <html>). */
export function applyTheme(root: HTMLElement, theme: ResolvedTheme): void {
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
}
