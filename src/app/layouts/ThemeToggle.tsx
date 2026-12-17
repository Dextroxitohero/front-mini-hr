import { Monitor, Moon, Sun } from 'lucide-react';
import { useUiStore } from '@/shared/state';
import { Button } from '@/shared/ui/components/button';
import type { ThemePreference } from '@/shared/ui/theme';

const NEXT: Record<ThemePreference, ThemePreference> = { light: 'dark', dark: 'system', system: 'light' };
const LABEL: Record<ThemePreference, string> = { light: 'claro', dark: 'oscuro', system: 'del sistema' };
const ICON = { light: Sun, dark: Moon, system: Monitor } as const;

/** Alterna claro → oscuro → sistema. El nombre accesible indica el tema actual. */
export function ThemeToggle() {
  const preference = useUiStore((state) => state.themePreference);
  const setThemePreference = useUiStore((state) => state.setThemePreference);
  const Icon = ICON[preference];

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={`Tema ${LABEL[preference]}. Cambiar a tema ${LABEL[NEXT[preference]]}`}
      onClick={() => setThemePreference(NEXT[preference])}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}
